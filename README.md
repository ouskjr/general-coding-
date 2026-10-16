# Prompt Optimizer

A personal, single-page web app that turns a plain-language scenario into a polished Claude prompt. You describe what you want help with (or tap a template to start), Claude suggests values for eight prompt levers (Role, Context, Audience, Format, Tone, Constraints, Examples, Success criteria), you edit them or tap **Refine** to have Claude sharpen any single lever, then you copy the assembled prompt or launch it directly into a new Claude chat. It runs in any browser and installs as an app on iPhone, Android, Mac and Windows. The frontend is a single `index.html` hosted free on GitHub Pages, and the Anthropic API key lives only inside a Cloudflare Worker that proxies the API call.

---

## Prerequisites

You'll need three free accounts and one small paid item (Anthropic credits):

1. **GitHub account** — https://github.com (free)
2. **Cloudflare account** — https://dash.cloudflare.com/sign-up (free Workers tier is enough)
3. **Anthropic API key** — https://console.anthropic.com → API Keys → Create Key. Load about **$5 of credit** under Billing. Each suggestion call costs a fraction of a cent (see "Costs" below).
4. **Node.js 18+** installed locally (needed once, only to deploy the Cloudflare Worker). Download from https://nodejs.org if you don't have it.

---

## Part 1 — Deploy the Cloudflare Worker

The Worker holds your Anthropic key and proxies requests from the web app. Do this **first**, because you'll paste the resulting URL into the frontend in Part 2.

Open Terminal on your Mac and run these commands one at a time:

```bash
# 1. Install the Cloudflare CLI globally (one time).
npm install -g wrangler

# 2. Move into the Worker folder of this repo.
cd worker

# 3. Log in to Cloudflare. This opens a browser tab; click "Allow".
wrangler login

# 4. Set your Anthropic API key as a secret.
#    When prompted, paste your key (starts with sk-ant-...) and press Enter.
wrangler secret put ANTHROPIC_API_KEY

# 5. Deploy the Worker.
wrangler deploy
```

After the last command, Wrangler prints a URL that looks like:

```
https://prompt-optimizer.<your-subdomain>.workers.dev
```

**Copy that URL.** You'll paste it into the frontend next.

---

## Part 2 — Publish the frontend on GitHub Pages

1. **Tell the frontend where the Worker lives.** Open `index.html` in any text editor, find this line near the top of the `<script>` block:

   ```js
   const DEFAULT_WORKER_URL = "";
   ```

   Paste your Worker URL inside the quotes:

   ```js
   const DEFAULT_WORKER_URL = "https://prompt-optimizer.your-subdomain.workers.dev";
   ```

   Save the file.

   *(Alternative: leave it empty, push to GitHub, then on the live site click "Settings" in the top-right and paste the URL — it gets stored in your browser's localStorage. The hardcoded approach is recommended so it works on a fresh device.)*

2. **Push to GitHub.** From the project root:

   ```bash
   git add -A
   git commit -m "Configure Worker URL"
   git push
   ```

3. **Enable GitHub Pages.** In your repo on github.com:
   - Go to **Settings → Pages**.
   - Under **Source**, choose **Deploy from a branch**.
   - Pick the branch you pushed to (e.g. `main`) and folder `/ (root)`. Click **Save**.
   - Wait ~30 seconds. The page will show your live URL, something like:
     ```
     https://<your-github-username>.github.io/<repo-name>/
     ```

4. **Open the live URL** in Safari on your Mac and confirm "Generate suggestions" works.

---

## Part 3 — Install it as an app (phone and desktop)

The same URL works everywhere. Installing it gives you its own icon and window, with no browser toolbar. The app shell loads offline; only Generate and Refine need a network connection.

**iPhone / iPad (Safari)**
1. Open the live URL in **Safari**.
2. Tap the **Share** button (square with an arrow pointing up).
3. Tap **Add to Home Screen**, then **Add**.

**Android (Chrome)**
1. Open the live URL in Chrome.
2. Tap the **⋮** menu → **Add to Home screen** (or **Install app**).

**Mac**
- *Safari (macOS Sonoma or later):* **File → Add to Dock**.
- *Chrome or Edge:* click the install icon at the right end of the address bar (a monitor with a down arrow), or **⋮ menu → Cast, save and share → Install page as app**. It then shows up in Launchpad and can be kept in the Dock.

**Windows (Chrome or Edge)**
- Click the install icon in the address bar, or **⋯ menu → Apps → Install this site as an app**. It's added to the Start menu and can be pinned to the taskbar.

On phones, a bar pinned to the bottom of the screen keeps **Copy** and **Open in Claude** in thumb reach.

---

## Costs

Each "Generate suggestions" click is one short Anthropic API call (a few hundred tokens in, a few hundred out). At current rates for Claude Sonnet 4, this is a fraction of a US cent per click. **Always check current Anthropic pricing** at https://www.anthropic.com/pricing since rates change. A $5 top-up will last most personal users a long time.

You can set a hard spend cap in the Anthropic console under **Billing → Usage limits**.

---

## Troubleshooting

**"No Worker URL configured" or the Generate button errors immediately**
The frontend can't find your Worker URL. Either edit `DEFAULT_WORKER_URL` in `index.html` and re-push, or click **Settings** in the top-right of the live app and paste the URL there.

**CORS error in the browser console**
The Worker already sends permissive CORS headers (`access-control-allow-origin: *`). If you still see a CORS error, you're probably hitting the wrong URL — confirm the URL in the app matches the URL Wrangler printed at deploy time, including `https://` and no trailing slash.

**"Server misconfigured: ANTHROPIC_API_KEY secret is not set"**
You deployed the Worker but skipped the secret step. Run `wrangler secret put ANTHROPIC_API_KEY` inside the `worker/` folder, paste your key, then redeploy with `wrangler deploy`.

**"Anthropic API error (HTTP 401)"**
The key is wrong or revoked. Generate a new one in the Anthropic console and re-run `wrangler secret put ANTHROPIC_API_KEY`.

**"Anthropic API error (HTTP 429)"**
You're rate-limited or out of credit. Check the Anthropic console under **Billing**.

**"Model did not return valid JSON"**
Rare — usually a one-off. Click Generate again. If it persists, the model name in `worker/worker.js` may have been deprecated; check Anthropic's docs for the current Sonnet model ID and update the `MODEL` constant.

**Refine says "Unknown lever" or new levers stay empty after Generate**
The Worker is still running the old version. Run `cd worker && wrangler deploy`.

**App shows an old version**
The app loads the newest version whenever you're online. If it still looks old, close and reopen it, or hard-reload the page (Cmd+Shift+R on desktop).

**No install option on desktop**
Install only works on the live `https://` GitHub Pages URL, not when opening `index.html` as a local file.

**Worker deploy fails with "not authenticated"**
Run `wrangler login` again.

---

## Updating

After editing `index.html`: `git add -A && git commit -m "Update UI" && git push`. GitHub Pages picks it up in under a minute.

After editing the Worker: `cd worker && wrangler deploy`.

To rotate the API key: `cd worker && wrangler secret put ANTHROPIC_API_KEY` then `wrangler deploy`.
