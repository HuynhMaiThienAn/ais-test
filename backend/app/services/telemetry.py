"""Domain & BFF aggregation logic for 170-date live AIS telemetry, port status, analytics, and ML."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from statistics import median
from typing import Any

from ..repositories.base import PcsRepository, VesselRecord

MID_FLAGS: dict[str, tuple[str, str, str]] = {
    "574": ("🇻🇳", "VN", "Vietnam"), "636": ("🇱🇷", "LR", "Liberia"), "637": ("🇱🇷", "LR", "Liberia"),
    "477": ("🇭🇰", "HK", "Hong Kong"), "563": ("🇸🇬", "SG", "Singapore"), "564": ("🇸🇬", "SG", "Singapore"),
    "565": ("🇸🇬", "SG", "Singapore"), "566": ("🇸🇬", "SG", "Singapore"), "538": ("🇲🇭", "MH", "Marshall Islands"),
    "351": ("🇵🇦", "PA", "Panama"), "352": ("🇵🇦", "PA", "Panama"), "353": ("🇵🇦", "PA", "Panama"),
    "354": ("🇵🇦", "PA", "Panama"), "355": ("🇵🇦", "PA", "Panama"), "356": ("🇵🇦", "PA", "Panama"),
    "357": ("🇵🇦", "PA", "Panama"), "370": ("🇵🇦", "PA", "Panama"), "371": ("🇵🇦", "PA", "Panama"),
    "372": ("🇵🇦", "PA", "Panama"), "373": ("🇵🇦", "PA", "Panama"), "374": ("🇵🇦", "PA", "Panama"),
    "308": ("🇧🇸", "BS", "Bahamas"), "309": ("🇧🇸", "BS", "Bahamas"), "311": ("🇧🇸", "BS", "Bahamas"),
    "412": ("🇨🇳", "CN", "China"), "413": ("🇨🇳", "CN", "China"), "414": ("🇨🇳", "CN", "China"),
    "440": ("🇰🇷", "KR", "South Korea"), "441": ("🇰🇷", "KR", "South Korea"),
    "431": ("🇯🇵", "JP", "Japan"), "432": ("🇯🇵", "JP", "Japan"), "416": ("🇹🇼", "TW", "Taiwan"),
    "304": ("🇦🇬", "AG", "Antigua & Barbuda"), "305": ("🇦🇬", "AG", "Antigua & Barbuda"),
    "548": ("🇵🇭", "PH", "Philippines"), "525": ("🇮🇩", "ID", "Indonesia"), "533": ("🇲🇾", "MY", "Malaysia"),
    "567": ("🇹🇭", "TH", "Thailand"), "255": ("🇵🇹", "PT", "Portugal"), "248": ("🇲🇹", "MT", "Malta"),
    "249": ("🇲🇹", "MT", "Malta"), "209": ("🇨🇾", "CY", "Cyprus"), "210": ("🇨🇾", "CY", "Cyprus"),
    "232": ("🇬🇧", "GB", "United Kingdom"), "235": ("🇬🇧", "GB", "United Kingdom"),
    "668": ("🇸🇹", "ST", "São Tomé"), "667": ("🇸🇱", "SL", "Sierra Leone"), "572": ("🇹🇻", "TV", "Tuvalu"),
    "576": ("🇻🇺", "VU", "Vanuatu"),
}


def flag_info(mmsi: str) -> dict[str, str]:
    mid = (mmsi or "")[:3]
    f = MID_FLAGS.get(mid)
    if f:
        return {"emoji": f[0], "code": f[1], "name": f[2]}
    return {"emoji": "🌐", "code": mid or "—", "name": f"MID {mid or '—'}"}


def cargo_code(rank: int) -> str:
    return f"#{rank + 1:03d}"


def cargo_label(code: int) -> str:
    if 71 <= code <= 74:
        return "Hazmat Cargo"
    if 75 <= code <= 78:
        return "Special Cargo"
    if code == 79:
        return "Cargo / Container"
    return "General Cargo"


def cargo_group(code: int) -> str:
    if code == 79:
        return "cont"
    if 71 <= code <= 74:
        return "haz"
    if 75 <= code <= 78:
        return "spec"
    return "gen"


def bearing_rad(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    d_lon = math.radians(b_lon - a_lon)
    lat1 = math.radians(a_lat)
    lat2 = math.radians(b_lat)
    return math.atan2(
        math.sin(d_lon) * math.cos(lat2),
        math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(d_lon),
    )


def _point_in_ring(lat: float, lon: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        yi, xi = ring[i][0], ring[i][1]
        yj, xj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


class PcsBffService:
    def __init__(self, repo: PcsRepository) -> None:
        self.repo = repo
        self.zone_by_name = {z["name"]: z for z in repo.zones}
        self._zone_polys: list[tuple[str, list[list[list[float]]]]] = []
        for z in repo.zones:
            poly = z["poly"]
            rings = poly if (poly and isinstance(poly[0][0], (list, tuple))) else [poly]
            self._zone_polys.append((z["name"], rings))

    def resolve_date(self, date_str: str | None) -> tuple[str, dict[str, Any], list[VesselRecord]]:
        d = date_str if (date_str and date_str in self.repo.date_info) else self.repo.default_date
        d_meta = self.repo.date_info.get(d) or {
            "date": d,
            "baseUtcSec": int(self.repo.meta["baseUtcSec"]),
            "durationMin": int(self.repo.meta.get("durationMin", 1440)),
            "peakMin": int(self.repo.meta.get("peakMin", 731)),
        }
        return d, d_meta, self.repo.get_calls_for_date(d)

    def fmt_vn_short(self, base_utc_s: int, t_min: float) -> str:
        dt = datetime.fromtimestamp(base_utc_s + t_min * 60 + 7 * 3600, tz=timezone.utc)
        return dt.strftime("%b %d %H:%M")

    def fmt_vn_clock(self, base_utc_s: int, t_min: float) -> str:
        dt = datetime.fromtimestamp(base_utc_s + t_min * 60 + 7 * 3600, tz=timezone.utc)
        return dt.strftime("%a %b %d · %H:%M UTC+7")

    def fmt_utc_and_local(self, base_utc_s: int, t_min: float) -> dict[str, str]:
        sec = base_utc_s + t_min * 60
        u = datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%d/%m/%Y %H:%M +00:00")
        l = datetime.fromtimestamp(sec + 7 * 3600, tz=timezone.utc).strftime("%d/%m/%Y %H:%M +07:00")
        return {"utc": u, "local": l}

    def zone_at_latlon(self, lat: float, lon: float) -> str | None:
        for name, rings in self._zone_polys:
            for ring in rings:
                if _point_in_ring(lat, lon, ring):
                    return name
        return None

    def interp_track_at(self, v: VesselRecord, t_min: float) -> dict[str, Any] | None:
        if t_min < v.m0 or t_min > v.m1:
            return None
        for s_idx, seg in enumerate(v.segs):
            if not seg or t_min < seg[0][2] or t_min > seg[-1][2]:
                continue
            lo, hi = 0, len(seg) - 1
            while hi - lo > 1:
                mid = (lo + hi) >> 1
                if seg[mid][2] <= t_min:
                    lo = mid
                else:
                    hi = mid
            p0, p1 = seg[lo], seg[hi]
            dt = (p1[2] - p0[2]) or 1.0
            u = max(0.0, min(1.0, (t_min - p0[2]) / dt))
            lat = round(p0[0] + (p1[0] - p0[0]) * u, 5)
            lon = round(p0[1] + (p1[1] - p0[1]) * u, 5)
            sog = round(p0[3] + (p1[3] - p0[3]) * u, 1)
            rad = round(bearing_rad(p0[0], p0[1], p1[0], p1[1]), 4)
            hdg = int(round(((rad * 180.0 / math.pi) + 360.0) % 360.0))
            moving = sog >= 0.8
            is_anch = (not moving) and (lat < 10.46 or v.zone == "Vũng Tàu Anch.")
            return {
                "lat": lat,
                "lon": lon,
                "sog": sog,
                "rad": rad,
                "hdg": hdg,
                "moving": moving,
                "isAnch": is_anch,
                "segIdx": s_idx,
                "ptIdx": lo,
            }
        return None

    def resolve_photo(self, v: VesselRecord) -> str | None:
        by_imo = self.repo.photos.get("byImo") or {}
        if v.imo and v.imo in by_imo:
            return by_imo[v.imo]
        return None

    def passes_filters(
        self,
        v: VesselRecord,
        pos: dict[str, Any] | None,
        *,
        mode: str = "live",
        window: str = "all",
        dir_filt: str = "all",
        corr_filt: str = "all",
        zone_filt: str = "all",
        cargo_filt: str = "all",
        anom_filt: str = "all",
        speed_min: float | None = None,
        speed_max: float | None = None,
        search: str = "",
    ) -> bool:
        if dir_filt != "all" and v.dir != dir_filt:
            return False
        if corr_filt != "all" and v.corr != corr_filt:
            return False
        if zone_filt != "all" and v.zone != zone_filt:
            return False
        if cargo_filt != "all" and cargo_group(v.cargo_type) != cargo_filt:
            return False
        if anom_filt == "slow" and (v.transit_h or 0.0) < 4.5:
            return False
        if anom_filt == "gaps" and v.gaps < 5:
            return False
        sp = pos["sog"] if pos else v.avg_kn
        if speed_min is not None and sp < speed_min:
            return False
        if speed_max is not None and sp > speed_max:
            return False
        if mode == "history" and window != "all":
            if window == "am" and v.m0 >= 720:
                return False
            if window == "pm" and v.m1 < 720:
                return False
        q = search.strip().lower()
        if q:
            fl = flag_info(v.mmsi)
            zm = self.zone_by_name.get(v.zone)
            z_extra = f"{zm['code']} {' '.join(zm['terminals'])}" if zm else ""
            hay = f"{cargo_code(v.day_rank)} {v.name} {v.mmsi} {v.imo or ''} {v.zone} {z_extra} {fl['name']} {fl['code']}".lower()
            if q not in hay:
                return False
        return True

    def serialize_fleet_item(self, v: VesselRecord, pos: dict[str, Any] | None) -> dict[str, Any]:
        fl = flag_info(v.mmsi)
        tone = "crit" if v.anch_h >= 48 else ("warn" if v.anch_h >= 8 else "ok")
        dot_color = "#dc2626" if v.anch_h >= 48 else ("#d97706" if v.anch_h >= 8 else "#16a34a")
        if pos:
            hint = f"Moving · {pos['sog']:.1f} kn" if pos["moving"] else f"Idle · {v.anch_h}h"
        else:
            hint = f"Idle · {v.anch_h}h"
        return {
            "id": v.id,
            "rank": v.day_rank,
            "code": cargo_code(v.day_rank),
            "mmsi": v.mmsi,
            "imo": v.imo,
            "name": v.name,
            "flag": fl,
            "cargoType": v.cargo_type,
            "cargoLabel": cargo_label(v.cargo_type),
            "dir": v.dir,
            "zone": v.zone,
            "corr": v.corr,
            "anchH": v.anch_h,
            "berthH": v.berth_h,
            "transitH": v.transit_h,
            "avgKn": v.avg_kn,
            "tone": tone,
            "dotColor": dot_color,
            "hint": hint,
            "pos": pos,
        }

    def compute_port_stats(self, calls: list[VesselRecord], mode: str = "live", t_min: float = 731.0, window: str = "all") -> list[dict[str, Any]]:
        stats: dict[str, dict[str, Any]] = {}
        for z in self.repo.zones:
            stats[z["name"]] = {
                "code": z["code"],
                "name": z["name"],
                "short": z["short"],
                "kind": z["kind"],
                "col": z["col"],
                "terminals": z["terminals"],
                "center": z["center"],
                "bounds": z["bounds"],
                "total": 0,
                "berthed": 0,
                "anchored": 0,
                "inbound": 0,
                "outbound": 0,
                "wait8": 0,
                "wait48": 0,
                "waits": [],
                "ships": [],
            }

        for v in calls:
            if mode == "live":
                pos = self.interp_track_at(v, t_min)
                if not pos:
                    continue
                phys = self.zone_at_latlon(pos["lat"], pos["lon"])
                z_name = phys or (v.zone if v.zone in stats else None)
                if not z_name or z_name not in stats:
                    continue
                s = stats[z_name]
                s["total"] += 1
                if pos["isAnch"]:
                    s["anchored"] += 1
                elif not pos["moving"]:
                    s["berthed"] += 1
                elif v.dir == "in":
                    s["inbound"] += 1
                elif v.dir == "out":
                    s["outbound"] += 1
                if v.anch_h >= 8:
                    s["wait8"] += 1
                if v.anch_h >= 48:
                    s["wait48"] += 1
                s["waits"].append(v.anch_h)
                s["ships"].append(self.serialize_fleet_item(v, pos))
            else:
                if (window == "am" and v.m0 >= 720) or (window == "pm" and v.m1 < 720) or v.zone not in stats:
                    continue
                s = stats[v.zone]
                s["total"] += 1
                if v.dir == "in":
                    s["inbound"] += 1
                elif v.dir == "out":
                    s["outbound"] += 1
                if v.anch_h >= 8:
                    s["wait8"] += 1
                if v.anch_h >= 48:
                    s["wait48"] += 1
                s["waits"].append(v.anch_h)
                s["ships"].append(self.serialize_fleet_item(v, None))

        out = []
        for z in self.repo.zones:
            s = stats[z["name"]]
            waits = s.pop("waits")
            s["medWait"] = round(float(median(waits)), 1) if waits else 0.0
            if s["wait48"] >= 2 or s["wait8"] >= 6 or (s["kind"] == "anchorage" and s["anchored"] >= 14):
                s["status"] = "Congested"
            elif s["wait8"] >= 2 or s["total"] >= 10:
                s["status"] = "Busy"
            else:
                s["status"] = "Normal"
            out.append(s)
        return out

    def build_live_frame(
        self,
        t_min: float,
        *,
        date: str | None = None,
        filt: str = "all",
        dir_filt: str = "all",
        corr_filt: str = "all",
        zone_filt: str = "all",
        cargo_filt: str = "all",
        anom_filt: str = "all",
        speed_min: float | None = None,
        speed_max: float | None = None,
        search: str = "",
        sort_by: str = "id",
    ) -> dict[str, Any]:
        d_str, d_meta, calls = self.resolve_date(date)
        max_m = max(1, int(d_meta.get("durationMin", 1440)) - 1)
        base_utc_s = int(d_meta["baseUtcSec"])
        t_clamped = max(0.0, min(float(max_m), float(t_min)))

        base: list[tuple[VesselRecord, dict[str, Any]]] = []
        for v in calls:
            pos = self.interp_track_at(v, t_clamped)
            if not pos:
                continue
            if not self.passes_filters(
                v, pos, mode="live", dir_filt=dir_filt, corr_filt=corr_filt, zone_filt=zone_filt,
                cargo_filt=cargo_filt, anom_filt=anom_filt, speed_min=speed_min, speed_max=speed_max, search=search,
            ):
                continue
            base.append((v, pos))

        counts = {
            "all": len(base),
            "in": sum(1 for v, _ in base if v.dir == "in"),
            "wait8": sum(1 for v, _ in base if v.anch_h >= 8),
            "wait48": sum(1 for v, _ in base if v.anch_h >= 48),
        }

        filtered = [
            (v, p) for v, p in base
            if (filt == "all")
            or (filt == "in" and v.dir == "in")
            or (filt == "wait8" and v.anch_h >= 8)
            or (filt == "wait48" and v.anch_h >= 48)
        ]

        if sort_by == "az":
            filtered.sort(key=lambda x: (x[0].name.lower(), x[0].day_rank))
        elif sort_by == "wait":
            filtered.sort(key=lambda x: (-x[0].anch_h, x[0].day_rank))
        elif sort_by == "speed":
            filtered.sort(key=lambda x: (-x[1]["sog"], x[0].day_rank))
        else:
            filtered.sort(key=lambda x: x[0].day_rank)

        moving_cnt = sum(1 for _, p in filtered if p["moving"])
        anch_cnt = sum(1 for _, p in filtered if p["isAnch"])
        berthed_cnt = len(filtered) - moving_cnt - anch_cnt

        return {
            "ok": True,
            "date": d_str,
            "durationMin": int(d_meta.get("durationMin", 1440)),
            "peakMin": int(d_meta.get("peakMin", 0)),
            "simMin": round(t_clamped, 2),
            "tsShort": self.fmt_vn_short(base_utc_s, t_clamped),
            "tsClock": self.fmt_vn_clock(base_utc_s, t_clamped),
            "counts": counts,
            "summary": {
                "active": len(filtered),
                "moving": moving_cnt,
                "berthed": berthed_cnt,
                "anchored": anch_cnt,
                "w8": sum(1 for v, _ in filtered if v.anch_h >= 8),
                "w48": sum(1 for v, _ in filtered if v.anch_h >= 48),
            },
            "ports": self.compute_port_stats(calls, mode="live", t_min=t_clamped),
            "vessels": [self.serialize_fleet_item(v, p) for v, p in filtered],
        }

    def build_history_view(
        self,
        window: str = "all",
        *,
        date: str | None = None,
        start_min: float | None = None,
        end_min: float | None = None,
        filt: str = "all",
        dir_filt: str = "all",
        corr_filt: str = "all",
        zone_filt: str = "all",
        cargo_filt: str = "all",
        anom_filt: str = "all",
        speed_min: float | None = None,
        speed_max: float | None = None,
        search: str = "",
        sort_by: str = "id",
    ) -> dict[str, Any]:
        d_str, _, calls = self.resolve_date(date)
        base = [
            v for v in calls
            if self.passes_filters(
                v, None, mode="history", window=window, dir_filt=dir_filt, corr_filt=corr_filt,
                zone_filt=zone_filt, cargo_filt=cargo_filt, anom_filt=anom_filt,
                speed_min=speed_min, speed_max=speed_max, search=search,
            )
            and (start_min is None or v.m1 >= start_min)
            and (end_min is None or v.m0 <= end_min)
        ]
        counts = {
            "all": len(base),
            "in": sum(1 for v in base if v.dir == "in"),
            "wait8": sum(1 for v in base if v.anch_h >= 8),
            "wait48": sum(1 for v in base if v.anch_h >= 48),
        }
        filtered = [
            v for v in base
            if (filt == "all")
            or (filt == "in" and v.dir == "in")
            or (filt == "wait8" and v.anch_h >= 8)
            or (filt == "wait48" and v.anch_h >= 48)
        ]
        if sort_by == "az":
            filtered.sort(key=lambda v: (v.name.lower(), v.day_rank))
        elif sort_by == "wait":
            filtered.sort(key=lambda v: (-v.anch_h, v.day_rank))
        elif sort_by == "speed":
            filtered.sort(key=lambda v: (-v.avg_kn, v.day_rank))
        else:
            filtered.sort(key=lambda v: v.day_rank)

        polylines: list[list[list[float]]] = []
        z_counts: dict[str, int] = {}
        for v in filtered:
            if v.zone != "Sea / Transit":
                z_counts[v.zone] = z_counts.get(v.zone, 0) + 1
            for seg in v.segs:
                polylines.append([[p[0], p[1]] for p in seg])

        top_zone = max(z_counts.items(), key=lambda kv: kv[1]) if z_counts else None

        return {
            "ok": True,
            "date": d_str,
            "window": window,
            "counts": counts,
            "summary": {
                "total": len(filtered),
                "w8": sum(1 for v in filtered if v.anch_h >= 8),
                "w48": sum(1 for v in filtered if v.anch_h >= 48),
                "topZone": f"{top_zone[0]} ({top_zone[1]})" if top_zone else "—",
            },
            "ports": self.compute_port_stats(calls, mode="history", window=window),
            "vessels": [self.serialize_fleet_item(v, None) for v in filtered],
            "polylines": polylines,
        }

    def get_vessel_detail(self, cid: int, t_min: float | None = None) -> dict[str, Any] | None:
        v = self.repo.get_call_by_id(cid)
        if not v or not v.segs:
            return None
        _, d_meta, _ = self.resolve_date(v.call_date)
        base_utc_s = int(d_meta["baseUtcSec"])
        pos = self.interp_track_at(v, t_min) if t_min is not None else None
        last_seg = v.segs[-1]
        last_pt = last_seg[-1]
        return {
            **self.serialize_fleet_item(v, pos),
            "callDate": v.call_date,
            "loa": v.loa,
            "beam": v.beam,
            "maxKn": v.max_kn,
            "m0": v.m0,
            "m1": v.m1,
            "windowStr": f"{self.fmt_vn_short(base_utc_s, v.m0)} → {self.fmt_vn_short(base_utc_s, v.m1)}",
            "gaps": v.gaps,
            "lastLatLon": [last_pt[0], last_pt[1]],
            "photoUrl": self.resolve_photo(v),
            "segs": v.segs,
        }

    def build_port_board(self, zone: str, mode: str = "live", t_min: float = 731.0, window: str = "all", date: str | None = None) -> dict[str, Any]:
        d_str, d_meta, calls = self.resolve_date(date)
        base_utc_s = int(d_meta["baseUtcSec"])
        stats = self.compute_port_stats(calls, mode=mode, t_min=t_min, window=window)
        target = next((s for s in stats if s["name"] == zone), stats[0] if stats else None)
        arr, inp, dep = [], [], []
        if target:
            for item in target["ships"]:
                v = self.repo.get_call_by_id(item["id"])
                if not v:
                    continue
                pos = item["pos"]
                if mode == "live" and pos:
                    ref_min = v.m0 if (not pos["moving"] or v.dir == "out") else v.m1
                    row = {**item, "refMin": ref_min, **self.fmt_utc_and_local(base_utc_s, ref_min)}
                    if not pos["moving"]:
                        inp.append(row)
                    elif v.dir == "out":
                        dep.append(row)
                    else:
                        arr.append(row)
                else:
                    ref_min = v.m1 if v.dir == "in" else v.m0
                    row = {**item, "refMin": ref_min, **self.fmt_utc_and_local(base_utc_s, ref_min)}
                    if v.dir == "in":
                        arr.append(row)
                    elif v.dir == "out":
                        dep.append(row)
                    else:
                        inp.append(row)
        return {
            "ok": True,
            "date": d_str,
            "zone": target["name"] if target else zone,
            "mode": mode,
            "rangeLabel": f"Live · {self.fmt_vn_short(base_utc_s, t_min)}" if mode == "live" else f"{d_str} History ({'1st 12h' if window == 'am' else '2nd 12h' if window == 'pm' else 'All 24h'})",
            "arrivals": sorted(arr, key=lambda r: r["refMin"]),
            "inPort": sorted(inp, key=lambda r: -r["refMin"]),
            "departures": sorted(dep, key=lambda r: -r["refMin"]),
        }

    def build_analytics(self, mode: str = "live", t_min: float = 731.0, window: str = "all", date: str | None = None) -> dict[str, Any]:
        d_str, d_meta, calls = self.resolve_date(date)
        base_utc_s = int(d_meta["baseUtcSec"])
        if mode == "live":
            cohort = [v for v in calls if self.interp_track_at(v, t_min) is not None]
            label = f"Live Snapshot ({self.fmt_vn_short(base_utc_s, t_min)})"
        else:
            cohort = [
                v for v in calls
                if not ((window == "am" and v.m0 >= 720) or (window == "pm" and v.m1 < 720))
            ]
            label = f"{d_str} History ({'1st 12h' if window == 'am' else '2nd 12h' if window == 'pm' else 'All 24h'})"

        transits = [v.transit_h for v in cohort if v.transit_h is not None]
        zone_names = ["Cát Lái", "Cái Mép–Thị Vải", "Hiệp Phước", "VICT / Bến Nghé", "Nhà Bè", "Phú Hữu", "Vũng Tàu Anch."]
        by_zone = [{"zone": zn, "count": sum(1 for v in cohort if v.zone == zn)} for zn in zone_names]
        wait_bins = [
            {"label": "< 8h (Normal)", "count": sum(1 for v in cohort if v.anch_h < 8), "color": "#16a34a"},
            {"label": "8–48h", "count": sum(1 for v in cohort if 8 <= v.anch_h < 48), "color": "#d97706"},
            {"label": "≥ 48h", "count": sum(1 for v in cohort if v.anch_h >= 48), "color": "#dc2626"},
        ]
        top_delayed = [
            self.serialize_fleet_item(v, None)
            for v in sorted([x for x in cohort if x.anch_h > 0], key=lambda x: -x.anch_h)[:10]
        ]
        return {
            "ok": True,
            "date": d_str,
            "rangeLabel": label,
            "kpis": {
                "total": len(cohort),
                "wait8": sum(1 for v in cohort if v.anch_h >= 8),
                "wait48": sum(1 for v in cohort if v.anch_h >= 48),
                "medianTransitH": round(float(median(transits)), 1) if transits else None,
            },
            "byZone": by_zone,
            "waitBins": wait_bins,
            "topDelayed": top_delayed,
        }

    def predict_congestion(self, zone: str, corr: str, loa: int, arrival_hour: int, anch_queue: int, date: str | None = None) -> dict[str, Any]:
        _, _, calls = self.resolve_date(date)
        cohort = [v for v in calls if v.zone == zone] or list(calls)
        waits = sorted(v.anch_h for v in cohort)
        transits = sorted(v.transit_h for v in cohort if v.transit_h is not None)
        base_med = waits[len(waits) // 2] if waits else 2.5
        base_p85 = waits[min(len(waits) - 1, int(len(waits) * 0.85))] if waits else 12.0
        tr_med = transits[len(transits) // 2] if transits else 3.4

        loa_mult = 1.32 if loa >= 220 else (1.15 if loa >= 160 else 0.95)
        peak_mult = 1.22 if (7 <= arrival_hour <= 11 or 16 <= arrival_hour <= 20) else 0.94
        q_add = max(0.0, (anch_queue - 10) * 0.45)
        corr_add = 0.8 if corr == "Soài Rạp" and loa >= 170 else 0.0

        p50 = round(max(0.3, base_med * loa_mult * peak_mult + q_add + corr_add), 1)
        p85 = round(max(p50 + 2.5, base_p85 * loa_mult * peak_mult + q_add * 1.4 + corr_add), 1)
        prob8 = min(96, max(4, int(round(18 + p50 * 4.2 + max(0, anch_queue - 8) * 1.8))))
        prob48 = min(85, max(1, int(round(max(0.0, (p85 - 18.0) * 1.35)))))
        risk = "High" if (prob48 >= 30 or p50 >= 14) else ("Moderate" if (prob8 >= 40 or p50 >= 6) else "Low")

        return {
            "ok": True,
            "zone": zone,
            "corridor": corr,
            "cohortSize": len(cohort),
            "p50WaitH": p50,
            "p85WaitH": p85,
            "expectedTransitH": round(tr_med * (1.1 if corr == "Soài Rạp" else 1.0), 1),
            "probGt8h": prob8,
            "probGt48h": prob48,
            "risk": risk,
            "recommendation": (
                "Hold at Vũng Tàu outer anchorage & align with high-tide pilot slot"
                if risk == "High"
                else ("Pre-book Vũng Tàu pilot boarding 3h ahead to avoid queue buildup" if risk == "Moderate" else "Direct pilot boarding & river transit window clear")
            ),
        }
