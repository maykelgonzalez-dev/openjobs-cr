// Loads jobs.json, fills the filters and draws the job list. The filtering logic lives in filters.js.
import { companyNames, filterJobs, groupJobs, postingLinks } from "./filters.js";

const MODES = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site", unknown: "" };
const BADGES = { cr: "CR", latam: "LATAM", ambiguous: "Unclear" };

// Dates are shown in Costa Rica time, whatever the visitor's time zone is.
const DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Costa_Rica",
  month: "short",
  day: "numeric",
});
const DAY_AND_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Costa_Rica",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const form = document.querySelector("#filters");
const summary = document.querySelector("#summary");
const count = document.querySelector("#count");
const list = document.querySelector("#jobs");
const template = document.querySelector("#job-card");

/** Values without repeats or blanks, in the order they appear. */
function distinct(values) {
  return [...new Set(values.filter(Boolean))];
}

/** A link that opens one original posting in a new tab. */
function postingLink(label, url) {
  const link = document.createElement("a");
  link.href = url;
  link.textContent = `${label} ↗`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

/** A list item for a job, or for the same job posted several times, filled with textContent. */
function groupCard(group) {
  const card = template.content.firstElementChild.cloneNode(true);
  const jobs = group.jobs;
  const places = distinct(jobs.map((job) => job.location));
  card.querySelector(".title").textContent = group.title;
  card.querySelector(".company").textContent = group.company;
  card.querySelector(".location").textContent =
    places.length > 1 ? `${places.length} locations` : (places[0] ?? "");
  card.querySelector(".mode").textContent = distinct(jobs.map((job) => MODES[job.remote_type])).join(" / ");
  for (const match of distinct(jobs.map((job) => job.location_match))) {
    const badge = document.createElement("span");
    badge.className = `badge ${match}`;
    badge.textContent = BADGES[match] ?? "";
    card.querySelector(".meta").append(badge);
  }

  // ISO dates sort as text, so the smallest one is the oldest.
  const firstSeen = jobs.map((job) => job.first_seen).sort()[0];
  const openings = places.length > 1 || jobs.length === 1 ? "" : ` · ${jobs.length} openings`;
  card.querySelector(".seen").textContent = `First seen ${DAY.format(new Date(firstSeen))}${openings}`;

  const links = postingLinks(group);
  const box = card.querySelector(".links");
  if (jobs.length === 1 && links.length === 1) {
    box.append(postingLink("View posting", links[0].url));
  } else {
    box.append(...links.map((link) => postingLink(link.label, link.url)));
  }
  return card;
}

/** The filter values chosen in the form. */
function criteria() {
  return {
    query: form.query.value,
    company: form.company.value,
    mode: form.mode.value,
    showAmbiguous: form.ambiguous.checked,
  };
}

/** Draws the jobs that pass the current filters. */
function render(jobs) {
  const shown = filterJobs(jobs, criteria());
  const groups = groupJobs(shown);
  list.replaceChildren(...groups.map(groupCard));
  const postings = groups.length < shown.length ? ` (${shown.length} postings)` : "";
  count.textContent = shown.length
    ? `Showing ${groups.length} jobs${postings}`
    : "No jobs match these filters.";
}

async function main() {
  let data;
  try {
    const response = await fetch("jobs.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    summary.textContent = "Could not load the jobs. Please try again later.";
    console.error(error);
    return;
  }

  summary.textContent = `${data.count} open jobs · updated ${DAY_AND_TIME.format(new Date(data.generated_at))} (Costa Rica time)`;
  for (const name of companyNames(data.jobs)) {
    form.company.add(new Option(name, name));
  }
  form.addEventListener("input", () => render(data.jobs));
  form.addEventListener("submit", (event) => event.preventDefault());
  render(data.jobs);
}

main();
