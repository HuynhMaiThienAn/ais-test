"""Configuration for the HCMC Port Community System BFF."""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.getenv("PCS_DATA_DIR", str(ROOT_DIR / "data" / "pcs_lean")))
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

DATA_SOURCE = os.getenv("DATA_SOURCE", "supabase").lower()  # "supabase" | "parquet"
SUPABASE_DB_HOST = os.getenv("SUPABASE_DB_HOST", "aws-1-ap-southeast-1.pooler.supabase.com")
SUPABASE_DB_PORT = int(os.getenv("SUPABASE_DB_PORT", "5432"))
SUPABASE_DB_NAME = os.getenv("SUPABASE_DB_NAME", "postgres")
SUPABASE_DB_USER = os.getenv("SUPABASE_DB_USER", "postgres.ktyrvlnxetufffjyvglz")
SUPABASE_DB_PASS = os.getenv("SUPABASE_DB_PASS", "UZHU!yif2qE5r_m")
