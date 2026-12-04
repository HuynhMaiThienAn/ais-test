"""Repository abstractions and normalized domain records for HCMC PCS BFF."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(slots=True)
class VesselRecord:
    id: int          # unique call_id across all dates
    vessel_id: int   # deduplicated vessel table id
    day_rank: int    # 0-based index within call_date (#001, #002...)
    mmsi: str
    imo: str | None
    name: str
    cargo_type: int
    loa: int | None
    beam: int | None
    call_date: str
    dir: str
    zone: str
    corr: str
    m0: float
    m1: float
    avg_kn: float
    max_kn: float
    anch_h: float
    berth_h: float
    transit_h: float | None
    gaps: int
    segs: list[list[list[float]]]


class PcsRepository(Protocol):
    meta: dict[str, Any]
    default_date: str
    date_info: dict[str, dict[str, Any]]
    zones: list[dict[str, Any]]
    atons: list[dict[str, Any]]
    photos: dict[str, Any]
    total_calls: int

    def available_date_keys(self) -> list[str]: ...
    def get_calls_for_date(self, date_str: str) -> list[VesselRecord]: ...
    def get_call_by_id(self, call_id: int) -> VesselRecord | None: ...
