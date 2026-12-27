// Loads jobs.json, fills the filters and draws the job list. The filtering logic lives in filters.js.
import { companyNames, filterJobs, safeUrl } from "./filters.js";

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

/** A list item for one job, filled with textContent so no text from the APIs runs as HTML. */
function jobCard(job) {
  const card = template.content.firstElementChild.cloneNode(true);
  card.querySelector(".title").textContent = job.title;
  card.querySelector(".company").textContent = job.company;
  card.querySelector(".location").textContent = job.location ?? "";
  card.querySelector(".mode").textContent = MODES[job.remote_type] ?? "";
  const badge = card.querySelector(".badge");
  badge.textContent = BADGES[job.location_match] ?? "";
  badge.classList.add(job.location_match);
  card.querySelector(".seen").textContent = `First seen ${DAY.format(new Date(job.first_seen))}`;
  const link = card.querySelector(".link");
  const url = safeUrl(job.url);
  if (url) {
    link.href = url;
  } else {
    link.remove();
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
  list.replaceChildren(...shown.map(jobCard));
  count.textContent = shown.length
    ? `Showing ${shown.length} of ${jobs.length} jobs`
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
