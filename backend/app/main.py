"""TabTally FastAPI application entrypoint."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api.auth import router as auth_router
from app.api.outings import router as outings_router
from app.core.config import get_settings
from app.core.database import get_db
from app.core.migrations import run_migrations

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    db = get_db()
    applied = run_migrations(db)
    logger.info("TabTally started (env=%s, db_backend=%s, migrations_applied=%s)", settings.app_env, db.backend, applied)
    yield
    db.close()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="TabTally API",
        description="Smart group expense splitter API with Turso Cloud (libSQL) persistence.",
        version="1.0.0",
        docs_url="/docs" if not settings.is_production else None,
        redoc_url="/redoc" if not settings.is_production else None,
        lifespan=lifespan,
    )

    # CORS
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
        expose_headers=["Content-Disposition"],
    )

    # Trusted hosts (skip strict check only if wildcard set)
    hosts = settings.trusted_host_list
    if hosts and "*" not in hosts:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts)

    # Security headers middleware
    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        if settings.is_production:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    # Validation error formatter
    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError):
        errors = []
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", []) if x != "body")
            errors.append(f"{loc}: {err.get('msg')}" if loc else err.get("msg", "Invalid input"))
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"detail": {"code": "validation_error", "message": "; ".join(errors)}},
        )

    # Safe fallback exception handler (never leak tracebacks)
    @app.exception_handler(Exception)
    async def generic_exception_handler(_request: Request, exc: Exception):
        logger.exception("Unhandled error: %s", exc.__class__.__name__)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": {"code": "internal_error", "message": "An unexpected server error occurred."}},
        )

    # Health & readiness endpoints
    @app.get("/health", tags=["system"])
    def health():
        return {"status": "ok", "service": "tabtally-api"}

    @app.get("/ready", tags=["system"])
    def readiness():
        db = get_db()
        if not db.ping():
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"status": "unavailable", "database": "unreachable"},
            )
        return {"status": "ready", "database": "connected", "backend": db.backend}

    app.include_router(auth_router)
    app.include_router(outings_router)
    return app


app = create_app()
