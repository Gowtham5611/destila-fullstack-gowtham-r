"""Pre-fork Docker bootstrap: create schema, idempotently seed CSV data, and warm caches."""

from __future__ import annotations

import logging
import time

from app.api.routes import warm_startup_caches
from app.config import settings
from app.db.models import Base
from app.db.session import SessionLocal, engine
from app.ingest.loader import ingest_all

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("destila.bootstrap")


def main() -> None:
    t0 = time.perf_counter()
    log.info("Creating DB tables if absent...")
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if settings.data_dir.exists():
            t1 = time.perf_counter()
            summary = ingest_all(db, settings.data_dir, force=False)
            log.info("Ingest done in %.2fs: %s", time.perf_counter() - t1, summary)
            t2 = time.perf_counter()
            warm = warm_startup_caches(db)
            log.info("Warmup done in %.2fs: %s", time.perf_counter() - t2, warm)
        else:
            log.warning("Data directory %s not found; starting without seed.", settings.data_dir)
    finally:
        db.close()
    log.info("Bootstrap completed in %.2fs", time.perf_counter() - t0)


if __name__ == "__main__":
    main()
