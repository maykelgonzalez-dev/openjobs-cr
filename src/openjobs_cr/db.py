"""SQLite schema and idempotent loading of companies and jobs."""

import sqlite3
from collections.abc import Iterable
from datetime import datetime
from typing import NamedTuple

from openjobs_cr.models import Company, CompanyRun, Job

SCHEMA = """
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  ats TEXT NOT NULL,
  ats_token TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  source_job_id TEXT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  title TEXT NOT NULL,
  location_raw TEXT,
  country TEXT,
  remote_type TEXT NOT NULL,
  url TEXT NOT NULL,
  description_text TEXT,
  department TEXT,
  published_at TEXT,
  location_match TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  closed_at TEXT,
  UNIQUE (source, source_job_id)
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  run_id TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id),
  started_at TEXT NOT NULL,
  finished_at TEXT,
  jobs_fetched INTEGER,
  jobs_kept INTEGER,
  jobs_saved INTEGER,
  status TEXT NOT NULL,
  error TEXT,
  trusted INTEGER  -- 1 if jobs closed on this answer, 0 if not; NULL when it failed
);
"""

UPSERT_COMPANY = """
INSERT INTO companies (name, ats, ats_token)
VALUES (:name, :ats, :token)
ON CONFLICT (name) DO UPDATE SET
  ats = excluded.ats,
  ats_token = excluded.ats_token
RETURNING id
"""

# first_seen is only written on insert, so a second load keeps the original date.
UPSERT_JOB = """
INSERT INTO jobs (
  source, source_job_id, company_id, title, location_raw, country, remote_type,
  url, description_text, department, published_at, location_match, first_seen, last_seen
) VALUES (
  :source, :source_job_id, :company_id, :title, :location_raw, :country, :remote_type,
  :url, :description_text, :department, :published_at, :location_match, :now, :now
)
ON CONFLICT (source, source_job_id) DO UPDATE SET
  company_id = excluded.company_id,
  title = excluded.title,
  location_raw = excluded.location_raw,
  country = excluded.country,
  remote_type = excluded.remote_type,
  url = excluded.url,
  description_text = excluded.description_text,
  department = excluded.department,
  published_at = excluded.published_at,
  location_match = excluded.location_match,
  last_seen = excluded.last_seen,
  closed_at = NULL  -- a job that shows up again is open again
"""


def init_db(conn: sqlite3.Connection) -> None:
    """Create the tables if they do not exist yet, and update older databases."""
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(SCHEMA)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(runs)")}
    if "trusted" not in columns:
        # Databases made before the column existed: their ok runs closed jobs.
        with conn:
            conn.execute("ALTER TABLE runs ADD COLUMN trusted INTEGER")
            conn.execute("UPDATE runs SET trusted = 1 WHERE status = 'ok'")


def upsert_company(conn: sqlite3.Connection, company: Company) -> int:
    """Insert or update a company and return its id."""
    with conn:
        row = conn.execute(UPSERT_COMPANY, company.model_dump()).fetchone()
    return row[0]


def save_jobs(conn: sqlite3.Connection, jobs: Iterable[Job], company_id: int, now: datetime) -> int:
    """Insert new jobs, update known ones, and return how many rows were saved."""
    rows = [_job_row(job, company_id, now) for job in jobs]
    with conn:
        cursor = conn.executemany(UPSERT_JOB, rows)
    return cursor.rowcount


# save_jobs just stamped last_seen = now on every job it received,
# so an open job with an older last_seen did not come in this run.
CLOSE_MISSING = """
UPDATE jobs SET closed_at = :now
WHERE company_id = :company_id
  AND closed_at IS NULL
  AND last_seen < :now
"""


def close_missing(conn: sqlite3.Connection, company_id: int, now: datetime) -> int:
    """Close the company's open jobs that were not saved at `now`; return how many."""
    params = {"company_id": company_id, "now": now.isoformat()}
    with conn:
        cursor = conn.execute(CLOSE_MISSING, params)
    return cursor.rowcount


INSERT_RUN = """
INSERT INTO runs (
  run_id, company_id, started_at, finished_at,
  jobs_fetched, jobs_kept, jobs_saved, status, error, trusted
) VALUES (
  :run_id, :company_id, :started_at, :finished_at,
  :jobs_fetched, :jobs_kept, :jobs_saved, :status, :error, :trusted
)
"""


def record_run(conn: sqlite3.Connection, run: CompanyRun) -> None:
    """Save what happened with one company in this run."""
    row = run.model_dump()
    row["started_at"] = run.started_at.isoformat()
    row["finished_at"] = run.finished_at.isoformat()
    with conn:
        conn.execute(INSERT_RUN, row)


class Baseline(NamedTuple):
    """The counts of the company's last trusted answer."""

    fetched: int
    kept: int


LAST_TRUSTED = """
SELECT jobs_fetched, jobs_kept FROM runs
WHERE company_id = ? AND status = 'ok' AND trusted = 1
ORDER BY id DESC
LIMIT 1
"""

# Untrusted answers since the last trusted one: the length of the current low streak.
LOW_RUNS = """
SELECT COUNT(*) FROM runs
WHERE company_id = :company_id AND status = 'ok' AND trusted = 0
  AND id > COALESCE(
    (SELECT MAX(id) FROM runs WHERE company_id = :company_id AND status = 'ok' AND trusted = 1),
    0
  )
"""


def last_trusted(conn: sqlite3.Connection, company_id: int) -> Baseline | None:
    """The counts of the company's last trusted answer; None if there is none yet."""
    row = conn.execute(LAST_TRUSTED, (company_id,)).fetchone()
    return Baseline(*row) if row else None


def low_runs(conn: sqlite3.Connection, company_id: int) -> int:
    """How many untrusted answers in a row the company gave since its last trusted one."""
    return conn.execute(LOW_RUNS, {"company_id": company_id}).fetchone()[0]


# An answer below 40% of the last trusted one (a drop of more than 60%) may be a glitch.
DROP_LIMIT = 0.4
# A drop that lasts this many runs in a row is real, so jobs close on the last one.
MAX_LOW_RUNS = 3
# With fewer CR jobs than this, a big change in their count is normal, not a glitch.
MIN_CR_JOBS = 5


def trusted_answer(fetched: int, kept: int, baseline: Baseline | None, low_runs: int) -> bool:
    """Whether an answer is safe to close missing jobs on."""
    if low_runs >= MAX_LOW_RUNS - 1:
        return True
    if baseline is None:
        return fetched > 0
    if fetched < baseline.fetched * DROP_LIMIT:
        return False
    return baseline.kept < MIN_CR_JOBS or kept >= baseline.kept * DROP_LIMIT


def _job_row(job: Job, company_id: int, now: datetime) -> dict:
    """Turn a Job into the named parameters of UPSERT_JOB."""
    return {
        "source": job.source,
        "source_job_id": job.source_job_id,
        "company_id": company_id,
        "title": job.title,
        "location_raw": job.location_raw,
        "country": job.country,
        "remote_type": job.remote_type,
        "url": str(job.url),
        "description_text": job.description_text,
        "department": job.department,
        "published_at": job.published_at.isoformat() if job.published_at else None,
        "location_match": job.location_match,
        "now": now.isoformat(),
    }
