import nodemailer from "nodemailer";
import settings from "../settings.js";
import { escapeHtml as e, hoursAgo } from "./util.js";

export function buildReport({ scored, reviews, stats, dateLabel, provider, discovered = [] }) {
  const top = scored.filter((j) => j.ai.score >= 7);
  const maybe = scored.filter((j) => j.ai.score >= settings.minScoreToEmail && j.ai.score < 7);

  const subject = top.length
    ? `${settings.email.subjectPrefix}: ${top.length} strong match${top.length > 1 ? "es" : ""} today (${dateLabel})`
    : maybe.length
      ? `${settings.email.subjectPrefix}: ${maybe.length} possible match${maybe.length > 1 ? "es" : ""} (${dateLabel})`
      : `${settings.email.subjectPrefix}: no strong matches today (${dateLabel})`;

  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#18181b">
<div style="max-width:680px;margin:0 auto;padding:24px 16px">
  <h1 style="font-size:22px;margin:0 0 4px">Today's job matches</h1>
  <p style="margin:0 0 20px;color:#52525b;font-size:14px">${e(dateLabel)} · ${stats.fetched} jobs found in the last ${settings.maxAgeHours}h · ${stats.scored} new ones scored</p>

  ${discovered.length ? section("New titles found in your resume", "The agent read your resumes and is now also searching for these roles.", `<div style="background:#fff;border-radius:12px;padding:16px;margin-bottom:12px;font-size:13px"><ul style="margin:0;padding-left:18px">${discovered.map((d) => `<li style="margin-bottom:6px"><b>${e(d.title)}</b>: ${e(d.reason)}</li>`).join("")}</ul></div>`) : ""}
  ${reviews.length ? section("Resume check", "Your resume changed (or this is the first run), so here's a full review.", reviews.map(reviewCard).join("")) : ""}
  ${top.length ? section("Apply", "Strong fits, score 7+", top.map(jobCard).join("")) : ""}
  ${maybe.length ? section("Worth a look", `Score ${settings.minScoreToEmail}–6`, maybe.map(jobCard).join("")) : ""}
  ${!top.length && !maybe.length ? `<div style="background:#fff;border-radius:12px;padding:20px;font-size:15px">${stats.scored ? `None of the ${stats.scored} new jobs scored ${settings.minScoreToEmail}+ today.` : stats.candidates ? `${stats.candidates} jobs matched your titles but the AI step failed, so they couldn't be scored. See the warning below.` : `No new matching jobs found today (${stats.fetched} found before filtering).`} The agent will check again tomorrow.</div>` : ""}

  <p style="color:#a1a1aa;font-size:12px;margin-top:24px">Sources: ${e(stats.perSource ? Object.entries(stats.perSource).map(([k, n]) => `${k} (${n})`).join(", ") : stats.sources.join(", ") || "none")}${stats.dropped ? ` · Filtered out: ${e(stats.dropped)}` : ""} · AI: ${e(provider)}${stats.errors.length ? `<br>Warnings: ${e(stats.errors.join(" | "))}` : ""}</p>
</div></body></html>`;

  return { subject, html };
}

function section(title, sub, body) {
  return `<h2 style="font-size:17px;margin:24px 0 2px">${e(title)}</h2>
<p style="margin:0 0 10px;color:#71717a;font-size:13px">${e(sub)}</p>${body}`;
}

function jobCard(j) {
  const color = j.ai.score >= 8 ? "#16a34a" : j.ai.score >= 7 ? "#65a30d" : "#ca8a04";
  const age = hoursAgo(j.postedAt);
  const ageText = age == null ? "today" : age < 1 ? "just now" : `${Math.round(age)}h ago`;
  const where = j.abroad ? `Remote · ${String(j.country).toUpperCase()} company` : j.location + (j.remote ? " · Remote" : "");
  const meta = [where, j.salary, `Posted ${ageText}`, j.source].filter(Boolean).map(e).join(" · ");
  const edits = j.ai.edits.length
    ? `<div style="margin-top:10px;font-size:13px"><b>Edit before applying:</b><ul style="margin:4px 0 0;padding-left:18px">${j.ai.edits.map((x) => `<li>${e(x)}</li>`).join("")}</ul></div>`
    : "";
  return `<div style="background:#fff;border-radius:12px;padding:16px;margin-bottom:12px;border-left:4px solid ${color}">
  <div style="font-size:13px;color:${color};font-weight:700">${j.ai.score}/10 · ${e(j.ai.verdict)}${j.ai.creative ? " · Creative field" : ""}${j.fromResume ? " · Found from your resume" : ""}</div>
  <div style="font-size:16px;font-weight:600;margin-top:4px">${e(j.title)}</div>
  <div style="font-size:14px;color:#3f3f46">${e(j.company)}</div>
  <div style="font-size:12px;color:#71717a;margin-top:4px">${meta}</div>
  <div style="font-size:13px;margin-top:10px"><b>Use:</b> ${e(j.ai.resume)} resume. ${e(j.ai.why)}</div>
  ${edits}
  <a href="${e(j.url)}" style="display:inline-block;margin-top:12px;background:#18181b;color:#fff;text-decoration:none;padding:8px 14px;border-radius:8px;font-size:13px">View &amp; apply →</a>
</div>`;
}

function reviewCard(r) {
  return `<div style="background:#fff;border-radius:12px;padding:16px;margin-bottom:12px">
  <div style="font-size:16px;font-weight:600">${e(r.label)} · ${r.score}/10</div>
  <div style="font-size:13px;color:#3f3f46;margin-top:4px">${e(r.summary)}</div>
  ${r.strengths.length ? `<div style="font-size:13px;margin-top:8px"><b>Strengths:</b> ${r.strengths.map(e).join("; ")}</div>` : ""}
  ${r.fixes.length ? `<div style="font-size:13px;margin-top:8px"><b>Fix:</b><ol style="margin:4px 0 0;padding-left:18px">${r.fixes.map((x) => `<li>${e(x)}</li>`).join("")}</ol></div>` : ""}
</div>`;
}

export async function sendEmail({ subject, html }) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error("GMAIL_USER and GMAIL_APP_PASSWORD secrets are required to send email.");

  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass: pass.replace(/\s+/g, "") } });
  await transport.sendMail({ from: `Job Agent <${user}>`, to: settings.email.to, subject, html });
}
