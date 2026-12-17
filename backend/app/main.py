import json
import logging
import os
import threading
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import record_http_metric, router, warm_startup_caches
from app.config import settings
from app.db.models import Base
from app.db.session import SessionLocal, engine
from app.ingest.loader import ingest_all

logger = logging.getLogger("destila")
if not logger.handlers:
    handler = logging.StreamHandler()
    logger.addHandler(handler)
logger.setLevel(logging.INFO)


class _RateLimiter:
    def __init__(self, max_per_minute: int = 1200):
        self.max_per_minute = max_per_minute
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, client_ip: str) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[client_ip]
            while q and now - q[0] > 60.0:
                q.popleft()
            if len(q) >= self.max_per_minute:
                return False
            q.append(now)
            return True


_rate_limiter = _RateLimiter(max_per_minute=int(os.getenv("DESTILA_RATE_LIMIT_PER_MIN", "12000")))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if settings.data_dir.exists():
            ingest_all(db, settings.data_dir, force=False)
            warm_info = warm_startup_caches(db)
            logger.info(json.dumps({"event": "startup_cache_warmed", **warm_info}))
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.1.0",
    description="Plan Readiness Score, Counterfactual Chase List, Back-test, and Value Chain Inbox API.",
    lifespan=lifespan,
)

cors_origins_env = os.getenv(
    "DESTILA_CORS_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:15173,http://localhost:15173",
)
allowed_origins = [o.strip() for o in cors_origins_env.split(",") if o.strip()]

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class ObservabilityAndSecurityMiddleware:
    """Pure ASGI middleware for request IDs, rate limiting, security headers, metrics, and JSON logs."""

    def __init__(self, app_inner):
        self.app = app_inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers") or [])
        raw_req_id = headers.get(b"x-request-id")
        req_id = raw_req_id.decode("latin-1") if raw_req_id else uuid.uuid4().hex[:12]
        client = scope.get("client")
        client_ip = client[0] if client else "unknown"
        path = scope.get("path", "/")
        method = scope.get("method", "GET")

        if not _rate_limiter.allow(client_ip):
            resp = JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please retry shortly.", "request_id": req_id},
            )
            await resp(scope, receive, send)
            return

        t0 = time.perf_counter()
        status_code = 500

        async def send_wrapper(message):
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
                hdrs = list(message.get("headers") or [])
                hdrs.extend(
                    [
                        (b"x-request-id", req_id.encode("latin-1")),
                        (b"x-content-type-options", b"nosniff"),
                        (b"x-frame-options", b"DENY"),
                        (b"referrer-policy", b"strict-origin-when-cross-origin"),
                    ]
                )
                message["headers"] = hdrs
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except Exception as exc:
            dur_ms = (time.perf_counter() - t0) * 1000
            record_http_metric(path, 500, dur_ms)
            logger.error(
                json.dumps(
                    {
                        "event": "http_error",
                        "request_id": req_id,
                        "method": method,
                        "path": path,
                        "duration_ms": round(dur_ms, 2),
                        "error": str(exc),
                    }
                )
            )
            raise

        dur_ms = (time.perf_counter() - t0) * 1000
        record_http_metric(path, status_code, dur_ms)
        if os.getenv("DESTILA_ACCESS_LOG", "1") != "0":
            logger.info(
                json.dumps(
                    {
                        "event": "http_request",
                        "request_id": req_id,
                        "method": method,
                        "path": path,
                        "status": status_code,
                        "duration_ms": round(dur_ms, 2),
                    }
                )
            )


app.add_middleware(ObservabilityAndSecurityMiddleware)


# Mount under /api/* (standard) and /* (direct path compatibility)
app.include_router(router, prefix="/api")
app.include_router(router)
