# Gyanvi AI Integration

## Architecture & Self-Hosted Design
The platform maintains Gitakshmi's local/self-hosted AI architecture (`backend/src/services/gyanviAiService.js` + `backend/src/controllers/copilotController.js`). No unauthorized external generative AI API keys or cloud LLM providers are introduced.

- **Optional Internal Service Hook:** If `GYANVI_AI_CORE_URL` is configured, `callGyanviCoreOptional` sends sanitized topic requests with a `3.5s` AbortController timeout and optional `GYANVI_AI_SERVICE_TOKEN` Bearer header.
- **Graceful Local Fallback:** When Gyanvi AI Core is unreachable or unconfigured, deterministic marketing engines provide editable subject/preheader generation, template quality/spam heuristics (`lintEmailTemplate`), reply intent classification (`OPT_OUT_REQUEST`, `AUTO_REPLY`, `POSITIVE_BUYING_INTENT`, `OBJECTION_OR_DEFERRAL`), and workspace send-time window recommendations.
- **Data Minimization & Governance:** `stripPiiForAi` strips email addresses and phone numbers before AI processing. All generated content remains editable and requires user approval before external campaign execution. AI outputs cannot bypass suppression, consent, or quota controls.
