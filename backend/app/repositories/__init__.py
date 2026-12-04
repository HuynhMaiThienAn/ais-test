"""Repository factory for HCMC PCS BFF."""

from __future__ import annotations

from ..config import (
    DATA_DIR,
    DATA_SOURCE,
    SUPABASE_DB_HOST,
    SUPABASE_DB_NAME,
    SUPABASE_DB_PASS,
    SUPABASE_DB_PORT,
    SUPABASE_DB_USER,
)
from .base import PcsRepository


def load_repository() -> PcsRepository:
    if DATA_SOURCE == "supabase" and SUPABASE_DB_HOST and SUPABASE_DB_PASS:
        from .supabase_repo import SupabasePcsRepository

        return SupabasePcsRepository(
            host=SUPABASE_DB_HOST,
            port=SUPABASE_DB_PORT,
            dbname=SUPABASE_DB_NAME,
            user=SUPABASE_DB_USER,
            password=SUPABASE_DB_PASS,
            fallback_dir=DATA_DIR,
        )
    from .parquet_repo import ParquetPcsRepository

    return ParquetPcsRepository(DATA_DIR)
