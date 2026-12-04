"""Supabase PostgreSQL repository with fast per-date queries for Vercel serverless."""

from __future__ import annotations

import json
from collections import OrderedDict, defaultdict
from pathlib import Path
from threading import Lock
from typing import Any

import psycopg

from .base import VesselRecord


class SupabasePcsRepository:
    """Queries Supabase PostgreSQL per requested date (avoids loading 170 days on cold start)."""

    def __init__(
        self,
        *,
        host: str,
        port: int,
        dbname: str,
        user: str,
        password: str,
        fallback_dir: Path,
        cache_days: int = 8,
    ) -> None:
        self._conn_kw = {
            "host": host,
            "port": port,
            "dbname": dbname,
            "user": user,
            "password": password,
            "sslmode": "require",
        }
        self._lock = Lock()
        self._cache_days = cache_days
        self._hydrated_dates: OrderedDict[str, list[VesselRecord]] = OrderedDict()
        self._call_by_id: dict[int, VesselRecord] = {}

        meta_path = fallback_dir / "meta.json"
        self.meta: dict[str, Any] = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
        self.default_date: str = str(self.meta.get("defaultDate") or self.meta.get("date") or "2026-11-09")
        avail = self.meta.get("availableDates") or []
        self.date_info: dict[str, dict[str, Any]] = {str(d["date"]): d for d in avail}
        self.photos: dict[str, Any] = {"byImo": {}}
        self.total_calls: int = int(self.meta.get("portCalls") or 0)

        with psycopg.connect(**self._conn_kw) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT code, name, short, kind, terminals, col, center_lat, center_lon, bounds, poly FROM zones ORDER BY code"
                )
                self.zones = [
                    {
                        "code": r[0],
                        "name": r[1],
                        "short": r[2],
                        "kind": r[3],
                        "terminals": r[4] or [],
                        "col": r[5],
                        "center": [float(r[6]), float(r[7])],
                        "bounds": r[8],
                        "poly": r[9],
                    }
                    for r in cur.fetchall()
                ]

                cur.execute(
                    "SELECT kind, mmsi, name, aid_desc, is_virtual, off_pos, lat, lon FROM atons ORDER BY kind, mmsi"
                )
                self.atons = [
                    {
                        "kind": r[0],
                        "mmsi": r[1],
                        "name": r[2],
                        "desc": r[3],
                        "virtual": bool(r[4]),
                        "offPos": int(r[5]),
                        "lat": float(r[6]),
                        "lon": float(r[7]),
                    }
                    for r in cur.fetchall()
                ]

    def available_date_keys(self) -> list[str]:
        return sorted(self.date_info.keys())

    def get_calls_for_date(self, date_str: str) -> list[VesselRecord]:
        if date_str not in self.date_info:
            return []
        with self._lock:
            if date_str in self._hydrated_dates:
                self._hydrated_dates.move_to_end(date_str)
                return self._hydrated_dates[date_str]

            with psycopg.connect(**self._conn_kw) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT c.call_id, c.vessel_id, c.day_rank, c.call_date::text,
                               v.mmsi, v.imo, v.name, v.cargo_type, v.loa, v.beam,
                               c.dir, c.zone, c.corr, c.m0, c.m1,
                               c.avg_kn, c.max_kn, c.anch_h, c.berth_h, c.transit_h, c.gaps
                        FROM port_calls c
                        JOIN vessels v ON c.vessel_id = v.id
                        WHERE c.call_date = %s
                        ORDER BY c.day_rank
                        """,
                        (date_str,),
                    )
                    call_rows = cur.fetchall()

                    cur.execute(
                        """
                        SELECT call_id, seg_idx, lat, lon, t_min, sog
                        FROM track_points
                        WHERE call_date = %s
                        ORDER BY call_id, seg_idx, t_min
                        """,
                        (date_str,),
                    )
                    pts = cur.fetchall()

            segs_by_cid: dict[int, dict[int, list[list[float]]]] = defaultdict(lambda: defaultdict(list))
            for cid, sidx, lat, lon, t_min, sog in pts:
                segs_by_cid[int(cid)][int(sidx)].append(
                    [round(float(lat), 5), round(float(lon), 5), round(float(t_min), 1), round(float(sog), 1)]
                )

            calls: list[VesselRecord] = []
            for r in call_rows:
                cid = int(r[0])
                smap = segs_by_cid.get(cid, {})
                rec = VesselRecord(
                    id=cid,
                    vessel_id=int(r[1]),
                    day_rank=int(r[2]),
                    mmsi=str(r[4]),
                    imo=str(r[5]) if r[5] is not None else None,
                    name=str(r[6]),
                    cargo_type=int(r[7]),
                    loa=int(r[8]) if r[8] is not None else None,
                    beam=int(r[9]) if r[9] is not None else None,
                    call_date=str(r[3])[:10],
                    dir=str(r[10]),
                    zone=str(r[11]),
                    corr=str(r[12]),
                    m0=round(float(r[13]), 1),
                    m1=round(float(r[14]), 1),
                    avg_kn=round(float(r[15]), 1),
                    max_kn=round(float(r[16]), 1),
                    anch_h=round(float(r[17]), 1),
                    berth_h=round(float(r[18]), 1),
                    transit_h=round(float(r[19]), 1) if r[19] is not None else None,
                    gaps=int(r[20]),
                    segs=[smap[k] for k in sorted(smap.keys())],
                )
                calls.append(rec)
                self._call_by_id[cid] = rec

            self._hydrated_dates[date_str] = calls
            while len(self._hydrated_dates) > self._cache_days:
                evicted_date, evicted_calls = self._hydrated_dates.popitem(last=False)
                for rec in evicted_calls:
                    self._call_by_id.pop(rec.id, None)
            return calls

    def get_call_by_id(self, call_id: int) -> VesselRecord | None:
        rec = self._call_by_id.get(call_id)
        if rec is not None:
            return rec
        with psycopg.connect(**self._conn_kw) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT call_date::text FROM port_calls WHERE call_id = %s", (call_id,))
                row = cur.fetchone()
        if not row:
            return None
        self.get_calls_for_date(str(row[0])[:10])
        return self._call_by_id.get(call_id)
