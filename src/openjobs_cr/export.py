"""Public JSON for the web page: open jobs, with only public fields."""

import json
import sqlite3
from datetime import datetime
from pathlib import Path

# Only these columns leave the database. Never the description (SPEC section 7):
# the page is an index that sends people to the original posting.
OPEN_JOBS = """
SELECT
  j.title,
  c.name AS company,
  j.location_raw AS location,
  j.location_match,
  j.remote_type,
  j.published_at,
  j.first_seen,
  j.url
FROM jobs j JOIN companies c ON c.id = j.company_id
WHERE j.closed_at IS NULL
ORDER BY j.first_seen DESC, c.name, j.title
"""


def build_export(conn: sqlite3.Connection, generated_at: datetime) -> dict:
    """Collect the open jobs into the structure the web page reads."""
    cursor = conn.cursor()
    cursor.row_factory = sqlite3.Row  # rows readable by column name, only here
    jobs = [dict(row) for row in cursor.execute(OPEN_JOBS)]
    for job in jobs:
        job["first_seen"] = _seconds(job["first_seen"])
        job["published_at"] = _seconds(job["published_at"])
    return {
        "generated_at": generated_at.isoformat(timespec="seconds"),
        "count": len(jobs),
        "jobs": jobs,
    }


def _seconds(iso_time: str | None) -> str | None:
    """The same time without fractions of a second, which JavaScript may not read."""
    if iso_time is None:
        return None
    return datetime.fromisoformat(iso_time).isoformat(timespec="seconds")


def write_export(data: dict, path: Path) -> None:
    """Write the JSON as UTF-8, keeping accents readable ("José", not "Jos\\u00e9")."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
