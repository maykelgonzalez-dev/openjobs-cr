# OpenJobs CR

A daily pipeline that collects tech job openings in Costa Rica from public recruiting-system APIs, normalizes them, stores them in SQLite without duplicates, writes a report and publishes a simple web page.

**Live page:** https://maykelgonzalez-dev.github.io/openjobs-cr/

OpenJobs CR is an index, not an applicant tracking system: it shows minimal data for each opening and links to the original posting, where people apply. Job descriptions are never republished.

## How it works

Every morning at 6:17 a.m. Costa Rica time (12:17 UTC), a GitHub Actions workflow:

1. **Fetches** the public job list of each company in `config/companies.yaml` from its recruiting system (Greenhouse, Lever or SmartRecruiters), with retries and a pause between companies.
2. **Normalizes** every job into one `Job` model (pydantic) and **filters** it by location: Costa Rica (`cr`), open to Latin America (`latam`) or unclear (`ambiguous`).
3. **Upserts** the jobs into SQLite. Running twice never duplicates a job; `first_seen` and `last_seen` keep its history. Jobs that disappear are closed, and they reopen if they come back. A company that answers with zero jobs only closes them if the next run is empty too.
4. **Records** each company's result in a `runs` table (jobs fetched, kept and saved, or the error).
5. **Writes** a Markdown report (new jobs, closed jobs, warnings, errors) and exports the open jobs to `web/jobs.json`.
6. **Saves** the database and the report in a private data repo, and **publishes** the web page on GitHub Pages.

```text
companies.yaml ─▶ fetch ─▶ normalize ─▶ filter ─▶ SQLite ─┬─▶ report (private)
                  (APIs)   (Job model)  (cr/latam)        └─▶ jobs.json ─▶ web page
```

The full specification is in [SPEC.md](SPEC.md) (in Spanish).

## Project layout

```text
config/companies.yaml        companies to follow: name, recruiting system and board token
src/openjobs_cr/
  connectors/                one module per system: fetch (network) + normalize (pure)
  models.py                  Job, Company and CompanyRun, the central contracts
  filters.py                 Costa Rica / Latin America location rules
  db.py                      schema, idempotent upserts, closing missing jobs
  report.py                  daily Markdown report
  export.py                  public JSON for the web page (no descriptions)
  run.py                     runs everything
  verify.py                  checks that each company's token works
web/                         static page: HTML, CSS and JavaScript, no framework
tests/                       pytest tests with saved API responses, plus web tests
.github/workflows/           ci.yml (tests on every push), daily.yml (daily run)
```

## Run it locally

Requires [uv](https://docs.astral.sh/uv/) and, for the web tests, [Node.js](https://nodejs.org/) 26.

```bash
uv sync                                # install Python 3.12 and dependencies
uv run pytest                          # Python tests (no network: they use saved responses)
node --test "tests/web/*.test.js"      # web tests, with Node's built-in test runner
uv run python -m openjobs_cr.run       # one real run: data/openjobs.db, reports/, web/jobs.json
uv run python -m openjobs_cr.verify    # check that each company's token works
python -m http.server -d web           # see the page at http://localhost:8000
```

The database, the raw API responses, the reports and `web/jobs.json` are generated files and stay out of git.

## Run your own copy

The workflow keeps the database in a separate private repo, because each Actions run starts on a clean machine.

1. **Fork** this repo and edit `config/companies.yaml` with the companies you want to follow.
2. **Create a private repo** named `openjobs-cr-data` in the same account.
3. **Upload a first database.** Run the pipeline once locally and push `data/openjobs.db` to the root of the data repo as `openjobs.db`. The daily run fails on purpose if the database is missing, so it never starts from an empty one by accident.
4. **Create a deploy key**, an SSH key that only opens the data repo:
   ```bash
   ssh-keygen -t ed25519 -N "" -C "openjobs-cr daily workflow" -f data_key
   gh repo deploy-key add data_key.pub --repo <you>/openjobs-cr-data --allow-write --title "openjobs-cr daily workflow"
   gh secret set DATA_DEPLOY_KEY --repo <you>/openjobs-cr < data_key
   rm data_key data_key.pub
   ```
5. **Turn on GitHub Pages** with "GitHub Actions" as the source (Settings → Pages, or `gh api -X POST repos/<you>/openjobs-cr/pages -f build_type=workflow`).
6. **Run the workflow** once from the Actions tab (`daily` → Run workflow), or with `gh workflow run daily`. After that it runs every morning on its own.

## Adding a company

1. Find the company's board on its careers page: the token is the part of the URL that names the company (for example `boards.greenhouse.io/<token>`).
2. Add a line to `config/companies.yaml` with `name`, `ats` and `token`.
3. Run `uv run python -m openjobs_cr.verify` to check that the token answers.

## Sources and data

- Only public, documented job APIs are used. No logins and no scraping of pages.
- The page shows title, company, location, work mode and dates, and links to the original posting. Descriptions are not copied.
- No personal data is stored.

## Status

Version 1 (MVP): Greenhouse, Lever and SmartRecruiters connectors, daily run and web page. Next: more recruiting systems and finding more companies through the public Common Crawl index. See SPEC.md section 8.

## License

© 2026 Maykel Gonzalez. All rights reserved.
