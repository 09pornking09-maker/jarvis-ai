const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function base64UrlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
}

function bytesToBase64Url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmacKey(password, usage) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "HMAC", hash: "SHA-256" }, false, usage);
}

async function createSession(password) {
  const expires = String(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(password, ["sign"]), new TextEncoder().encode(expires));
  return `${expires}.${bytesToBase64Url(signature)}`;
}

async function verifySession(request, password) {
  if (!password) return false;
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)jarvis_session=([^;]+)/);
  if (!match) return false;
  const parts = match[1].split(".");
  if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || Number(parts[0]) < Date.now()) return false;
  try {
    return await crypto.subtle.verify("HMAC", await hmacKey(password, ["verify"]), base64UrlToBytes(parts[1]), new TextEncoder().encode(parts[0]));
  } catch { return false; }
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

async function handleLogin(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  const body = await readJson(request);
  if (!body || typeof body.password !== "string") return json({ error: "Requête invalide." }, 400);
  if (!env.JARVIS_PASSWORD) return json({ error: "Mot de passe serveur non configuré." }, 500);
  if (body.password !== env.JARVIS_PASSWORD) return json({ error: "Mot de passe incorrect." }, 401);
  const token = await createSession(env.JARVIS_PASSWORD);
  return json({ success: true }, 200, { "Set-Cookie": `jarvis_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800` });
}

async function handleChat(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!await verifySession(request, env.JARVIS_PASSWORD)) return json({ error: "Connexion requise." }, 401);
  if (!env.GROQ_API_KEY || !env.DB) return json({ error: "Configuration serveur incomplète : vérifie GROQ_API_KEY et le binding DB." }, 500);
  const body = await readJson(request);
  if (!body || !Array.isArray(body.messages) || body.messages.length > 200) return json({ error: "Messages invalides." }, 400);
  const conversation = body.messages.filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string").slice(-30);
  if (!conversation.length) return json({ error: "Conversation vide." }, 400);

  try {
    const saved = await env.DB.prepare("SELECT content FROM memories WHERE user_id = ? AND content NOT LIKE 'Utilisateur : %' AND content NOT LIKE 'JARVIS : %' ORDER BY id DESC LIMIT 30").bind("owner").all();
    const memoryContext = (saved.results || []).reverse().map(item => item.content).join("\n");
    const systemPrompt = `Tu es JARVIS, un assistant personnel intelligent. Tu parles toujours français sauf demande contraire. Tu es naturel, sympathique, efficace et doté d'humour. Écris comme dans une conversation normale, avec des paragraphes courts. Évite les tableaux et le Markdown inutile. Ne prétends jamais avoir effectué une action que tu n'as pas réalisée. Quand l'utilisateur te demande explicitement de retenir une information, confirme-le simplement.\n\nSouvenirs enregistrés :\n${memoryContext || "Aucun souvenir enregistré pour le moment."}\n\nUtilise ces souvenirs uniquement lorsqu'ils sont utiles. Ne prétends jamais te souvenir d'une information absente.`;
    const upstream = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai/gpt-oss-120b", messages: [{ role: "system", content: systemPrompt }, ...conversation], temperature: 0.7, max_tokens: 1024 })
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: data.error?.message || "Erreur Groq." }, upstream.status);
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== "string") return json({ error: "Réponse invalide de Groq." }, 502);

    const lastUser = conversation.filter(m => m.role === "user").at(-1)?.content?.trim() || "";
    const remembered = lastUser.match(/^(?:jarvis[,: ]*)?(?:souviens-toi que|retiens que|mémorise que|n'oublie pas que)\s+(.+)$/i);
    if (remembered && remembered[1].trim().length <= 1500) {
      await env.DB.prepare("INSERT INTO memories (user_id, content) VALUES (?, ?)").bind("owner", remembered[1].trim()).run();
    }
    return json({ reply });
  } catch (error) {
    return json({ error: "Impossible de contacter le cerveau de JARVIS." }, 500);
  }
}

