import { test } from "node:test";
import assert from "node:assert/strict";
import {
  companyNames,
  filterJobs,
  groupJobs,
  normalize,
  postingLinks,
  safeUrl,
} from "../../web/filters.js";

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

test("search finds every word in any order, ignoring extra spaces", () => {
  assert.deepEqual(titles(filterJobs(JOBS, { query: "  engineer encora jose " })), ["Data Engineer"]);
  assert.deepEqual(titles(filterJobs(JOBS, { query: "engineer cloudbeds" })), []);
});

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

const job = (title, company, location, url) => ({
  title,
  company,
  location,
  url,
  location_match: "cr",
  remote_type: "remote",
});

test("groupJobs joins same company and title", () => {
  const jobs = [
    job("React Engineer", "Bluelight", "Heredia", "https://a/1"),
    job("Data Engineer", "Encora", "Costa Rica", "https://b/1"),
    job("React Engineer", "Bluelight", "Liberia", "https://a/2"),
  ];
  assert.deepEqual(
    groupJobs(jobs).map((group) => [group.title, group.jobs.length]),
    [
      ["React Engineer", 2],
      ["Data Engineer", 1],
    ],
  );
});

test("groupJobs keeps companies apart", () => {
  const jobs = [
    job("QA Engineer", "Encora", "CR", "https://a/1"),
    job("QA Engineer", "Experian", "CR", "https://b/1"),
  ];
  assert.equal(groupJobs(jobs).length, 2);
});

test("groupJobs ignores case, accents and spaces", () => {
  const jobs = [
    job("Ingeniería de Datos", "Encora", "CR", "https://a/1"),
    job("ingenieria de datos ", "Encora", "CR", "https://a/2"),
  ];
  assert.equal(groupJobs(jobs).length, 1);
});

test("postingLinks names links by location", () => {
  const [group] = groupJobs([
    job("Dev", "Bluelight", "Heredia, Costa Rica", "https://a/1"),
    job("Dev", "Bluelight", "Liberia, Costa Rica", "https://a/2"),
  ]);
  assert.deepEqual(
    postingLinks(group).map((link) => link.label),
    ["Heredia", "Liberia"],
  );
});

test("postingLinks numbers openings in the same place", () => {
  const [group] = groupJobs([
    job("BA", "Encora", "Costa Rica", "https://a/1"),
    job("BA", "Encora", "Costa Rica", "https://a/2"),
  ]);
  assert.deepEqual(
    postingLinks(group).map((link) => link.label),
    ["Opening 1", "Opening 2"],
  );
});

test("postingLinks drops unsafe urls", () => {
  const [group] = groupJobs([
    job("Dev", "X", "Heredia", "javascript:alert(1)"),
    job("Dev", "X", "Liberia", "https://a/2"),
  ]);
  assert.deepEqual(
    postingLinks(group).map((link) => link.url),
    ["https://a/2"],
  );
});
