from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import settings
from app.db.models import Base
from app.db.session import SessionLocal, engine
from app.ingest.loader import ingest_all


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if settings.data_dir.exists():
            ingest_all(db, settings.data_dir, force=False)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Plan Readiness Score, Counterfactual Chase List, Back-test, and Value Chain Inbox API.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount under /api/* (standard) and /* (direct path compatibility)
app.include_router(router, prefix="/api")
app.include_router(router)
