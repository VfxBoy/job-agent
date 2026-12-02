# Job Agent

Every evening at about **5 PM Toronto time** this agent:

1. Searches for jobs posted in the **last 24 hours**:
   - **anywhere in Canada** (you're in Toronto; the AI prefers Toronto/GTA), and
   - **outside Canada only if fully work-from-home** (US by default). Hybrid or on-site jobs abroad are dropped, and the AI marks "Skip" on remote jobs that require US residence or work authorization.

   Sources: Adzuna, plus LinkedIn, Indeed, Glassdoor and Monster through JSearch.
2. Keeps only Project Manager / Producer / Coordinator titles, removes duplicates and jobs it has already sent you.
3. Uses AI to score each job against **both resumes**, pick which resume to use, and list edits to make before applying.
4. Emails a ranked report to **ashu.king89@gmail.com**.

It also **reads your resumes** the first time it runs and whenever you replace a resume file:
- gives each resume a **full review** with specific fixes, and
- **discovers other job titles** you qualify for (beyond your list) and searches for those too. The email lists the new titles, and those jobs are tagged *"Found from your resume"*. To turn this off, set `autoDiscoverTitles: false` in `settings.js`.

---

## Setup (one time, about 30 minutes)

### 1. Get your keys
| Key | Where | Needed? |
|---|---|---|
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | developer.adzuna.com → Register | Yes (free) |
| `NVIDIA_API_KEY` | build.nvidia.com → sign in → Get API Key (`nvapi-…`) | Yes for testing (free) |
| `GMAIL_USER` | The Gmail address that sends the report (can be ashu.king89@gmail.com) | Yes |
| `GMAIL_APP_PASSWORD` | Google Account → Security → turn on 2-Step Verification → search "App passwords" → create one | Yes |
| `RAPIDAPI_KEY` | rapidapi.com → search "JSearch" → Subscribe to Basic (free) | Optional, adds LinkedIn/Indeed |
| `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` / `OPENAI_API_KEY` | Only if you switch AI | Optional |

### 2. Create a private GitHub repository
1. github.com → **New repository** → name it `job-agent` → choose **Private** → Create.
2. Click **uploading an existing file**, drag in everything from this folder (including the `.github` folder) → **Commit changes**.
   - On a Mac, press `Cmd + Shift + .` in Finder to see the hidden `.github` folder.

### 3. Add your resumes
Put both resumes in the `resumes/` folder in the repository (upload via GitHub's web page). **The file name becomes the label**:
- `VFX Producer.pdf`
- `Digital Project Manager.pdf`

PDF, Word (.docx) and .txt all work. Scanned-image PDFs don't, so export them from Word/Google Docs.

### 4. Add your keys as Secrets
Repository → **Settings → Secrets and variables → Actions → New repository secret**. Add each key from step 1 with exactly the names in the table.

### 5. Test it
Repository → **Actions** tab → **Daily job hunt** → **Run workflow**. In 2–3 minutes you should get the email. If it fails, click the run to see the log; the error message says what's missing.

After that it runs automatically every day. Manual runs send right away; scheduled runs send once, at 5 PM Toronto time. GitHub's scheduler is sometimes 5–20 minutes late.

---

## Swapping AI providers or job sources

**Without touching code:** Settings → Secrets and variables → Actions → **Variables** tab → add `AI_PROVIDER` with one of:

| `AI_PROVIDER` | Secret needed | Notes |
|---|---|---|
| `nvidia` (default) | `NVIDIA_API_KEY` | Free credits, good for testing |
| `claude` | `ANTHROPIC_API_KEY` | Best resume advice, pay per use |
| `gemini` | `GEMINI_API_KEY` | Free tier with small daily limits |
| `openai` | `OPENAI_API_KEY` (+ variable `OPENAI_BASE_URL` for Groq/OpenRouter etc.) | Any OpenAI-compatible service |

Optionally add a variable `AI_MODEL` to choose a specific model.

**Job sources:** just add or remove the keys. A source without keys is skipped automatically.

## Changing what it searches for
Edit `settings.js` (click the file on GitHub → pencil icon):
- `searches`: job titles and priority (includes Matchmove Supervisor and Rotomation Supervisor)
- `autoDiscoverTitles` / `maxDiscoveredTitles`: extra titles found from your resumes
- `locations`: empty = all of Canada, or e.g. `["Toronto", "Vancouver"]`
- `remoteAbroad`: countries searched for fully-remote jobs (`["us"]`), or `enabled: false` for Canada only
- `aboutMe`: describes what you want, so the AI scores the way you would
- `minScoreToEmail`, `maxJobsToScore`, `sendHourLocal`

## Running on your own computer (optional)
Requires Node 20+.
```
npm install
npm run test:mock      # offline test with sample jobs, writes out/report.html
cp .env.example .env   # fill in your keys
npm run preview        # real search, saves out/report.html, no email
npm run local          # real search + sends the email
```

## Notes
- Keep the repository **private**, because it contains your resumes.
- Usage per day: one search per title per source, plus remote-US searches for high/medium titles. That's about 25 Adzuna calls and 25 JSearch calls, plus about 5–8 AI calls. Adzuna's free tier covers this. If JSearch's free plan runs out, lower `maxDiscoveredTitles` or remove `"jsearch"` from `sources`.
- Job Bank Canada has no public API (only an XML feed for registered job boards), so it isn't included. Adzuna already pulls from many Canadian boards.
