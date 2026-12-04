"""HTTP + WebSocket BFF routes tailored to React PCS screens (multi-date aware)."""

from __future__ import annotations

import asyncio
from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import PlainTextResponse

from ..services.telemetry import PcsBffService, cargo_code, flag_info


def create_bff_router(svc: PcsBffService) -> APIRouter:
    router = APIRouter(prefix="/api/v1", tags=["pcs-bff"])

    @router.get("/health")
    def health():
        d_keys = svc.repo.available_date_keys()
        return {
            "ok": True,
            "service": "Ho Chi Minh City - Port Community System BFF",
            "defaultDate": svc.repo.default_date,
            "dateCount": len(d_keys),
            "firstDate": d_keys[0] if d_keys else None,
            "lastDate": d_keys[-1] if d_keys else None,
            "totalCalls": svc.repo.total_calls,
            "zones": len(svc.repo.zones),
            "atons": len(svc.repo.atons),
        }

    @router.get("/bootstrap")
    def bootstrap():
        return {
            "ok": True,
            "meta": svc.repo.meta,
            "zones": svc.repo.zones,
            "atons": svc.repo.atons,
        }

    @router.get("/live-frame")
    def live_frame(
        t: float = Query(default=float(svc.repo.meta.get("peakMin", 731))),
        date: str | None = Query(default=None),
        filt: str = Query(default="all"),
        dir: str = Query(default="all"),
        corr: str = Query(default="all"),
        zone: str = Query(default="all"),
        cargo: str = Query(default="all"),
        anom: str = Query(default="all"),
        speed_min: float | None = Query(default=None),
        speed_max: float | None = Query(default=None),
        search: str = Query(default=""),
        sort: str = Query(default="id"),
    ):
        return svc.build_live_frame(
            t,
            date=date,
            filt=filt,
            dir_filt=dir,
            corr_filt=corr,
            zone_filt=zone,
            cargo_filt=cargo,
            anom_filt=anom,
            speed_min=speed_min,
            speed_max=speed_max,
            search=search,
            sort_by=sort,
        )

    @router.get("/history/paths")
    def history_paths(
        window: str = Query(default="all", pattern="^(all|am|pm|custom)$"),
        date: str | None = Query(default=None),
        start_min: float | None = Query(default=None, ge=0, le=1440),
        end_min: float | None = Query(default=None, ge=0, le=1440),
        filt: str = Query(default="all"),
        dir: str = Query(default="all"),
        corr: str = Query(default="all"),
        zone: str = Query(default="all"),
        cargo: str = Query(default="all"),
        anom: str = Query(default="all"),
        speed_min: float | None = Query(default=None),
        speed_max: float | None = Query(default=None),
        search: str = Query(default=""),
        sort: str = Query(default="id"),
    ):
        return svc.build_history_view(
            window=window,
            date=date,
            start_min=start_min,
            end_min=end_min,
            filt=filt,
            dir_filt=dir,
            corr_filt=corr,
            zone_filt=zone,
            cargo_filt=cargo,
            anom_filt=anom,
            speed_min=speed_min,
            speed_max=speed_max,
            search=search,
            sort_by=sort,
        )

    @router.get("/vessels/{call_id}")
    def vessel_detail(call_id: int, t: float | None = Query(default=None)):
        detail = svc.get_vessel_detail(call_id, t_min=t)
        if detail is None:
            raise HTTPException(status_code=404, detail=f"Call {call_id} not found")
        return {"ok": True, "vessel": detail}

    @router.get("/vessels/{call_id}/csv")
    def vessel_csv(call_id: int):
        v = svc.repo.get_call_by_id(call_id)
        if v is None:
            raise HTTPException(status_code=404, detail=f"Call {call_id} not found")
        _, d_meta, _ = svc.resolve_date(v.call_date)
        base_utc_s = int(d_meta["baseUtcSec"])
        fl = flag_info(v.mmsi)
        lines = ["code,date,vessel_name,mmsi,imo,flag,zone,corridor,anchorage_h,berth_h,gaps,seg_idx,time_utc7,lat,lon,sog_kn"]
        for s_idx, seg in enumerate(v.segs):
            for p in seg:
                lines.append(
                    f'{cargo_code(v.day_rank)},{v.call_date},"{v.name}",{v.mmsi},{v.imo or ""},"{fl["name"]}","{v.zone}","{v.corr}",'
                    f'{v.anch_h},{v.berth_h},{v.gaps},{s_idx},"{svc.fmt_vn_short(base_utc_s, p[2])}",{p[0]},{p[1]},{p[3]}'
                )
        fname = "".join(ch if ch.isalnum() or ch in "_-" else "_" for ch in v.name)
        return PlainTextResponse(
            "\n".join(lines),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{fname}_{v.call_date}_voyage.csv"'},
        )

    @router.get("/ports/board")
    def port_board(
        zone: str = Query(default="Cát Lái"),
        mode: str = Query(default="live", pattern="^(live|history)$"),
        t: float = Query(default=float(svc.repo.meta.get("peakMin", 731))),
        window: str = Query(default="all", pattern="^(all|am|pm)$"),
        date: str | None = Query(default=None),
    ):
        return svc.build_port_board(zone=zone, mode=mode, t_min=t, window=window, date=date)

    @router.get("/analytics/summary")
    def analytics_summary(
        mode: str = Query(default="live", pattern="^(live|history)$"),
        t: float = Query(default=float(svc.repo.meta.get("peakMin", 731))),
        window: str = Query(default="all", pattern="^(all|am|pm)$"),
        date: str | None = Query(default=None),
    ):
        return svc.build_analytics(mode=mode, t_min=t, window=window, date=date)

    @router.get("/ml/predict")
    def ml_predict(
        zone: str = Query(default="Cát Lái"),
        corr: str = Query(default="Lòng Tàu"),
        loa: int = Query(default=175, ge=30, le=420),
        hour: int = Query(default=9, ge=0, le=23),
        anch_queue: int = Query(default=16, ge=0, le=80),
        date: str | None = Query(default=None),
    ):
        return svc.predict_congestion(zone=zone, corr=corr, loa=loa, arrival_hour=hour, anch_queue=anch_queue, date=date)

    @router.websocket("/stream/live")
    async def stream_live(ws: WebSocket):
        await ws.accept()
        cur_date = svc.repo.default_date
        _, d_meta, _ = svc.resolve_date(cur_date)
        t_cur = float(d_meta.get("peakMin", 731))
        rate = 1.0
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(ws.receive_json(), timeout=1.0)
                    if "date" in msg:
                        cur_date = str(msg["date"])
                    if "t" in msg:
                        t_cur = float(msg["t"])
                    if "rate" in msg:
                        rate = float(msg["rate"])
                except asyncio.TimeoutError:
                    _, dm, _ = svc.resolve_date(cur_date)
                    t_cur = (t_cur + rate) % float(dm.get("durationMin", 1440))
                await ws.send_json(svc.build_live_frame(t_cur, date=cur_date))
        except WebSocketDisconnect:
            return

    return router
