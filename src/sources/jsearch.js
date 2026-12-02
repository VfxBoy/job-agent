// JSearch (RapidAPI) — LinkedIn, Indeed, Glassdoor, Monster etc. via Google for Jobs.
import { fetchJson } from "../util.js";

export const name = "jsearch";

export function isConfigured() {
  return Boolean(process.env.RAPIDAPI_KEY);
}

export async function search({ title, location, country, maxAgeHours, remoteOnly = false }) {
  const where = location || countryName(country);
  const params = new URLSearchParams({
    query: remoteOnly ? `${title} remote` : `${title} in ${where}`,
    page: "1",
    num_pages: "1",
    country,
    date_posted: maxAgeHours <= 24 ? "today" : maxAgeHours <= 72 ? "3days" : "week",
  });
  if (remoteOnly) params.set("work_from_home", "true");

  const headers = {
    "X-RapidAPI-Key": process.env.RAPIDAPI_KEY,
    "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
  };
  // JSearch moved its search endpoint to /search-v2 (Nov 2026); fall back to /search just in case
  let data;
  try {
    data = await fetchJson(`https://jsearch.p.rapidapi.com/search-v2?${params}`, { headers });
  } catch (err) {
    if (!/HTTP 404/.test(err.message)) throw err;
    data = await fetchJson(`https://jsearch.p.rapidapi.com/search?${params}`, { headers });
  }

  // v5 may nest results; accept any of the known shapes
  const list = Array.isArray(data.data) ? data.data
    : Array.isArray(data.data?.jobs) ? data.data.jobs
    : Array.isArray(data.data?.data) ? data.data.data
    : Array.isArray(data.jobs) ? data.jobs
    : [];
  if (!list.length && data.status && data.status !== "OK") {
    throw new Error(`JSearch status ${data.status}: ${JSON.stringify(data.error || data.message || "").slice(0, 200)}`);
  }
  return list.map((j) => ({
    source: j.job_publisher ? `${j.job_publisher}` : "JSearch",
    sourceId: String(j.job_id),
    title: (j.job_title || "").trim(),
    company: j.employer_name || "Unknown company",
    location: [j.job_city, j.job_state].filter(Boolean).join(", ") || j.job_country || "",
    postedAt: j.job_posted_at_datetime_utc || null,
    url: j.job_apply_link || j.job_google_link,
    description: (j.job_description || "").replace(/\s+/g, " ").trim(),
    salary: formatSalary(j.job_min_salary, j.job_max_salary, j.job_salary_period),
    remote: Boolean(j.job_is_remote),
  }));
}

function countryName(code) {
  return { ca: "Canada", us: "USA", gb: "United Kingdom" }[code] || code;
}

function formatSalary(min, max, period) {
  if (!min && !max) return "";
  const per = period && period !== "YEAR" ? `/${period.toLowerCase()}` : "";
  const f = (n) => (period === "YEAR" || !period ? `$${Math.round(n / 1000)}K` : `$${n}`);
  if (min && max && min !== max) return `${f(min)}–${f(max)}${per}`;
  return `${f(min || max)}${per}`;
}
