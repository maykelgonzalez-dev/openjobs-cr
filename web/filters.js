// Pure functions to search and filter jobs: no DOM and no network, so Node can test them.

/** Lowercase text without accents, so "San José" matches "jose". */
export function normalize(text) {
  return (text ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Jobs that pass the search and every chosen filter. */
export function filterJobs(jobs, { query = "", company = "", mode = "", showAmbiguous = false }) {
  // Each word must appear somewhere, in any order; extra spaces are ignored.
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return jobs.filter((job) => {
    const text = [job.title, job.company, job.location].map(normalize).join(" ");
    return (
      (showAmbiguous || job.location_match !== "ambiguous") &&
      (!company || job.company === company) &&
      (!mode || job.remote_type === mode) &&
      words.every((word) => text.includes(word))
    );
  });
}

/** The link if it is a web address, otherwise null (blocks "javascript:" links). */
export function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Company names without repeats, in alphabetical order. */
export function companyNames(jobs) {
  return [...new Set(jobs.map((job) => job.company))].sort();
}

/** Jobs with the same company and title in one group, in order of first appearance. */
export function groupJobs(jobs) {
  const groups = new Map();
  for (const job of jobs) {
    const key = `${normalize(job.company)}|${normalize(job.title).trim()}`;
    if (!groups.has(key)) {
      groups.set(key, { company: job.company, title: job.title, jobs: [] });
    }
    groups.get(key).jobs.push(job);
  }
  return [...groups.values()];
}

/** One safe link per posting, named after its place, or numbered when places repeat. */
export function postingLinks(group) {
  const links = group.jobs
    .map((job) => ({ place: (job.location ?? "").split(",")[0].trim(), url: safeUrl(job.url) }))
    .filter((link) => link.url);
  const places = links.map((link) => link.place);
  const byPlace = places.every(Boolean) && new Set(places).size === places.length;
  const labeled = links.map((link, index) => ({
    label: byPlace ? link.place : `Opening ${index + 1}`,
    url: link.url,
  }));
  return byPlace ? labeled.sort((a, b) => a.label.localeCompare(b.label)) : labeled;
}
