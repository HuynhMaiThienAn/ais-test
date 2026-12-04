"""DuckDB/Parquet repository with eager metadata + lazy LRU per-date trajectory loading."""

from __future__ import annotations

import json
from collections import OrderedDict, defaultdict
from pathlib import Path
from threading import Lock
from typing import Any

import duckdb
import pandas as pd

from .base import VesselRecord


class ParquetPcsRepository:
    def __init__(self, data_dir: Path, cache_days: int = 16) -> None:
        self.data_dir = data_dir
        self.pts_dir = data_dir / "track_points"
        self.cache_days = cache_days
        self._lock = Lock()
        self._hydrated_dates: OrderedDict[str, list[VesselRecord]] = OrderedDict()

        self.meta: dict[str, Any] = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
        self.default_date: str = str(self.meta.get("defaultDate") or self.meta.get("date"))
        avail = self.meta.get("availableDates") or []
        self.date_info: dict[str, dict[str, Any]] = {str(d["date"]): d for d in avail}
        self.zones: list[dict[str, Any]] = json.loads((data_dir / "zones.json").read_text(encoding="utf-8"))

        photos_path = data_dir / "ship_photos.json"
        self.photos: dict[str, Any] = (
            json.loads(photos_path.read_text(encoding="utf-8"))
            if photos_path.exists()
            else {"byImo": {}}
        )

        con = duckdb.connect()
        v_p = (data_dir / "vessels.parquet").as_posix()
        c_p = (data_dir / "port_calls.parquet").as_posix()
        a_p = (data_dir / "atons.parquet").as_posix()

        atons_df = con.execute(f"SELECT * FROM read_parquet('{a_p}')").df()
        self.atons: list[dict[str, Any]] = [
            {
                "kind": str(r.kind),
                "mmsi": str(r.mmsi),
                "name": str(r.name),
                "desc": str(r.aid_desc),
                "virtual": bool(r.is_virtual),
                "offPos": int(r.off_pos),
                "lat": float(r.lat),
                "lon": float(r.lon),
            }
            for r in atons_df.itertuples(index=False)
        ]

        joined_df = con.execute(
            f"""
            SELECT c.call_id, c.vessel_id, c.day_rank, c.call_date,
                   v.mmsi, v.imo, v.name, v.cargo_type, v.loa, v.beam,
                   c.dir, c.zone, c.corr, c.m0, c.m1,
                   c.avg_kn, c.max_kn, c.anch_h, c.berth_h, c.transit_h, c.gaps
            FROM read_parquet('{c_p}') c
            JOIN read_parquet('{v_p}') v ON c.vessel_id = v.id
            ORDER BY c.call_date, c.day_rank
            """
        ).df()

        self._calls_by_date_meta: dict[str, list[VesselRecord]] = {str(d["date"]): [] for d in avail}
        self._call_by_id: dict[int, VesselRecord] = {}

        for r in joined_df.itertuples(index=False):
            cid = int(r.call_id)
            d_str = str(r.call_date)[:10]
            rec = VesselRecord(
                id=cid,
                vessel_id=int(r.vessel_id),
                day_rank=int(r.day_rank),
                mmsi=str(r.mmsi),
                imo=str(r.imo) if pd.notna(r.imo) and str(r.imo) != "None" else None,
                name=str(r.name),
                cargo_type=int(r.cargo_type),
                loa=int(r.loa) if pd.notna(r.loa) else None,
                beam=int(r.beam) if pd.notna(r.beam) else None,
                call_date=d_str,
                dir=str(r.dir),
                zone=str(r.zone),
                corr=str(r.corr),
                m0=round(float(r.m0), 1),
                m1=round(float(r.m1), 1),
                avg_kn=round(float(r.avg_kn), 1),
                max_kn=round(float(r.max_kn), 1),
                anch_h=round(float(r.anch_h), 1),
                berth_h=round(float(r.berth_h), 1),
                transit_h=round(float(r.transit_h), 1) if pd.notna(r.transit_h) else None,
                gaps=int(r.gaps),
                segs=[],
            )
            self._calls_by_date_meta.setdefault(d_str, []).append(rec)
            self._call_by_id[cid] = rec

        self.total_calls = len(self._call_by_id)
        # Warm default date on boot
        self.get_calls_for_date(self.default_date)

    def available_date_keys(self) -> list[str]:
        return sorted(self._calls_by_date_meta.keys())

    def get_calls_for_date(self, date_str: str) -> list[VesselRecord]:
        if date_str not in self._calls_by_date_meta:
            return []
        with self._lock:
            if date_str in self._hydrated_dates:
                self._hydrated_dates.move_to_end(date_str)
                return self._hydrated_dates[date_str]

            calls = self._calls_by_date_meta[date_str]
            pt_file = self.pts_dir / f"date={date_str}.parquet"
            if pt_file.exists():
                con = duckdb.connect()
                pts_df = con.execute(
                    f"SELECT call_id, seg_idx, lat, lon, t_min, sog FROM read_parquet('{pt_file.as_posix()}') ORDER BY call_id, seg_idx, t_min"
                ).df()
                segs_by_cid: dict[int, dict[int, list[list[float]]]] = defaultdict(lambda: defaultdict(list))
                for cid, sidx, lat, lon, t_min, sog in zip(
                    pts_df["call_id"].to_numpy(),
                    pts_df["seg_idx"].to_numpy(),
                    pts_df["lat"].to_numpy(),
                    pts_df["lon"].to_numpy(),
                    pts_df["t_min"].to_numpy(),
                    pts_df["sog"].to_numpy(),
                ):
                    segs_by_cid[int(cid)][int(sidx)].append(
                        [round(float(lat), 5), round(float(lon), 5), round(float(t_min), 1), round(float(sog), 1)]
                    )
                for rec in calls:
                    smap = segs_by_cid.get(rec.id, {})
                    rec.segs = [smap[k] for k in sorted(smap.keys())]

            self._hydrated_dates[date_str] = calls
            while len(self._hydrated_dates) > self.cache_days:
                evicted_date, evicted_calls = self._hydrated_dates.popitem(last=False)
                if evicted_date != self.default_date:
                    for rec in evicted_calls:
                        rec.segs = []
            return calls

    def get_call_by_id(self, call_id: int) -> VesselRecord | None:
        rec = self._call_by_id.get(call_id)
        if rec is None:
            return None
        if not rec.segs:
            self.get_calls_for_date(rec.call_date)
        return rec
