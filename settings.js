// ============================================================
//  JOB AGENT SETTINGS — the only file you normally need to edit
// ============================================================

export default {
  // ---------- AI provider (swap here) ----------
  // Options: "nvidia" | "claude" | "gemini" | "openai" (any OpenAI-compatible API)
  // You can also override this without editing the file by setting the
  // AI_PROVIDER secret/variable in GitHub.
  ai: {
    provider: "nvidia",
    models: {
      // NVIDIA retires models often, so list several: the first one that works is used,
      // retired ones are skipped automatically. Current list: build.nvidia.com/models (Free Endpoint)
      nvidia: [
        "z-ai/glm-5.3-flash",
        "deepseek-ai/deepseek-v4.1-flash",
        "moonshotai/kimi-k3.1-pro",
        "nvidia/nemotron-3-ultra-550b-a55b",
      ],
      claude: "claude-haiku-5-5",            // cheaper; use "claude-sonnet-5-5" for sharper advice
      gemini: "gemini-flash-latest",         // copy the exact model ID from Google AI Studio
      openai: "gpt-4o-mini",                 // or any model your OpenAI-compatible provider offers
    },
    openaiBaseUrl: "https://api.openai.com/v1", // change for Groq, OpenRouter, etc.
    jobsPerAiCall: 8,   // jobs scored per AI request (fewer requests = fewer credits used)
  },

  // ---------- Job sources ----------
  // Any source whose keys are missing is skipped automatically.
  sources: ["adzuna", "jsearch"],
  country: "ca",
  // Jobs anywhere in Canada are included (you live in Toronto).
  // Leave empty for all of Canada, or list cities e.g. ["Toronto", "Vancouver"]
  locations: [],
  includeRemote: true,

  // Jobs OUTSIDE Canada are included only if they are fully work-from-home.
  // Hybrid / on-site jobs abroad are always dropped.
  remoteAbroad: {
    enabled: true,
    countries: ["us"],               // add "gb" etc. if you want more
    priorities: ["high", "medium"],  // which of your titles to search abroad (saves API calls)
  },
  maxAgeHours: 24,

  // ---------- What you're hunting ----------
  searches: [
    { title: "VFX Producer",            priority: "high" },
    { title: "VFX Project Manager",     priority: "high" },
    { title: "Digital Project Manager", priority: "high" },
    { title: "Project Manager",         priority: "high" },
    { title: "Producer",                priority: "medium" },
    { title: "Matchmove Supervisor",    priority: "high" },
    { title: "Rotomation Supervisor",   priority: "high" },
    { title: "Project Coordinator",     priority: "low" },
  ],

  // ---------- Titles discovered from your resumes ----------
  // When true, the AI reads your resumes and adds other job titles you're
  // qualified for (even ones not listed above). It re-reads them whenever a
  // resume file changes, and lists the added titles in that day's email.
  autoDiscoverTitles: true,
  maxDiscoveredTitles: 6,

  // A job title must contain at least one of these (or one of the searched
  // titles above / discovered titles) to be considered
  titleMustInclude: [
    "project manager", "producer", "project coordinator", "program manager", "production manager",
    "matchmove", "match move", "rotomation", "roto supervisor",
  ],
  // Drop jobs whose title contains any of these
  titleExclude: ["insurance", "mortgage", "intern", "co-op", "student"],

  // Words that mark a job as creative-field (gets a boost)
  creativeKeywords: [
    "vfx", "visual effects", "animation", "post-production", "post production", "film",
    "television", "tv", "studio", "creative", "agency", "design", "media", "games",
    "gaming", "advertising", "content", "digital", "brand", "entertainment", "broadcast",
  ],

  // Told to the AI so it scores the way you would
  aboutMe: `
    Experienced creative-industry professional (former VFX supervisor) looking for
    project management roles. Open to any job with "Project Manager" in the title,
    but strongly prefers creative fields: VFX, animation, film/TV, post-production,
    digital/creative agencies, games, media. Also open to VFX supervision roles
    (Matchmove Supervisor, Rotomation Supervisor). Project Coordinator roles are low
    priority (only if clearly a good fit). Any other role the resumes clearly qualify
    for is welcome too. Lives in Toronto, Ontario, Canada. Wants jobs located in
    Canada (Toronto/GTA ideal; elsewhere in Canada is OK) or jobs outside Canada
    ONLY if they are fully remote / work-from-home and open to someone living in Canada.
  `,

  maxJobsToScore: 40, // safety cap per day (controls AI cost)
  minScoreToEmail: 5, // jobs scored below this (out of 10) are left out of the email

  // ---------- Email ----------
  email: {
    to: "ashu.king89@gmail.com",
    subjectPrefix: "Job Agent",
  },

  // ---------- Schedule ----------
  // GitHub runs the workflow twice each evening (UTC); the script only sends
  // when it's 5 PM in Toronto, so it stays correct through daylight saving.
  sendHourLocal: 17,
  timezone: "America/Toronto",
};
