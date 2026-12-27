import { test } from "node:test";
import assert from "node:assert/strict";
import { companyNames, filterJobs, normalize, safeUrl } from "../../web/filters.js";

const JOBS = [
  {
    title: "Data Engineer",
    company: "Encora",
    location: "San José, Costa Rica",
    location_match: "cr",
    remote_type: "hybrid",
  },
  {
    title: "Backend Developer",
    company: "Cloudbeds",
    location: "Remote - LATAM",
    location_match: "latam",
    remote_type: "remote",
  },
  {
    title: "Chef Instructor",
    company: "Backcountry",
    location: null,
    location_match: "ambiguous",
    remote_type: "unknown",
  },
];
const titles = (jobs) => jobs.map((job) => job.title);

test("search ignores case and accents", () => {
  assert.deepEqual(titles(filterJobs(JOBS, { query: "JOSE" })), ["Data Engineer"]);
});

test("search matches title or company", () => {
  assert.deepEqual(titles(filterJobs(JOBS, { query: "cloudbeds" })), ["Backend Developer"]);
  assert.deepEqual(titles(filterJobs(JOBS, { query: "engineer" })), ["Data Engineer"]);
});

test("ambiguous jobs hidden by default", () => {
  assert.deepEqual(titles(filterJobs(JOBS, {})), ["Data Engineer", "Backend Developer"]);
  assert.equal(filterJobs(JOBS, { showAmbiguous: true }).length, 3);
});

test("company and mode filters combine", () => {
  assert.deepEqual(titles(filterJobs(JOBS, { mode: "remote" })), ["Backend Developer"]);
  assert.deepEqual(filterJobs(JOBS, { company: "Encora", mode: "remote" }), []);
});

test("null location is safe", () => {
  assert.equal(filterJobs(JOBS, { query: "chef", showAmbiguous: true }).length, 1);
});

test("safeUrl rejects non web links", () => {
  assert.equal(safeUrl("https://jobs.lever.co/x/1"), "https://jobs.lever.co/x/1");
  assert.equal(safeUrl("http://example.com"), "http://example.com/");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("not a url"), null);
  assert.equal(safeUrl(null), null);
});

test("normalize strips accents", () => {
  assert.equal(normalize("Ingeniería en San José"), "ingenieria en san jose");
});

test("companyNames are unique and sorted", () => {
  assert.deepEqual(companyNames([...JOBS, JOBS[0]]), ["Backcountry", "Cloudbeds", "Encora"]);
});
