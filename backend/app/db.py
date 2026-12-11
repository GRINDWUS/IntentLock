from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path
from typing import Any

from .config import settings


def _connect() -> sqlite3.Connection:
    path = Path(settings.db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = _connect()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS proposals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at INTEGER NOT NULL,
                scenario TEXT NOT NULL,
                human_label TEXT NOT NULL,
                rationale TEXT NOT NULL,
                intent_json TEXT NOT NULL,
                policy_json TEXT NOT NULL,
                agent_sig TEXT NOT NULL,
                allowed INTEGER NOT NULL,
                error_code TEXT,
                reportable_reason INTEGER,
                status TEXT NOT NULL,
                tx_hash TEXT
            );

            CREATE TABLE IF NOT EXISTS activity (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at INTEGER NOT NULL,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                detail TEXT NOT NULL,
                tx_hash TEXT,
                meta_json TEXT
            );
            """
        )
        conn.commit()
    finally:
        conn.close()


def log_activity(
    *,
    event_type: str,
    severity: str,
    title: str,
    detail: str,
    tx_hash: str | None = None,
    meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    now = int(time.time())
    conn = _connect()
    try:
        cur = conn.execute(
            """
            INSERT INTO activity (created_at, event_type, severity, title, detail, tx_hash, meta_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (now, event_type, severity, title, detail, tx_hash, json.dumps(meta or {})),
        )
        conn.commit()
        return {
            "id": cur.lastrowid,
            "createdAt": now,
            "eventType": event_type,
            "severity": severity,
            "title": title,
            "detail": detail,
            "txHash": tx_hash,
            "meta": meta or {},
        }
    finally:
        conn.close()


def list_activity(limit: int = 50) -> list[dict[str, Any]]:
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT * FROM activity ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
        return [
            {
                "id": r["id"],
                "createdAt": r["created_at"],
                "eventType": r["event_type"],
                "severity": r["severity"],
                "title": r["title"],
                "detail": r["detail"],
                "txHash": r["tx_hash"],
                "meta": json.loads(r["meta_json"] or "{}"),
            }
            for r in rows
        ]
    finally:
        conn.close()


def save_proposal(
    *,
    scenario: str,
    human_label: str,
    rationale: str,
    intent: dict[str, Any],
    policy: dict[str, Any],
    agent_sig: str,
    allowed: bool,
    error_code: str | None,
    reportable_reason: int | None,
    status: str,
    tx_hash: str | None = None,
) -> dict[str, Any]:
    now = int(time.time())
    conn = _connect()
    try:
        cur = conn.execute(
            """
            INSERT INTO proposals (
                created_at, scenario, human_label, rationale, intent_json, policy_json,
                agent_sig, allowed, error_code, reportable_reason, status, tx_hash
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                now,
                scenario,
                human_label,
                rationale,
                json.dumps(intent),
                json.dumps(policy),
                agent_sig,
                1 if allowed else 0,
                error_code,
                reportable_reason,
                status,
                tx_hash,
            ),
        )
        conn.commit()
        return {
            "id": cur.lastrowid,
            "createdAt": now,
            "scenario": scenario,
            "humanLabel": human_label,
            "rationale": rationale,
            "intent": intent,
            "policy": policy,
            "agentSig": agent_sig,
            "allowed": allowed,
            "errorCode": error_code,
            "reportableReason": reportable_reason,
            "status": status,
            "txHash": tx_hash,
        }
    finally:
        conn.close()


def list_proposals(limit: int = 30) -> list[dict[str, Any]]:
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT * FROM proposals ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
        return [
            {
                "id": r["id"],
                "createdAt": r["created_at"],
                "scenario": r["scenario"],
                "humanLabel": r["human_label"],
                "rationale": r["rationale"],
                "intent": json.loads(r["intent_json"]),
                "policy": json.loads(r["policy_json"]),
                "agentSig": r["agent_sig"],
                "allowed": bool(r["allowed"]),
                "errorCode": r["error_code"],
                "reportableReason": r["reportable_reason"],
                "status": r["status"],
                "txHash": r["tx_hash"],
            }
            for r in rows
        ]
    finally:
        conn.close()


def update_proposal_status(proposal_id: int, status: str, tx_hash: str | None = None) -> None:
    conn = _connect()
    try:
        if tx_hash:
            conn.execute(
                "UPDATE proposals SET status = ?, tx_hash = ? WHERE id = ?",
                (status, tx_hash, proposal_id),
            )
        else:
            conn.execute(
                "UPDATE proposals SET status = ? WHERE id = ?",
                (status, proposal_id),
            )
        conn.commit()
    finally:
        conn.close()

