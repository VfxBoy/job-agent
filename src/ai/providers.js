// One function, many AI providers. Swap with settings.ai.provider or the AI_PROVIDER env var.
import settings from "../../settings.js";
import { fetchJson } from "../util.js";

export function activeProvider() {
  return (process.env.AI_PROVIDER || settings.ai.provider).toLowerCase();
}

// Model list for the active provider (AI_MODEL overrides; a comma list is allowed)
function modelList() {
  const p = activeProvider();
  const raw = process.env.AI_MODEL || settings.ai.models[p] || "";
  return (Array.isArray(raw) ? raw : String(raw).split(",")).map((m) => m.trim()).filter(Boolean);
}
let workingModel = null; // remembered once a model answers
const deadModels = new Set();

export function activeModel() {
  return workingModel || modelList().find((m) => !deadModels.has(m)) || "";
}

// Errors meaning "this model doesn't exist / was retired" -> try the next model
const MODEL_GONE = /HTTP (404|410)|end of life|no longer available|not found|does not exist|unknown model|invalid model/i;
// Errors meaning "this model's server is busy / not answering" -> try the next model
const MODEL_FLAKY = /Network error|timed out|HTTP 5\d\d|HTTP 429|Empty reply/i;

const KEY_FOR = {
  nvidia: "NVIDIA_API_KEY",
  claude: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
};

export function checkAiConfigured() {
  const p = activeProvider();
  if (p === "mock") return;
  if (!KEY_FOR[p]) throw new Error(`Unknown AI provider "${p}". Use nvidia, claude, gemini or openai.`);
  if (!process.env[KEY_FOR[p]]) throw new Error(`AI provider is "${p}" but secret ${KEY_FOR[p]} is not set.`);
}

/** Send a system + user prompt, get text back. */
export async function chat(args) {
  if (activeProvider() === "mock") return callModel(args, "");
  const candidates = workingModel ? [workingModel] : modelList().filter((m) => !deadModels.has(m));
  if (!candidates.length) throw new Error("No working AI model left in settings.js — update the model list.");
  let lastErr;
  for (const model of candidates) {
    try {
      const out = await callModel(args, model);
      if (workingModel !== model) console.log(`  AI model in use: ${model}`);
      workingModel = model;
      return stripThinking(out);
    } catch (err) {
      lastErr = err;
      if (MODEL_GONE.test(err.message)) {
        console.warn(`  ! Model ${model} retired/unavailable, trying next: ${err.message.slice(0, 120)}`);
        deadModels.add(model);
      } else if (MODEL_FLAKY.test(err.message) && !workingModel) {
        console.warn(`  ! Model ${model} not responding, trying next: ${err.message.slice(0, 120)}`);
        deadModels.add(model); // skip it for the rest of this run only
      } else {
        throw err;
      }
    }
  }
  throw lastErr;
}

// Reasoning models may prepend <think>...</think>; drop it
function stripThinking(text) {
  return String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

async function callModel({ system, user, maxTokens = 4000 }, model) {
  const p = activeProvider();

  switch (p) {
    case "nvidia":
      return openAiCompatible("https://integrate.api.nvidia.com/v1", process.env.NVIDIA_API_KEY, model, system, user, maxTokens);
    case "openai":
      return openAiCompatible(process.env.OPENAI_BASE_URL || settings.ai.openaiBaseUrl, process.env.OPENAI_API_KEY, model, system, user, maxTokens);
    case "claude":
      return claude(model, system, user, maxTokens);
    case "gemini":
      return gemini(model, system, user, maxTokens);
    case "mock":
      return mock(user);
    default:
      throw new Error(`Unknown AI provider "${p}"`);
  }
}

const AI_FETCH = { retries: 1, timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 150000 }; // AI replies can be slow on free servers

async function openAiCompatible(baseUrl, apiKey, model, system, user, maxTokens) {
  const data = await fetchJson(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  }, AI_FETCH);
  const msg = data.choices?.[0]?.message || {};
  if (!msg.content && !msg.reasoning_content) throw new Error(`Empty reply from model: ${JSON.stringify(data).slice(0, 150)}`);
  return msg.content || "";
}

async function claude(model, system, user, maxTokens) {
  const data = await fetchJson("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    }),
  }, AI_FETCH);
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
}

async function gemini(model, system, user, maxTokens) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const data = await fetchJson(url, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens, responseMimeType: "application/json" },
    }),
  }, AI_FETCH);
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
}

// Fake replies for offline testing (AI_PROVIDER=mock)
function mock(user) {
  if (user.includes("SUGGEST TITLES")) {
    return JSON.stringify([
      { title: "Post-Production Supervisor", reason: "Ran VFX delivery schedules across 20+ shows." },
      { title: "VFX Coordinator", reason: "Coordinated artists across departments." },
      { title: "Production Manager", reason: "Owned bids, budgets and vendor schedules." },
    ]);
  }
  if (user.includes("RESUME TO REVIEW")) {
    return JSON.stringify({
      score: 7,
      summary: "Solid creative-production background; needs more measurable PM outcomes.",
      strengths: ["Strong VFX pipeline experience", "Team leadership"],
      fixes: ["Add numbers: budgets, team size, deliveries", "Add PM tools (Jira, Shotgrid/Flow, MS Project)", "Lead summary with 'Project Manager' title"],
    });
  }
  const ids = [...user.matchAll(/^JOB_ID: (\S+)/gm)].map((m) => m[1]);
  return JSON.stringify(
    ids.map((id, i) => ({
      id,
      score: 9 - (i % 6),
      resume: i % 2 ? "Digital Project Manager" : "VFX Producer",
      verdict: i % 6 < 3 ? "Apply" : "Maybe",
      creative: i % 2 === 0,
      why: "Mock reasoning: title and industry line up with your experience.",
      edits: ["Mention Shotgrid/Flow and Jira", "Move budget-management bullet to the top"],
    }))
  );
}