async function handleMemory(request, env) {
  if (!await verifySession(request, env.JARVIS_PASSWORD)) return json({ error: "Connexion requise." }, 401);
  if (!env.DB) return json({ error: "Base de données indisponible." }, 500);
  try {
    if (request.method === "GET") {
      const result = await env.DB.prepare("SELECT id, content, created_at FROM memories WHERE user_id = ? ORDER BY id DESC LIMIT 50").bind("owner").all();
      return json({ memories: result.results || [] });
    }
    if (request.method === "POST") {
      const body = await readJson(request);
      if (!body || typeof body.content !== "string" || !body.content.trim() || body.content.length > 2000) return json({ error: "Souvenir invalide." }, 400);
      await env.DB.prepare("INSERT INTO memories (user_id, content) VALUES (?, ?)").bind("owner", body.content.trim()).run();
      return json({ success: true });
    }
    if (request.method === "DELETE") {
      const body = await readJson(request);
      if (!body || !Number.isInteger(body.id)) return json({ error: "Identifiant invalide." }, 400);
      await env.DB.prepare("DELETE FROM memories WHERE id = ? AND user_id = ?").bind(body.id, "owner").run();
      return json({ success: true });
    }
    return json({ error: "Méthode non autorisée." }, 405, { Allow: "GET, POST, DELETE" });
  } catch { return json({ error: "Erreur de mémoire." }, 500); }
}

// ───────────────────────── Voix : Henri (fr-FR-HenriNeural) ─────────────────────────
// Service « Lecture à voix haute » de Microsoft Edge, appelé directement depuis ce Worker
// (aucun intermédiaire communautaire, aucune clé API, aucune carte bancaire).
// ATTENTION : ce service n'est pas une API officielle documentée. Microsoft peut changer le
// protocole (cela est déjà arrivé). Si la voix tombe, le texte et le repli « voix du
// navigateur » continuent de fonctionner. Voir README.md > « Si Henri ne répond plus ».
const EDGE_TTS = {
  url: "https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1",
  token: "6A5AA1D4EAFF4E9FB37E23D68491D6F4",
  chromium: "155.0.4283.45",           // version Edge annoncée au service (modifiable via la variable EDGE_TTS_CHROMIUM)
  origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
  voiceLong: "Microsoft Server Speech Text to Speech Voice (fr-FR, HenriNeural)",
  lang: "fr-FR",
  format: "audio-24khz-48kbitrate-mono-mp3",
  timeoutMs: 15000
};
const TTS_MAX_CHARS = 1200;
const TTS_MAX_AUDIO_BYTES = 8 * 1024 * 1024;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function edgeTimestamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, "0");
  return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${p(d.getUTCDate())} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function randomHex(bytes) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, "0")).join("");
}

