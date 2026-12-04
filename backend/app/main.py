"""FastAPI application entrypoint for Ho Chi Minh City - Port Community System BFF."""

from __future__ import annotations

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import FRONTEND_DIST
from .repositories import load_repository
from .routes.bff_router import create_bff_router
from .services.telemetry import PcsBffService

repo = load_repository()
service = PcsBffService(repo)

app = FastAPI(title="Ho Chi Minh City - Port Community System BFF", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(create_bff_router(service))

if (FRONTEND_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")


@app.get("/")
def serve_spa_index():
    index_file = FRONTEND_DIST / "index.html"
    if index_file.exists():
        return FileResponse(index_file, media_type="text/html; charset=utf-8")
    return {"ok": True, "message": "HCMC PCS BFF running. Build frontend/ or run Vite dev server."}


if __name__ == "__main__":
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=8000, reload=False)
