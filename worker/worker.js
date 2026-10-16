/**
 * Prompt Optimizer — Cloudflare Worker proxy.
 *
 * Generate:  POST { scenario }                                  -> { role, context, audience, format, tone, constraints, examples, success }
 * Refine:    POST { refine: { lever, scenario, current, levers } } -> { [lever]: "refined text" }
 *
 * The Anthropic API key is read from env.ANTHROPIC_API_KEY (a Worker secret).
 * Set it with:  wrangler secret put ANTHROPIC_API_KEY
 */

const MODEL = "claude-sonnet-4-20250514";
const MAX_TOKENS = 1000;
const MAX_INPUT = 4000;

const LEVERS = {
  role: "who the AI should act as",
  context: "the background and facts the AI needs",
  audience: "who the output is for",
  format: "the structure of the output",
  tone: "how the output should sound",
  constraints: "limits and what to avoid",
  examples: "a short example of the desired style or output",
  success: "the success criteria: what a great result looks like",
};
const LEVER_KEYS = Object.keys(LEVERS);

const LEVER_LIST = LEVER_KEYS.map((k) => `- ${k}: ${LEVERS[k]}`).join("\n");

const GENERATE_SYSTEM = `You are a prompt-engineering assistant. The user describes a scenario in plain language. Suggest values for these prompt levers:

${LEVER_LIST}

Rules:
- Return ONLY raw JSON. No prose, no markdown, no code fences.
- The JSON object must have exactly these string keys: ${LEVER_KEYS.map((k) => `"${k}"`).join(", ")}.
- Each value must be specific and actionable for this scenario, not generic advice.
- Use [bracketed placeholders] wherever the user must fill in real details.
- Keep each lever concise: 1-4 sentences.`;

const REFINE_SYSTEM = `You are a prompt-engineering assistant. You will receive a scenario, the current values of all prompt levers, and the name of ONE lever to improve.

Lever meanings:
${LEVER_LIST}

Rewrite only the named lever so it is sharper, more specific, and more actionable for the scenario, consistent with the other levers and without repeating them. If the lever is empty, write it from scratch. Keep [bracketed placeholders] where the user must fill in real details. Keep it to 1-4 sentences.

Return ONLY raw JSON with exactly one key: the lever name. No prose, no code fences.`;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

function parseModelJson(text) {
  let t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start !== -1 && end > start) t = t.slice(start, end + 1);
  return JSON.parse(t);
}

async function callClaude(env, system, userContent) {
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system,
        messages: [{ role: "user", content: userContent }],
      }),
    });
  } catch (err) {
    throw { status: 502, message: "Failed to reach Anthropic API: " + (err?.message || String(err)) };
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 500);
    throw { status: 502, message: `Anthropic API error (HTTP ${res.status}). ${detail}` };
  }

  const data = await res.json().catch(() => null);
  const text = data?.content?.find?.((b) => b?.type === "text")?.text || "";
  if (!text) throw { status: 502, message: "Anthropic API returned no text content." };

  try {
    return parseModelJson(text);
  } catch {
    throw { status: 502, message: "Model did not return valid JSON." };
  }
}

const str = (v) => (typeof v === "string" ? v : "");

async function handleGenerate(env, payload) {
  const scenario = str(payload.scenario).trim();
  if (!scenario) return json({ error: "Missing 'scenario' string in request body." }, 400);
  if (scenario.length > MAX_INPUT) return json({ error: `Scenario too long (max ${MAX_INPUT} chars).` }, 400);

  const parsed = await callClaude(env, GENERATE_SYSTEM, `Scenario:\n${scenario}`);
  const out = {};
  for (const k of LEVER_KEYS) out[k] = str(parsed[k]);
  return json(out);
}

async function handleRefine(env, refine) {
  const lever = str(refine.lever);
  if (!LEVER_KEYS.includes(lever)) return json({ error: `Unknown lever '${lever}'.` }, 400);

  const scenario = str(refine.scenario).trim();
  const levers = refine.levers && typeof refine.levers === "object" ? refine.levers : {};
  const current = str(refine.current).trim() || str(levers[lever]).trim();
  if (!scenario && !current) return json({ error: "Provide a scenario or current lever text to refine." }, 400);

  const leverDump = LEVER_KEYS.map((k) => `${k}: ${str(levers[k]).trim() || "(empty)"}`).join("\n");
  const userContent = `Scenario:\n${scenario || "(none given)"}\n\nCurrent levers:\n${leverDump}\n\nLever to refine: ${lever}\nCurrent value: ${current || "(empty)"}`;
  if (userContent.length > MAX_INPUT * 3) return json({ error: "Input too long to refine." }, 400);

  const parsed = await callClaude(env, REFINE_SYSTEM, userContent);
  const value = str(parsed[lever]);
  if (!value) return json({ error: "Model returned no refined text." }, 502);
  return json({ [lever]: value });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (request.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405);
    if (!env.ANTHROPIC_API_KEY) {
      return json({ error: "Server misconfigured: ANTHROPIC_API_KEY secret is not set." }, 500);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "Request body must be valid JSON." }, 400);
    }
    if (!payload || typeof payload !== "object") return json({ error: "Request body must be a JSON object." }, 400);

    try {
      return payload.refine ? await handleRefine(env, payload.refine) : await handleGenerate(env, payload);
    } catch (err) {
      return json({ error: err?.message || "Unexpected error." }, err?.status || 500);
    }
  },
};
