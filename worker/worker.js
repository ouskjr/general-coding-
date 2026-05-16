/**
 * Prompt Optimizer — Cloudflare Worker proxy.
 *
 * Accepts: POST { scenario: string }
 * Returns: { role, context, format, constraints }
 *
 * The Anthropic API key is read from env.ANTHROPIC_API_KEY (a Worker secret).
 * Never hardcode the key. Set it with:
 *   wrangler secret put ANTHROPIC_API_KEY
 */

const MODEL = "claude-sonnet-4-20250514";
const MAX_TOKENS = 1000;

const SYSTEM_PROMPT = `You are a prompt-engineering assistant. The user will describe a scenario in plain language. Your job is to suggest four prompt "levers" the user can edit:

- role: who the AI should act as
- context: the relevant background and facts the AI needs
- format: the structure of the output
- constraints: limits, tone, and what to avoid

Rules:
- Return ONLY raw JSON. No prose, no markdown, no code fences.
- The JSON object must have exactly these four string keys: "role", "context", "format", "constraints".
- Each value must be specific and actionable for the scenario — not generic advice.
- Where the user would need to fill in real personal details, use [bracketed placeholders] (e.g. [your landlord's name]).
- Keep each lever concise: 1–4 sentences.
- Do not include any other keys, comments, or explanation.`;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extra,
    },
  });
}

function stripFences(s) {
  if (typeof s !== "string") return s;
  let t = s.trim();
  // Remove leading ```json or ``` and trailing ```
  t = t.replace(/^```(?:json)?\s*/i, "");
  t = t.replace(/\s*```$/i, "");
  return t.trim();
}

function extractJsonObject(s) {
  // Find the first {...} block in case the model added stray text.
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return s;
  return s.slice(start, end + 1);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed. Use POST." }, 405);
    }

    if (!env.ANTHROPIC_API_KEY) {
      return json({ error: "Server misconfigured: ANTHROPIC_API_KEY secret is not set." }, 500);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "Request body must be valid JSON." }, 400);
    }

    const scenario = typeof payload?.scenario === "string" ? payload.scenario.trim() : "";
    if (!scenario) {
      return json({ error: "Missing 'scenario' string in request body." }, 400);
    }
    if (scenario.length > 4000) {
      return json({ error: "Scenario too long (max 4000 chars)." }, 400);
    }

    let apiRes;
    try {
      apiRes = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: MAX_TOKENS,
          system: SYSTEM_PROMPT,
          messages: [
            { role: "user", content: `Scenario:\n${scenario}` },
          ],
        }),
      });
    } catch (err) {
      return json({ error: "Failed to reach Anthropic API: " + (err?.message || String(err)) }, 502);
    }

    if (!apiRes.ok) {
      let detail = "";
      try {
        const errBody = await apiRes.text();
        detail = errBody.slice(0, 500);
      } catch {}
      return json({ error: `Anthropic API error (HTTP ${apiRes.status}). ${detail}` }, 502);
    }

    let data;
    try {
      data = await apiRes.json();
    } catch {
      return json({ error: "Anthropic API returned non-JSON." }, 502);
    }

    // Extract first text block from content array.
    const text = Array.isArray(data?.content)
      ? data.content.find((b) => b?.type === "text")?.text || ""
      : "";

    if (!text) {
      return json({ error: "Anthropic API returned no text content." }, 502);
    }

    const cleaned = extractJsonObject(stripFences(text));

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return json({
        error: "Model did not return valid JSON.",
        raw: text.slice(0, 500),
      }, 502);
    }

    const out = {
      role: typeof parsed.role === "string" ? parsed.role : "",
      context: typeof parsed.context === "string" ? parsed.context : "",
      format: typeof parsed.format === "string" ? parsed.format : "",
      constraints: typeof parsed.constraints === "string" ? parsed.constraints : "",
    };

    return json(out, 200);
  },
};
