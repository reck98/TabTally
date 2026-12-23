"""Versioned SQL migrations compatible with Turso Cloud (libSQL) and SQLite."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from app.core.database import DatabaseClient

logger = logging.getLogger(__name__)

MIGRATIONS: list[tuple[int, str, str]] = [
    (
        1,
        "initial_schema",
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            email TEXT NOT NULL UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            email_verified INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
        CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            refresh_token_hash TEXT NOT NULL UNIQUE,
            user_agent TEXT,
            expires_at TEXT NOT NULL,
            revoked_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(refresh_token_hash);

        CREATE TABLE IF NOT EXISTS verification_codes (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL COLLATE NOCASE,
            code_hash TEXT NOT NULL,
            purpose TEXT NOT NULL CHECK (purpose IN ('email_verification', 'login_otp', 'email_change')),
            expires_at TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            used_at TEXT,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_verification_email_purpose ON verification_codes(email, purpose, created_at);

        CREATE TABLE IF NOT EXISTS password_reset_tokens (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            expires_at TEXT NOT NULL,
            used_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id);

        CREATE TABLE IF NOT EXISTS outings (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL,
            name TEXT NOT NULL,
            date TEXT NOT NULL,
            location TEXT,
            currency TEXT NOT NULL DEFAULT 'INR',
            description TEXT,
            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_outings_owner_id ON outings(owner_id, date DESC);

        CREATE TABLE IF NOT EXISTS participants (
            id TEXT PRIMARY KEY,
            outing_id TEXT NOT NULL,
            name TEXT NOT NULL,
            email TEXT,
            phone TEXT,
            avatar TEXT,
            notes TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (outing_id) REFERENCES outings(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_participants_outing_id ON participants(outing_id);

        CREATE TABLE IF NOT EXISTS expenses (
            id TEXT PRIMARY KEY,
            outing_id TEXT NOT NULL,
            description TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'Food',
            total_amount_minor INTEGER NOT NULL CHECK (total_amount_minor >= 0),
            quantity REAL NOT NULL DEFAULT 1,
            payer_participant_id TEXT NOT NULL,
            split_method TEXT NOT NULL DEFAULT 'equal',
            is_adjustment INTEGER NOT NULL DEFAULT 0,
            adjustment_type TEXT,
            is_tax_inclusive INTEGER NOT NULL DEFAULT 0,
            date TEXT NOT NULL,
            notes TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (outing_id) REFERENCES outings(id) ON DELETE CASCADE,
            FOREIGN KEY (payer_participant_id) REFERENCES participants(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_expenses_outing_id ON expenses(outing_id, date DESC);
        CREATE INDEX IF NOT EXISTS idx_expenses_payer ON expenses(payer_participant_id);

        CREATE TABLE IF NOT EXISTS expense_allocations (
            id TEXT PRIMARY KEY,
            expense_id TEXT NOT NULL,
            participant_id TEXT NOT NULL,
            amount_minor INTEGER NOT NULL,
            allocation_type TEXT NOT NULL DEFAULT 'equal',
            share_value REAL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE,
            FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_allocations_expense_id ON expense_allocations(expense_id);
        CREATE INDEX IF NOT EXISTS idx_allocations_participant_id ON expense_allocations(participant_id);

        CREATE TABLE IF NOT EXISTS payments (
            id TEXT PRIMARY KEY,
            outing_id TEXT NOT NULL,
            payer_participant_id TEXT NOT NULL,
            receiver_participant_id TEXT NOT NULL,
            amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
            payment_date TEXT NOT NULL,
            reference TEXT,
            status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'partial', 'pending')),
            created_at TEXT NOT NULL,
            FOREIGN KEY (outing_id) REFERENCES outings(id) ON DELETE CASCADE,
            FOREIGN KEY (payer_participant_id) REFERENCES participants(id) ON DELETE RESTRICT,
            FOREIGN KEY (receiver_participant_id) REFERENCES participants(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_payments_outing_id ON payments(outing_id, payment_date DESC);

        CREATE TABLE IF NOT EXISTS shared_links (
            id TEXT PRIMARY KEY,
            outing_id TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            expires_at TEXT,
            revoked_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (outing_id) REFERENCES outings(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_shared_links_outing ON shared_links(outing_id);
        CREATE INDEX IF NOT EXISTS idx_shared_links_token ON shared_links(token_hash);
        """,
    ),
    (
        2,
        "allow_negative_adjustments_and_multiple_payers",
        """
        CREATE TABLE IF NOT EXISTS expense_payers (
            id TEXT PRIMARY KEY,
            expense_id TEXT NOT NULL,
            participant_id TEXT NOT NULL,
            amount_minor INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE,
            FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_expense_payers_expense ON expense_payers(expense_id);
        CREATE INDEX IF NOT EXISTS idx_expense_payers_participant ON expense_payers(participant_id);
        """,
    ),
]


def run_migrations(db: DatabaseClient) -> list[int]:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        )
        """
    )
    existing_rows = db.fetchall("SELECT version FROM schema_migrations")
    applied = {int(r["version"]) for r in existing_rows}
    newly_applied: list[int] = []

    for version, name, sql in MIGRATIONS:
        if version in applied:
            continue
        logger.info("Applying migration %s: %s", version, name)
        db.executescript(sql)
        db.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
            (version, name, datetime.now(timezone.utc).isoformat()),
        )
        newly_applied.append(version)

    return newly_applied
