"""Daily Markdown report: what changed in one run, read from the database."""

import sqlite3
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from openjobs_cr.db import MAX_LOW_RUNS

COSTA_RICA = ZoneInfo("America/Costa_Rica")
MATCHES = ("cr", "latam", "ambiguous")

# The queries are short, so they live here like the ones in db.py.
# Move them to .sql files once they grow (see SPEC, V2).
OPEN_BY_MATCH = """
SELECT location_match, COUNT(*) FROM jobs
WHERE closed_at IS NULL
GROUP BY location_match
"""

# first_seen, closed_at and run_id all hold the same run time (`now`).
NEW_JOBS = """
SELECT c.name, j.title, j.location_raw, j.remote_type, j.url
FROM jobs j JOIN companies c ON c.id = j.company_id
WHERE j.first_seen = :run_id
ORDER BY c.name, j.title
"""

CLOSED_JOBS = """
SELECT c.name, j.title, j.first_seen
FROM jobs j JOIN companies c ON c.id = j.company_id
WHERE j.closed_at = :run_id
ORDER BY c.name, j.title
"""

# Untrusted answers of this run, with the company's last trusted one (see db.trusted_answer).
SUDDEN_DROPS = """
SELECT c.name, r.jobs_fetched, r.jobs_kept,
  (SELECT COUNT(*) FROM jobs j WHERE j.company_id = r.company_id AND j.closed_at IS NULL),
  t.jobs_fetched, t.jobs_kept,
  (SELECT COUNT(*) FROM runs l
   WHERE l.company_id = r.company_id AND l.status = 'ok' AND l.trusted = 0
     AND l.id <= r.id AND l.id > COALESCE(t.id, 0))
FROM runs r
JOIN companies c ON c.id = r.company_id
LEFT JOIN runs t ON t.id = (
  SELECT MAX(p.id) FROM runs p
  WHERE p.company_id = r.company_id AND p.status = 'ok' AND p.trusted = 1 AND p.id < r.id
)
WHERE r.run_id = :run_id AND r.status = 'ok' AND r.trusted = 0
  AND EXISTS (SELECT 1 FROM jobs j WHERE j.company_id = r.company_id AND j.closed_at IS NULL)
ORDER BY c.name
"""

INCONSISTENT = """
SELECT c.name, r.jobs_kept, r.jobs_saved
FROM runs r JOIN companies c ON c.id = r.company_id
WHERE r.run_id = :run_id AND r.status = 'ok' AND r.jobs_kept <> r.jobs_saved
ORDER BY c.name
"""

ERRORS = """
SELECT c.name, r.error
FROM runs r JOIN companies c ON c.id = r.company_id
WHERE r.run_id = :run_id AND r.status = 'error'
ORDER BY c.name
"""


def build_report(conn: sqlite3.Connection, run_id: str) -> str:
    """Write the Markdown report of one run."""
    params = {"run_id": run_id}
    open_by_match = dict(conn.execute(OPEN_BY_MATCH).fetchall())
    new = conn.execute(NEW_JOBS, params).fetchall()
    closed = conn.execute(CLOSED_JOBS, params).fetchall()
    warnings = [
        f"**Sudden drop:** {name} returned {fetched} jobs ({kept} in CR) but has {count} open; "
        + (
            "no trusted run yet."
            if base_fetched is None
            else f"the last trusted run returned {base_fetched} ({base_kept} in CR)."
        )
        + f" Nothing closed (low run {low} of {MAX_LOW_RUNS})."
        for name, fetched, kept, count, base_fetched, base_kept, low in conn.execute(
            SUDDEN_DROPS, params
        )
    ] + [
        f"**Inconsistent counts:** {name} kept {kept} jobs but saved {saved}."
        for name, kept, saved in conn.execute(INCONSISTENT, params)
    ]
    # A second line would break the Markdown list; runs keeps the full message.
    errors = [f"{name}: {error.splitlines()[0]}" for name, error in conn.execute(ERRORS, params)]

    run_time = datetime.fromisoformat(run_id).astimezone(COSTA_RICA)
    by_match = " · ".join(f"{match} {open_by_match.get(match, 0)}" for match in MATCHES)
    lines = [
        f"# OpenJobs CR – {run_time.date().isoformat()}",
        "",
        f"Run at {_clock(run_time)} Costa Rica time.",
        "",
        "## Summary",
        "",
        "| Open jobs | New today | Closed today |",
        "|---|---|---|",
        f"| {sum(open_by_match.values())} ({by_match}) | {len(new)} | {len(closed)} |",
        "",
        f"## New jobs ({len(new)})",
        "",
        *_table(
            ["Company", "Title", "Location", "Mode", "Link"],
            [
                [name, title, place or "", mode, f"[open]({url})"]
                for name, title, place, mode, url in new
            ],
        ),
        "",
        f"## Closed jobs ({len(closed)})",
        "",
        *_table(
            ["Company", "Title", "First seen"],
            [[name, title, _cr_date(first_seen)] for name, title, first_seen in closed],
        ),
        "",
        "## Warnings",
        "",
        *_bullets(warnings),
        "",
        f"## Companies with errors ({len(errors)})",
        "",
        *_bullets(errors),
    ]
    return "\n".join(lines) + "\n"


def write_report(text: str, reports_dir: Path, day: date) -> Path:
    """Save the report as reports_dir/YYYY-MM-DD.md and return its path."""
    reports_dir.mkdir(parents=True, exist_ok=True)
    path = reports_dir / f"{day.isoformat()}.md"
    path.write_text(text, encoding="utf-8")
    return path


def _table(headers: list[str], rows: list[list[str]]) -> list[str]:
    """A Markdown table, or "None." when there are no rows."""
    if not rows:
        return ["None."]
    lines = ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers)]
    for row in rows:
        # A "|" inside a title would split the cell, so escape it.
        lines.append("| " + " | ".join(cell.replace("|", "\\|") for cell in row) + " |")
    return lines


def _bullets(items: list[str]) -> list[str]:
    """A Markdown list, or "None." when it is empty."""
    return [f"- {item}" for item in items] or ["None."]


def _clock(moment: datetime) -> str:
    """12-hour time like "6:17 a.m."."""
    suffix = "a.m." if moment.hour < 12 else "p.m."
    return f"{moment.hour % 12 or 12}:{moment.minute:02d} {suffix}"


def _cr_date(iso_time: str) -> str:
    """The Costa Rica calendar date of a stored UTC time."""
    return datetime.fromisoformat(iso_time).astimezone(COSTA_RICA).date().isoformat()
