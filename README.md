# J.A.R.V.I.S. — Holographic personal assistant

A complete interface redesign with a restrained Iron-Man/JARVIS atmosphere: dark graphite, cyan holographic details, warm amber accents, animated reactor, ambient gradients, conversation sidebar, local chat history, memory controls, voice, diagnostics and settings.

## Files
- `index.html` — full responsive UI and client logic.
- `_worker.js` — API routes for chat, D1 memory, Henri Neural TTS and health diagnostics.

## Cloudflare setup
1. Replace the project's existing files with these files.
2. In Worker settings, keep the `GROQ_API_KEY` secret and the D1 binding named `DB`.
3. `EDGE_TTS_CHROMIUM` is optional.
4. Deploy. The old `JARVIS_PASSWORD` variable is no longer used.

## Important security note
This version intentionally has no in-app password. If the deployment is publicly reachable, anyone can use the chat, voice service and shared D1 memory and potentially consume the API quota. To restrict it without adding a login screen to the UI, enable Cloudflare Access in front of the website or add Cloudflare rate limiting/WAF rules. Memories currently share the `owner` record as in the original implementation, so it is designed for one protected personal deployment, not an open multi-user service.

## Voice
The client first calls `/api/tts` for the Worker-provided Microsoft `fr-FR-HenriNeural` voice. If the endpoint fails, it falls back to the browser's French voice. Dictation uses the browser SpeechRecognition API when supported.

## API
- `POST /api/chat` — chat completion, memory context and auto-save of explicit "remember" requests.
- `GET /api/memory`, `POST /api/memory`, `DELETE /api/memory` — D1 memory CRUD.
- `POST /api/tts` — Henri Neural audio; `GET /api/tts` — voice diagnostics.
- `GET /api/health` — health check.