// Jeton Sec-MS-GEC v2 (CS64 + SHA-256), requis par Microsoft depuis octobre 2026.
// Port JavaScript de l'algorithme vérifié dans rany2/edge-tts#492 et readest/readest.
const GEC_PREFIX_WORDS = [
  0x79706f43, 0x68676972, 0x43282074, 0x694d2029, 0x736f7263, 0x2074666f, 0x70726f43, 0x7461726f,
  0x2e6e6f69, 0x6c6c4120, 0x67697220, 0x20737468, 0x65736572, 0x64657672, 0x0000002e
];
const GEC_PREFIX_LENGTH = 57;
const rol16 = x => ((x << 16) | (x >>> 16)) >>> 0;
const toHex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
function gecWords(bytes) {
  const padded = new Uint8Array(Math.ceil(bytes.length / 8) * 8);
  padded.set(bytes);
  const view = new DataView(padded.buffer);
  return Array.from({ length: padded.length / 4 }, (_, i) => view.getUint32(i * 4, true));
}
function cs64WordSwap(words, a, b) {
  let acc = 0, last = 0;
  for (let i = 0; i < words.length; i += 2) {
    const x = words[i], y = words[i + 1];
    let t = rol16((Math.imul(rol16(x), 0xef0569fb) + Math.imul(x, a)) >>> 0);
    let q = Math.imul(t, 0x76f50f34) >>> 0;
    acc = (acc + Math.imul(rol16(q), 0xc3efea97) + q) >>> 0;
    t = rol16((Math.imul(rol16(y), 0xc31713db) + Math.imul(y, b)) >>> 0);
    q = Math.imul(t, 0x1881ce3c) >>> 0;
    last = (Math.imul(rol16(q), 0x35bd1ec9) + q) >>> 0;
    acc = (acc + last) >>> 0;
  }
  return [last, acc];
}
function cs64Reversible(words, a, b) {
  let state = 0, acc = 0;
  for (let i = 0; i < words.length; i += 2) {
    state = Math.imul(state + words[i], a) >>> 0;
    for (const c of [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83]) state = Math.imul(rol16(state), c) >>> 0;
    let t = Math.imul(words[i + 1] + state, b) >>> 0;
    t = Math.imul(rol16(t), 0xa27416f5) >>> 0;
    t = rol16(Math.imul(rol16(t), 0xd38396ff) >>> 0);
    acc = (acc + state) >>> 0;
    state = Math.imul(rol16(Math.imul(t, 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }
  return [state, acc];
}
export async function edgeSecMsGecV2(skewSeconds = 0, nowMs = Date.now()) {
  let ticks = Math.floor(nowMs / 1000) + skewSeconds + 11644473600;
  ticks -= ticks % 300;
  ticks *= 1000000000 / 100;
  const suffix = new TextEncoder().encode(`${ticks.toFixed(0)}${EDGE_TTS.token}`);
  const data = new Uint8Array(GEC_PREFIX_LENGTH + suffix.length);
  const view = new DataView(data.buffer);
  GEC_PREFIX_WORDS.forEach((word, i) => view.setUint32(i * 4, word, true));
  data.set(suffix, GEC_PREFIX_LENGTH);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const words = gecWords(data);
  const [key0, key1] = gecWords(digest);
  const a = (key0 | 1) >>> 0, b = (key1 | 1) >>> 0;
  const [s0, s1] = cs64WordSwap(words, a, b);
  const [r0, r1] = cs64Reversible(words, a, b);
  const cs64 = new DataView(new ArrayBuffer(8));
  cs64.setUint32(0, s0 ^ r0, true);
  cs64.setUint32(4, s1 ^ r1, true);
  return `${toHex(new Uint8Array(cs64.buffer))}-${toHex(digest)}`;
}

function escapeSsml(text) {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function newTrace() {
  return { attempts: [], binaryType: null, textFrames: 0, binaryFrames: 0, binaryKinds: {}, audioBytes: 0 };
}

// Ouvre la WebSocket sortante (fetch + « Upgrade: websocket », méthode documentée par Cloudflare).
// Renvoie { ws } ou { status, serverDate } si le handshake est refusé.
async function edgeOpen(chromium, gecPrefix, skewSeconds, trace) {
  const major = chromium.split(".")[0];
  const gec = await edgeSecMsGecV2(skewSeconds);
  const params = new URLSearchParams({
    "Ocp-Apim-Subscription-Key": EDGE_TTS.token,
    "ConnectionId": randomHex(16),
    "Sec-MS-GEC": gec,
    "Sec-MS-GEC-Version": `2-${chromium}`
  });
  const url = `${EDGE_TTS.url}?${params.toString()}`;
  const response = await fetch(url, {
    headers: {
      Upgrade: "websocket",
      Pragma: "no-cache",
      "Cache-Control": "no-cache",
      Origin: EDGE_TTS.origin,
      "Accept-Language": "en-US,en;q=0.9",
      "User-Agent": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`,
      Cookie: `muid=${randomHex(16).toUpperCase()};`
    }
  });
  trace.attempts.push({ gecPrefix, skewSeconds: Math.round(skewSeconds), status: response.status, websocket: Boolean(response.webSocket) });
  if (!response.webSocket) return { status: response.status, serverDate: response.headers.get("Date"), retryAfter: response.headers.get("Retry-After") };
  const ws = response.webSocket;
  // Cloudflare : depuis la date de compatibilité 2026-03-17, les trames binaires arrivent en Blob par défaut.
  // On demande explicitement des ArrayBuffer AVANT accept() ; le code ci-dessous accepte de toute façon les deux.
  try { ws.binaryType = "arraybuffer"; } catch {}
  trace.binaryType = ws.binaryType || null;
  ws.accept();
  return { ws };
}

// Convertit n'importe quel type de trame binaire (ArrayBuffer, vue typée, Blob) en Uint8Array.
async function frameToBytes(data) {
  if (data instanceof ArrayBuffer || Object.prototype.toString.call(data) === "[object ArrayBuffer]") return { bytes: new Uint8Array(data), kind: "ArrayBuffer" };
  if (ArrayBuffer.isView(data)) return { bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), kind: "TypedArray" };
  if (data && typeof data.arrayBuffer === "function") return { bytes: new Uint8Array(await data.arrayBuffer()), kind: "Blob" };
  return { bytes: null, kind: typeof data };
}

// Envoie la configuration + le SSML et rassemble les trames audio MP3 jusqu'à « turn.end ».
// Les trames sont traitées dans l'ordre (file de promesses) car la lecture d'un Blob est asynchrone.
function edgeStream(ws, text, trace, timeoutMs = EDGE_TTS.timeoutMs) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let total = 0, ended = false, settled = false, chain = Promise.resolve();
    const decoder = new TextDecoder();
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(1000, "fin"); } catch {}
      if (error) return reject(error);
      const audio = new Uint8Array(total);
      let offset = 0;
      for (const part of parts) { audio.set(part, offset); offset += part.length; }
      trace.audioBytes = total;
      resolve(audio);
    };
    const timer = setTimeout(() => finish(new Error("Délai dépassé (service vocal trop lent).")), timeoutMs);

    const handle = async event => {
      const data = event.data;
      if (typeof data === "string") {
        trace.textFrames++;
        if (data.includes("Path:turn.end")) { ended = true; finish(null); }
        return;
      }
      trace.binaryFrames++;
      const { bytes, kind } = await frameToBytes(data);
      trace.binaryKinds[kind] = (trace.binaryKinds[kind] || 0) + 1;
      if (!bytes || bytes.length < 2) return;
      const headerLength = (bytes[0] << 8) | bytes[1];
      if (2 + headerLength > bytes.length) return;
      const headers = decoder.decode(bytes.subarray(2, 2 + headerLength));
      if (!headers.includes("Path:audio")) return;
      const payload = bytes.subarray(2 + headerLength);
      if (!payload.length) return;
      total += payload.length;
      if (total > TTS_MAX_AUDIO_BYTES) return finish(new Error("Audio trop volumineux."));
      parts.push(payload);
    };
    ws.addEventListener("message", event => { chain = chain.then(() => handle(event)).catch(finish); });
    ws.addEventListener("error", () => finish(new Error("Erreur de connexion au service vocal.")));
    ws.addEventListener("close", () => { chain = chain.then(() => finish(ended ? null : new Error("Connexion vocale fermée avant la fin de l'audio."))); });

    const config = `X-Timestamp:${edgeTimestamp()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
      `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"${EDGE_TTS.format}"}}}}`;
    const ssml = `X-RequestId:${randomHex(16)}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${edgeTimestamp()}Z\r\nPath:ssml\r\n\r\n` +
      `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xmlns:mstts='http://www.w3.org/2001/mstts' xml:lang='${EDGE_TTS.lang}'><voice name='${EDGE_TTS.voiceLong}'><mstts:express-as style='cheerful' styledegree='0.35'><prosody pitch='+0Hz' rate='+12%' volume='+0%'>${escapeSsml(text)}</prosody></mstts:express-as></voice></speak>`;
    try { ws.send(config); ws.send(ssml); } catch (error) { finish(error); }
  });
}

function looksLikeMp3(audio) {
  if (audio.length < 256) return false;
  const id3 = audio[0] === 0x49 && audio[1] === 0x44 && audio[2] === 0x33;
  const frame = audio[0] === 0xFF && (audio[1] & 0xE0) === 0xE0;
  return id3 || frame;
}

// En cas de 403, une seule nouvelle tentative est utile si l'en-tête Date révèle
// un vrai décalage d'horloge. Le jeton et le préfixe restent toujours au format v2.
async function edgeSynthesize(text, env, trace = newTrace()) {
  const chromium = (env && env.EDGE_TTS_CHROMIUM) || EDGE_TTS.chromium;
  let skew = 0, skewApplied = false, lastStatus = 0;
  try {
    // Le nouvel endpoint Edge limite fortement les rafales (HTTP 429).
    // On attend avant de réessayer, au lieu de relancer immédiatement.
    for (let attempt = 0; attempt < 3; attempt++) {
      const opened = await edgeOpen(chromium, "2-", skew, trace);
      if (opened.ws) {
        const audio = await edgeStream(opened.ws, text, trace, Number(env && env.EDGE_TTS_TIMEOUT_MS) || EDGE_TTS.timeoutMs);
        if (!looksLikeMp3(audio)) throw new Error(`Audio invalide reçu du service vocal (${audio.length} octets, trames binaires : ${JSON.stringify(trace.binaryKinds)}).`);
        return audio;
      }
      lastStatus = opened.status;
      if (opened.status === 403) {
        const serverTime = opened.serverDate ? Date.parse(opened.serverDate) : NaN;
        if (!skewApplied && Number.isFinite(serverTime)) {
          const correction = (serverTime - Date.now()) / 1000;
          if (Math.abs(correction) >= 2) {
            skew = correction;
            skewApplied = true;
            continue;
          }
        }
        break;
      }
      if (opened.status === 429 && attempt < 2) {
        const headerDelay = Number.parseFloat(opened.retryAfter);
        const delayMs = Number.isFinite(headerDelay) && headerDelay > 0
          ? Math.min(15000, Math.max(3000, headerDelay * 1000))
          : 3500 + Math.floor(Math.random() * 500);
        trace.attempts[trace.attempts.length - 1].retryDelayMs = delayMs;
        await new Promise(resolve => setTimeout(resolve, delayMs));
        continue;
      }
      break;
    }
    const error = new Error(`Le service vocal a refusé la connexion (HTTP ${lastStatus || "?"}).`);
    error.status = lastStatus;
    throw error;
  } catch (error) {
    error.trace = trace;
    throw error;
  }
}

async function handleTts(request, env) {
  if (!await verifySession(request, env.JARVIS_PASSWORD)) return json({ error: "Connexion requise." }, 401);

  // GET = diagnostic (connecté uniquement) : https://TON-SITE/api/tts
  if (request.method === "GET") {
    const started = Date.now();
    const trace = newTrace();
    const base = { provider: "edge-readaloud", endpoint: "api.msedgeservices.com", protocol: "Sec-MS-GEC v2", voice: "fr-FR-HenriNeural", chromium: env.EDGE_TTS_CHROMIUM || EDGE_TTS.chromium };
    try {
      const audio = await edgeSynthesize("Bonjour, je suis Jarvis.", env, trace);
      return json({ ok: true, ...base, bytes: audio.length, ms: Date.now() - started, trace });
    } catch (error) {
      return json({ ok: false, ...base, error: error.message, status: error.status || null, ms: Date.now() - started, trace }, 502);
    }
  }
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "GET, POST" });

  const body = await readJson(request);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > TTS_MAX_CHARS) return json({ error: `Texte invalide (${TTS_MAX_CHARS} caractères maximum).` }, 400);
  try {
    const audio = await edgeSynthesize(text, env);
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Jarvis-Voice": "fr-FR-HenriNeural" } });
  } catch (error) {
    console.error("TTS Henri indisponible :", error && error.message, JSON.stringify(error && error.trace));
    return json({ error: (error && error.message) || "Service vocal indisponible.", fallback: "browser" }, 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/login") return handleLogin(request, env);
    if (url.pathname === "/api/chat") return handleChat(request, env);
    if (url.pathname === "/api/memory") return handleMemory(request, env);
    if (url.pathname === "/api/tts") return handleTts(request, env);
    if (url.pathname === "/api/health") return json({ ok: true, service: "JARVIS" });
    return env.ASSETS.fetch(request);
  }
};
