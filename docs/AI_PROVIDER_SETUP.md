# SABI AI Provider Setup Guide (Vercel Environment Variables)

SABI supports simultaneous multi-provider AI failover and model switching across **Gemini**, **DeepSeek**, **OpenAI**, and **Anthropic**. All keys are **server-only** — **never** prefix them with `VITE_`.

---

## Current Status vs. Future Providers

- **DeepSeek only (`DEEPSEEK_API_KEY`):** Text chat, true SSE streaming, math/KaTeX explanations, tables, charts, graphs, parametric diagrams, URL reading, and text-based documents (`.txt`, `.md`, `.csv`, `.json`, `.docx`, and text PDFs) all work.
- **Adding `GEMINI_API_KEY` (later):** Unlocks Gemini chat, **native image/photo & scanned-PDF Vision**, live search grounding, and **AI-generated study illustrations** (`gemini-3.1-flash-lite-image`).
- **Adding `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` (optional):** Unlocks those models in the SABI AI model switcher, adds extra failover redundancy, and provides **Vision OCR** support for photos and scanned PDFs.

---

## 1. Required API Key Names & Where to Get Them

| Provider | Vercel Env Var Name | Value Format / Where to Get Key | Default Model (Built-In) |
| --- | --- | --- | --- |
| **DeepSeek** *(configured)* | `DEEPSEEK_API_KEY` | `sk-...` from DeepSeek Platform (`platform.deepseek.com/api_keys`) | `deepseek-chat` |
| **Google Gemini** *(add later)* | `GEMINI_API_KEY` | `AIza...` from Google AI Studio (`aistudio.google.com/apikey`) | `gemini-4-hydrogen` |
| **OpenAI** *(optional)* | `OPENAI_API_KEY` | `sk-...` from OpenAI Platform (`platform.openai.com/api-keys`) | `gpt-4o-mini` |
| **Anthropic Claude** *(optional)* | `ANTHROPIC_API_KEY` | `sk-ant-...` from Anthropic Console (`console.anthropic.com`) | `claude-3-5-haiku-latest` |

---

## 2. Optional Override & Control Keys

Only add these if you want to override defaults:

| Env Var Name | Example Value | Purpose |
| --- | --- | --- |
| `SABI_AI_PROVIDER_ORDER` | `gemini,deepseek,openai,anthropic` | Controls automatic failover priority order (left to right). Put `deepseek,gemini,openai,anthropic` if you want DeepSeek as default even after adding Gemini. |
| `SABI_GEMINI_MODEL` | `gemini-4-hydrogen` | Overrides default Gemini chat model. *(Note: legacy `gemini-1.5*`, `gemini-2.0*`, and `gemini-pro*` values are ignored automatically.)* |
| `SABI_DEEPSEEK_MODEL` | `deepseek-chat` | Overrides default DeepSeek model. |
| `SABI_DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | Optional custom OpenAI-compatible DeepSeek endpoint (no trailing slash). |
| `SABI_OPENAI_MODEL` | `gpt-4o-mini` | Overrides default OpenAI model (e.g., `gpt-4o`). |
| `SABI_OPENAI_BASE_URL` | `https://api.openai.com/v1` | Optional custom OpenAI-compatible endpoint (no trailing slash). |
| `SABI_ANTHROPIC_MODEL` | `claude-3-5-haiku-latest` | Overrides default Anthropic model. |
| `SABI_GEMINI_INPUT_PRICE_PER_MILLION` | *(number)* | Optional cost-ledger input price per 1M tokens for Gemini. |
| `SABI_GEMINI_OUTPUT_PRICE_PER_MILLION` | *(number)* | Optional cost-ledger output price per 1M tokens for Gemini. |
| `SABI_DEEPSEEK_INPUT_PRICE_PER_MILLION` | *(number)* | Optional cost-ledger input price per 1M tokens for DeepSeek. |
| `SABI_DEEPSEEK_OUTPUT_PRICE_PER_MILLION` | *(number)* | Optional cost-ledger output price per 1M tokens for DeepSeek. |
| `SABI_AI_ENABLED` | `true` | Master switch for AI features (defaults enabled when keys exist). |
| `SABI_AI_CREDITS_ENABLED` | `false` / `true` | Enables/disables credit gating (keep off while subscriptions/Stage 5 are on hold). |

---

## 3. Step-by-Step: Adding a New Key in Vercel

1. Open your **Vercel Dashboard** → select your **SABI** project.
2. Go to **Settings → Environment Variables**.
3. Click **Add New** and enter:
   - **Key:** e.g. `GEMINI_API_KEY` (exact uppercase spelling from the table above)
   - **Value:** paste the real API key (no surrounding quotes or extra spaces)
   - **Environment:** check **Production** (and optionally **Preview** if you test preview URLs)
4. Click **Save**.
5. **Important — Redeploy:** Environment variable changes do **not** apply to already-running deployments.
   - Go to **Deployments** → open the menu (`...`) on your latest Production deployment → click **Redeploy**.
   - Wait for the deployment status to turn **Ready**.

---

## 4. Verify the New Provider Is Live

1. Open `https://<your-vercel-domain>/api/health` in your browser and confirm:
   - `"ai_configured": true`
   - `"active_ai_providers_count"` increased by 1 (e.g., `1` → `2` when adding Gemini alongside DeepSeek)
2. Open **SABI AI** inside the app and tap the **model switcher pill** above the composer:
   - The newly configured model should now appear as **available** immediately (no frontend rebuild needed for Web; Android fetches the live list from `GET /api/ai/models`).
3. If you added `GEMINI_API_KEY`:
   - Test **image upload** (take/upload a photo of a math problem) to confirm Vision extraction works.
   - Test **AI illustration** (ask SABI AI for a labeled illustration) to confirm `gemini-3.1-flash-lite-image` responds.

---

## 5. Quick Troubleshooting

- **`active_ai_providers_count` didn't increase:** Confirm the key name spelling matches exactly, is enabled for **Production**, and you **redeployed** after saving.
- **Image/illustration says `GEMINI_API_KEY is not configured`:** Expected until `GEMINI_API_KEY` is added in Vercel and redeployed.
- **Billing/quota error on Gemini illustration:** Ensure billing/image-generation quota is enabled on the Google Cloud/AI Studio project tied to `GEMINI_API_KEY`.
- **Never commit real keys:** Never place API keys in `.env.example`, GitHub source files, or any `VITE_*` variable.
