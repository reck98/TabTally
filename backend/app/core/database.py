"""Unified database adapter supporting Turso Cloud (libSQL) in production
and local SQLite fallback strictly for development/testing.
All queries must use parameterized `?` placeholders.
"""
from __future__ import annotations

import logging
import os
import sqlite3
import threading
from contextlib import contextmanager
from typing import Any, Iterable, Iterator, Optional, Sequence

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)


class RowDict(dict):
    """Dictionary row supporting attribute-free key access."""
    pass


class DatabaseClient:
    """Thread-safe wrapper presenting a consistent parameterized API
    for both Turso (libsql-client) and local SQLite dev fallback.
    """

    def __init__(self, settings: Optional[Settings] = None):
        self.settings = settings or get_settings()
        self.backend = "sqlite"
        self._local = threading.local()
        self._libsql_client = None
        self._init_backend()

    def _init_backend(self) -> None:
        if self.settings.use_turso:
            url = self.settings.turso_database_url.strip()
            token = self.settings.turso_auth_token.strip()
            # Normalize libsql:// to https:// for libsql-client HTTP reliability if needed
            if url.startswith("libsql://"):
                http_url = "https://" + url[len("libsql://"):]
            else:
                http_url = url
            try:
                import libsql_client  # type: ignore

                self._libsql_client = libsql_client.create_client_sync(
                    url=http_url,
                    auth_token=token or None,
                )
                self.backend = "turso"
                logger.info("Connected to Turso libSQL database")
                return
            except Exception as exc:
                if self.settings.is_production:
                    raise RuntimeError(f"Failed to connect to Turso in production: {exc}") from exc
                logger.warning("Turso connection failed in %s; falling back to local SQLite: %s", self.settings.app_env, exc)

        if self.settings.is_production:
            raise RuntimeError(
                "TURSO_DATABASE_URL is required in production. Local SQLite fallback is disabled."
            )

        self.backend = "sqlite"
        db_path = self.settings.dev_sqlite_path
        if db_path != ":memory:":
            parent = os.path.dirname(os.path.abspath(db_path))
            os.makedirs(parent, exist_ok=True)
        self._db_path = db_path
        # Keep a persistent connection for :memory: databases
        self._memory_conn: Optional[sqlite3.Connection] = None
        if db_path == ":memory:":
            conn = sqlite3.connect(":memory:", check_same_thread=False)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON;")
            self._memory_conn = conn

    def _get_sqlite_conn(self) -> sqlite3.Connection:
        if self._memory_conn is not None:
            return self._memory_conn
        conn = getattr(self._local, "conn", None)
        if conn is None:
            conn = sqlite3.connect(self._db_path, timeout=30.0, check_same_thread=False)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.execute("PRAGMA journal_mode = WAL;")
            self._local.conn = conn
        return conn

    def execute(self, sql: str, params: Sequence[Any] = ()) -> int:
        """Execute a write statement and return affected row count."""
        if self.backend == "turso":
            rs = self._libsql_client.execute(sql, list(params))
            return int(getattr(rs, "rows_affected", 0) or 0)
        conn = self._get_sqlite_conn()
        cur = conn.execute(sql, list(params))
        if not getattr(self._local, "in_tx", False):
            conn.commit()
        return cur.rowcount

    def executemany(self, sql: str, seq_params: Iterable[Sequence[Any]]) -> None:
        if self.backend == "turso":
            import libsql_client  # type: ignore

            stmts = [libsql_client.Statement(sql, list(p)) for p in seq_params]
            if stmts:
                self._libsql_client.batch(stmts)
            return
        conn = self._get_sqlite_conn()
        conn.executemany(sql, [list(p) for p in seq_params])
        if not getattr(self._local, "in_tx", False):
            conn.commit()

    def executescript(self, sql: str) -> None:
        statements = [s.strip() for s in sql.split(";") if s.strip()]
        if self.backend == "turso":
            import libsql_client  # type: ignore

            stmts = [libsql_client.Statement(s) for s in statements]
            if stmts:
                self._libsql_client.batch(stmts)
            return
        conn = self._get_sqlite_conn()
        conn.executescript(sql)
        conn.commit()

    def fetchone(self, sql: str, params: Sequence[Any] = ()) -> Optional[RowDict]:
        if self.backend == "turso":
            rs = self._libsql_client.execute(sql, list(params))
            if not rs.rows:
                return None
            return RowDict(zip(rs.columns, rs.rows[0]))
        conn = self._get_sqlite_conn()
        row = conn.execute(sql, list(params)).fetchone()
        return RowDict(dict(row)) if row is not None else None

    def fetchall(self, sql: str, params: Sequence[Any] = ()) -> list[RowDict]:
        if self.backend == "turso":
            rs = self._libsql_client.execute(sql, list(params))
            return [RowDict(zip(rs.columns, r)) for r in rs.rows]
        conn = self._get_sqlite_conn()
        rows = conn.execute(sql, list(params)).fetchall()
        return [RowDict(dict(r)) for r in rows]

    @contextmanager
    def transaction(self) -> Iterator["DatabaseClient"]:
        if self.backend == "turso":
            # libsql-client sync batching handles multi-statement atomicity via statements when needed;
            # yield self for consistent interface.
            yield self
            return
        conn = self._get_sqlite_conn()
        already_in_tx = getattr(self._local, "in_tx", False)
        if already_in_tx:
            yield self
            return
        self._local.in_tx = True
        try:
            conn.execute("BEGIN")
            yield self
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            self._local.in_tx = False

    def ping(self) -> bool:
        try:
            row = self.fetchone("SELECT 1 AS ok")
            return bool(row and row.get("ok") == 1)
        except Exception:
            return False

    def close(self) -> None:
        if self.backend == "turso" and self._libsql_client is not None:
            try:
                self._libsql_client.close()
            except Exception:
                pass
        if self.backend == "sqlite":
            conn = getattr(self._local, "conn", None)
            if conn is not None:
                conn.close()
                self._local.conn = None
            if self._memory_conn is not None:
                self._memory_conn.close()
                self._memory_conn = None


_db_instance: Optional[DatabaseClient] = None


def get_db() -> DatabaseClient:
    global _db_instance
    if _db_instance is None:
        _db_instance = DatabaseClient()
    return _db_instance


def set_db(client: DatabaseClient) -> None:
    global _db_instance
    _db_instance = client
