// Adzuna — free job API with Canadian coverage. https://developer.adzuna.com
import { fetchJson } from "../util.js";

export const name = "adzuna";

export function isConfigured() {
  return Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);
}

export async function search({ title, location, country, maxAgeHours, remoteOnly = false }) {
  const params = new URLSearchParams({
    app_id: process.env.ADZUNA_APP_ID,
    app_key: process.env.ADZUNA_APP_KEY,
    results_per_page: "50",
    what_phrase: title,
    max_days_old: String(Math.max(1, Math.ceil(maxAgeHours / 24))),
    sort_by: "date",
    "content-type": "application/json",
  });
  if (location) params.set("where", location);
  if (remoteOnly) params.set("what_or", "remote work-from-home wfh");

  const url = `https://api.adzuna.com/v1/api/jobs/${country}/search/1?${params}`;
  const data = await fetchJson(url);

  return (data.results || []).map((j) => ({
    source: "Adzuna",
    sourceId: String(j.id),
    title: clean(j.title),
    company: clean(j.company?.display_name) || "Unknown company",
    location: clean(j.location?.display_name) || "",
    postedAt: j.created || null,
    url: j.redirect_url,
    description: clean(j.description) || "",
    salary: formatSalary(j.salary_min, j.salary_max, j.salary_is_predicted),
    remote: /remote/i.test(`${j.title} ${j.description} ${j.location?.display_name}`),
  }));
}

function clean(s) {
  return (s || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function formatSalary(min, max, predicted) {
  if (!min && !max) return "";
  if (predicted === "1" || predicted === 1) return ""; // skip Adzuna's guesses
  const k = (n) => `$${Math.round(n / 1000)}K`;
  if (min && max && min !== max) return `${k(min)}–${k(max)}`;
  return k(min || max);
}
