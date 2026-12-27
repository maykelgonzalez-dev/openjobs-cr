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
  const words = normalize(query);
  return jobs.filter(
    (job) =>
      (showAmbiguous || job.location_match !== "ambiguous") &&
      (!company || job.company === company) &&
      (!mode || job.remote_type === mode) &&
      [job.title, job.company, job.location].map(normalize).join(" ").includes(words),
  );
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
