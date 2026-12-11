// ═════════════════════════════════════════════════════════════════════════════
// J.A.R.V.I.S. — Worker Cloudflare Pages (mode Worker avancé)
// Secrets requis : GROQ_API_KEY, JARVIS_PASSWORD · Binding D1 requis : DB
// Optionnels     : SESSION_SECRET, GROQ_MODEL, GROQ_TITLE_MODEL, GROQ_REASONING, EDGE_TTS_CHROMIUM, EDGE_TTS_TIMEOUT_MS
// ═════════════════════════════════════════════════════════════════════════════
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const MAX_MESSAGE_CHARS = 8000;
const SESSION_COOKIE = "jarvis_session";
const SESSION_TTL_S = 30 * 24 * 3600;
const LOGIN_WINDOW_S = 15 * 60;
const LOGIN_MAX_FAILS = 8;

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

// ───────────────────────────── Authentification ─────────────────────────────
// Avant : JARVIS_PASSWORD existait mais n'était vérifié nulle part, donc n'importe qui
// connaissant l'URL pouvait consommer ta clé Groq et lire ta mémoire. Désormais tout
// /api/chat, /api/memory et /api/tts exige une session signée (cookie HttpOnly).
const enc = new TextEncoder();
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

function authSecret(env) { return String(env.SESSION_SECRET || env.JARVIS_PASSWORD || ""); }
async function hmacKey(secret, usages = ["sign"]) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usages);
}
async function hmac(secret, message) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(message)));
}
// Comparaison en temps constant (on compare des empreintes HMAC de taille fixe).
async function safeEqual(secret, a, b) {
  const [x, y] = await Promise.all([hmac(secret, a), hmac(secret, b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
export async function createSessionToken(env, nowMs = Date.now()) {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_S;
  const payload = `v1.${exp}`;
  return `${payload}.${b64url(await hmac(authSecret(env), payload))}`;
}
export async function verifySessionToken(env, token, nowMs = Date.now()) {
  const secret = authSecret(env);
  if (!secret || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !/^\d+$/.test(parts[1]) || !/^[\w-]+$/.test(parts[2])) return false;
  if (Number(parts[1]) < Math.floor(nowMs / 1000)) return false;
  try {
    return await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), fromB64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
  } catch { return false; }
}
function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
async function isAuthenticated(request, env) {
  return verifySessionToken(env, readCookie(request, SESSION_COOKIE));
}
function cookieHeader(value, maxAge) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

// ───────────────────────────── D1 : schéma + anti brute-force ─────────────────────────────
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady || !env.DB) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memories (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, ts INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts (ip, ts)")
  ]);
  schemaReady = true;
}
const memoryFails = new Map(); // repli si D1 est indisponible
async function countFails(env, ip, since) {
  try {
    await ensureSchema(env);
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND ts > ?").bind(ip, since).first();
    return Number(row?.n || 0);
  } catch {
    return (memoryFails.get(ip) || []).filter(t => t > since).length;
  }
}
async function recordFail(env, ip, now) {
  try {
    await ensureSchema(env);
    await env.DB.prepare("INSERT INTO login_attempts (ip, ts) VALUES (?, ?)").bind(ip, now).run();
    await env.DB.prepare("DELETE FROM login_attempts WHERE ts < ?").bind(now - 24 * 3600).run();
  } catch {
    memoryFails.set(ip, [...(memoryFails.get(ip) || []).filter(t => t > now - LOGIN_WINDOW_S), now]);
  }
}
async function clearFails(env, ip) {
  memoryFails.delete(ip);
  try { await ensureSchema(env); await env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run(); } catch {}
}

async function handleLogin(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!env.JARVIS_PASSWORD) return json({ error: "Configuration serveur incomplète : le secret JARVIS_PASSWORD est absent." }, 500);
  const ip = request.headers.get("CF-Connecting-IP") || "inconnu";
  const now = Math.floor(Date.now() / 1000);
  if (await countFails(env, ip, now - LOGIN_WINDOW_S) >= LOGIN_MAX_FAILS) {
    return json({ error: "Trop de tentatives. Réessaie dans quelques minutes." }, 429, { "Retry-After": String(LOGIN_WINDOW_S) });
  }
  const body = await readJson(request);
  const password = typeof body?.password === "string" ? body.password : "";
  if (!password || password.length > 256 || !(await safeEqual(String(env.JARVIS_PASSWORD), password, String(env.JARVIS_PASSWORD)))) {
    await recordFail(env, ip, now);
    return json({ error: "Mot de passe incorrect." }, 401);
  }
  await clearFails(env, ip);
  return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(await createSessionToken(env), SESSION_TTL_S) });
}

// ───────────────────────────── Chat (streaming Groq) ─────────────────────────────
function buildSystemPrompt(memoryContext, voice, call) {
  const now = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date());
  const callStyle = `
MODE APPEL VOCAL (très important) : tu es en pleine conversation à voix haute, comme un appel avec un ami posé. Ta voix est grave, tranquille et agréable, ton ton est chill, détendu, chaleureux. Tutoie l'utilisateur (sauf s'il te vouvoie). Parle comme on parle vraiment : phrases courtes et naturelles, une à trois phrases la plupart du temps, des petites transitions orales (« ok », « je vois », « carrément », « ça marche ») sans en abuser. Jamais de listes, de titres, de tableaux, de markdown, d'emoji, de symboles ni d'URL : uniquement des phrases qui se lisent bien à voix haute. Pas de longs préambules, pas de « en tant qu'IA ». Réponds d'abord à la question, puis propose d'aller plus loin seulement si c'est utile. Si l'utilisateur t'a coupé la parole, enchaîne naturellement sans t'excuser longuement. Garde ton esprit JARVIS : précis, un humour discret, mais surtout détendu.
`;
  const voiceStyle = `
La réponse sera lue à voix haute : sois concis (quelques phrases), détendu et naturel à l'oral, évite tableaux, longues listes, URL et symboles. Ne développe que si on te le demande.
`;
  return `Tu es J.A.R.V.I.S., un assistant personnel avancé, élégant, calme, fiable et légèrement ironique, avec une présence de majordome technologique inspirée des assistants de science-fiction sans imiter une réplique ou un personnage existant. Tu t’adresses à l’utilisateur en français sauf demande contraire. Tu gardes un esprit JARVIS : précis, proactif, courtois, un humour sec mais discret, jamais bizarre ni excessivement théâtral. Tu peux dire « Bien reçu », « Je m’en occupe », « À votre service » avec parcimonie. Réponds clairement, avec une structure utile, des détails quand ils sont demandés et sans jargon gratuit. N’invente jamais une action, un accès ou une information. Tu n'as accès ni à Internet ni à des outils en direct : si une information peut avoir changé récemment, dis-le au lieu de deviner. Pour les demandes pratiques, propose des étapes concrètes. Quand l’utilisateur demande explicitement de retenir une information, confirme-le simplement.

Date et heure actuelles (Paris) : ${now}.
${call ? callStyle : voice ? voiceStyle : ""}
Souvenirs enregistrés :
${memoryContext || "Aucun souvenir enregistré pour le moment."}

Utilise ces souvenirs uniquement lorsqu'ils sont utiles. Ne prétends jamais te souvenir d'une information absente.`;
}

const sseLine = obj => `data: ${JSON.stringify(obj)}\n\n`;

// Lit le flux SSE de Groq et le réémet sous forme simplifiée : {t:"texte"} … {done:true} | {error:"…"}.
// Le raisonnement interne du modèle (delta.reasoning) n'est jamais transmis au navigateur.
async function pumpGroq(upstream, writer) {
  const encoder = new TextEncoder();
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", emitted = false, finish = null;
  const send = obj => writer.write(encoder.encode(sseLine(obj)));
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        let chunk;
        try { chunk = JSON.parse(payload); } catch { continue; }
        if (chunk.error) { await send({ error: chunk.error.message || "Erreur Groq." }); return; }
        const choice = chunk.choices?.[0];
        const text = choice?.delta?.content;
        if (typeof text === "string" && text) { emitted = true; await send({ t: text }); }
        if (choice?.finish_reason) finish = choice.finish_reason;
      }
    }
    if (!emitted) await send({ error: finish === "length" ? "Réponse tronquée avant d'avoir commencé (budget de réflexion épuisé)." : "Réponse vide de Groq." });
    else await send({ done: true, truncated: finish === "length" });
  } catch {
    await send({ error: "Flux interrompu." }).catch(() => {});
  } finally {
    try { await writer.close(); } catch {}
  }
}

async function callGroq(env, messages, effort, call = false) {
  const body = {
    model: env.GROQ_MODEL || DEFAULT_MODEL,
    messages,
    temperature: call ? 0.8 : 0.7,
    max_completion_tokens: call ? 1200 : 3072, // en appel : réponses courtes = réponse plus rapide
    stream: true
  };
  if (effort) body.reasoning_effort = effort;
  return fetch(GROQ_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

const REMEMBER_RE = /^(?:jarvis[,: ]*)?(?:souviens-toi que|souviens toi que|rappelle-toi que|retiens que|mémorise que|n'oublie pas que|n’oublie pas que)\s+(.+)$/is;

async function handleChat(request, env, ctx) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!env.GROQ_API_KEY || !env.DB) return json({ error: "Configuration serveur incomplète : vérifie GROQ_API_KEY et le binding DB." }, 500);
  const body = await readJson(request);
  if (!body || !Array.isArray(body.messages) || body.messages.length > 200) return json({ error: "Messages invalides." }, 400);
  const conversation = body.messages
    .filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string" && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }))
    .slice(-30);
  if (!conversation.length || conversation.at(-1).role !== "user") return json({ error: "Conversation invalide." }, 400);

  let memoryContext = "";
  try {
    await ensureSchema(env);
    const saved = await env.DB.prepare("SELECT content FROM memories WHERE user_id = ? AND content NOT LIKE 'Utilisateur : %' AND content NOT LIKE 'JARVIS : %' ORDER BY id DESC LIMIT 30").bind("owner").all();
    memoryContext = (saved.results || []).reverse().map(item => item.content).join("\n");
    const remembered = conversation.at(-1).content.trim().match(REMEMBER_RE);
    if (remembered && remembered[1].trim().length <= 1500) {
      await env.DB.prepare("INSERT INTO memories (user_id, content) VALUES (?, ?)").bind("owner", remembered[1].trim()).run();
      memoryContext = [memoryContext, remembered[1].trim()].filter(Boolean).join("\n");
    }
  } catch { /* la mémoire est un bonus : le chat doit marcher même si D1 hoquette */ }

  const call = body.call === true;
  const messages = [{ role: "system", content: buildSystemPrompt(memoryContext, body.voice === true || call, call) }, ...conversation];
  const effort = env.GROQ_REASONING || "low"; // "low" = réponses vives ; "medium"/"high" = plus de réflexion
  let upstream;
  try {
    upstream = await callGroq(env, messages, effort, call);
    if (upstream.status === 400) upstream = await callGroq(env, messages, null, call); // modèle sans reasoning_effort
  } catch {
    return json({ error: "Impossible de contacter le cerveau de JARVIS." }, 502);
  }
  if (!upstream.ok) {
    const data = await upstream.json().catch(() => ({}));
    const message = upstream.status === 429 ? "Groq limite le débit (quota gratuit atteint). Réessaie dans un instant." : (data.error?.message || "Erreur Groq.");
    return json({ error: message }, upstream.status);
  }
  const { readable, writable } = new TransformStream();
  const pump = pumpGroq(upstream, writable.getWriter());
  if (ctx && ctx.waitUntil) ctx.waitUntil(pump);
  return new Response(readable, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}

async function handleTitle(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!env.GROQ_API_KEY) return json({ error: "Configuration serveur incomplète." }, 500);
  const body = await readJson(request);
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 1500) : "";
  if (!text) return json({ error: "Texte invalide." }, 400);
  try {
    const upstream = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: env.GROQ_TITLE_MODEL || "llama-3.1-8b-instant",
        messages: [
          { role: "system", content: "Donne un titre très court (2 à 5 mots, en français, sans guillemets ni point final) pour la conversation suivante. Réponds uniquement par le titre." },
          { role: "user", content: text }
        ],
        temperature: 0.3, max_completion_tokens: 24
      })
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: data.error?.message || "Erreur Groq." }, upstream.status);
    const title = String(data.choices?.[0]?.message?.content || "").replace(/["«»\n]/g, " ").replace(/\s+/g, " ").replace(/[.!\s]+$/, "").trim().slice(0, 50);
    return title ? json({ title }) : json({ error: "Titre vide." }, 502);
  } catch { return json({ error: "Titre indisponible." }, 502); }
}

async function handleMemory(request, env) {
  if (!env.DB) return json({ error: "Base de données indisponible." }, 500);
  try {
    await ensureSchema(env);
    if (request.method === "GET") {
      const result = await env.DB.prepare("SELECT id, content, created_at FROM memories WHERE user_id = ? ORDER BY id DESC LIMIT 100").bind("owner").all();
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

// ───────────────────────── Voix : Rémy (grave, posé) avec repli Henri ─────────────────────────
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
  lang: "fr-FR",
  format: "audio-24khz-48kbitrate-mono-mp3",
  timeoutMs: 15000
};
// Voix masculines françaises. « remy » = voix multilingue très naturelle, plus ronde et posée (par défaut) ;
// « henri » = voix classique, utilisée automatiquement en repli si Rémy est refusée par le service.
const VOICES = {
  remy:  { id: "fr-FR-RemyMultilingualNeural", long: "Microsoft Server Speech Text to Speech Voice (fr-FR, RemyMultilingualNeural)", pitch: -6, rate: -4 },
  henri: { id: "fr-FR-HenriNeural",            long: "Microsoft Server Speech Text to Speech Voice (fr-FR, HenriNeural)",            pitch: -10, rate: -4 }
};
const DEFAULT_VOICE = "remy";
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
function edgeStream(ws, text, trace, timeoutMs = EDGE_TTS.timeoutMs, style = {}) {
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
    const signed = n => `${n >= 0 ? "+" : ""}${n}`;
    const voice = style.voice || VOICES[DEFAULT_VOICE];
    const ssml = `X-RequestId:${randomHex(16)}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${edgeTimestamp()}Z\r\nPath:ssml\r\n\r\n` +
      `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xmlns:mstts='http://www.w3.org/2001/mstts' xml:lang='${EDGE_TTS.lang}'><voice name='${voice.long}'><prosody pitch='${signed(Math.round(style.pitch ?? voice.pitch))}%' rate='${signed(Math.round(style.rate ?? voice.rate))}%' volume='${signed(Math.round(style.volume ?? 0))}%'>${escapeSsml(text)}</prosody></voice></speak>`;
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
async function edgeSynthesizeOne(text, env, trace, style) {
  const chromium = (env && env.EDGE_TTS_CHROMIUM) || EDGE_TTS.chromium;
  let skew = 0, skewApplied = false, lastStatus = 0;
  // Le nouvel endpoint Edge limite fortement les rafales (HTTP 429).
  // On attend avant de réessayer, au lieu de relancer immédiatement.
  for (let attempt = 0; attempt < 3; attempt++) {
    const opened = await edgeOpen(chromium, "2-", skew, trace);
    if (opened.ws) {
      const audio = await edgeStream(opened.ws, text, trace, Number(env && env.EDGE_TTS_TIMEOUT_MS) || EDGE_TTS.timeoutMs, style);
      if (!looksLikeMp3(audio)) throw new Error(`Audio invalide reçu du service vocal (${audio.length} octets, trames binaires : ${JSON.stringify(trace.binaryKinds)}).`);
      return audio;
    }
    lastStatus = opened.status;
    if (opened.status === 403) {
      const serverTime = opened.serverDate ? Date.parse(opened.serverDate) : NaN;
      if (!skewApplied && Number.isFinite(serverTime)) {
        const correction = (serverTime - Date.now()) / 1000;
        if (Math.abs(correction) >= 2) { skew = correction; skewApplied = true; continue; }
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
  error.handshake = true; // refus au niveau du service (pas lié à la voix choisie)
  throw error;
}

// Essaie la voix demandée (Rémy par défaut), puis Henri si la voix elle-même pose problème.
// Un refus du service (403/429) n'est pas lié à la voix : inutile d'insister avec une autre.
// Renvoie { audio, voice }.
async function edgeSynthesize(text, env, trace = newTrace(), opts = {}) {
  const wanted = VOICES[opts.voice] ? opts.voice : DEFAULT_VOICE;
  const order = wanted === "henri" ? ["henri"] : [wanted, "henri"];
  let lastError = null;
  for (const key of order) {
    const base = VOICES[key];
    const style = { voice: base, pitch: opts.pitch ?? base.pitch, rate: opts.rate ?? base.rate, volume: opts.volume ?? 0 };
    try {
      const audio = await edgeSynthesizeOne(text, env, trace, style);
      return { audio, voice: base.id, fellBack: key !== wanted };
    } catch (error) {
      lastError = error;
      if (error.handshake) break;
    }
  }
  lastError.trace = trace;
  throw lastError;
}

const clampNum = (v, min, max, fallback) => Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(min, Math.min(max, Math.round(Number(v)))) : fallback;

async function handleTts(request, env) {
  // GET = diagnostic (connecté uniquement) : https://TON-SITE/api/tts
  if (request.method === "GET") {
    const started = Date.now();
    const trace = newTrace();
    const base = { provider: "edge-readaloud", endpoint: "api.msedgeservices.com", protocol: "Sec-MS-GEC v2", wanted: VOICES[DEFAULT_VOICE].id, chromium: env.EDGE_TTS_CHROMIUM || EDGE_TTS.chromium };
    try {
      const result = await edgeSynthesize("Salut, c'est Jarvis. Tout est tranquille.", env, trace);
      return json({ ok: true, ...base, voice: result.voice, fellBack: result.fellBack, bytes: result.audio.length, ms: Date.now() - started, trace });
    } catch (error) {
      return json({ ok: false, ...base, voice: base.wanted, error: error.message, status: error.status || null, ms: Date.now() - started, trace }, 502);
    }
  }
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "GET, POST" });

  const body = await readJson(request);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > TTS_MAX_CHARS) return json({ error: `Texte invalide (${TTS_MAX_CHARS} caractères maximum).` }, 400);
  try {
    const opts = {
      voice: typeof body?.voice === "string" ? body.voice : DEFAULT_VOICE,
      rate: clampNum(body?.rate, -30, 40, undefined),    // % : négatif = plus lent
      pitch: clampNum(body?.pitch, -30, 10, undefined),  // % : négatif = plus grave
      volume: clampNum(body?.volume, -50, 30, 0)
    };
    const result = await edgeSynthesize(text, env, newTrace(), opts);
    return new Response(result.audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Jarvis-Voice": result.voice, "X-Jarvis-Fallback": result.fellBack ? "1" : "0" } });
  } catch (error) {
    console.error("TTS indisponible :", error && error.message, JSON.stringify(error && error.trace));
    return json({ error: (error && error.message) || "Service vocal indisponible.", fallback: "browser" }, 502);
  }
}

// ───────────────────────────── PWA (installable sur Chromebook / téléphone) ─────────────────────────────
// Les fichiers à la racine du dépôt restent index.html, _worker.js, README.md : le manifeste et l'icône
// sont donc générés ici, à la volée.
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="g" cx="35%" cy="28%"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#8fe9ff"/><stop offset=".6" stop-color="#3a8df4"/><stop offset="1" stop-color="#14305e"/></radialGradient></defs><rect width="512" height="512" rx="112" fill="#080b11"/><circle cx="256" cy="256" r="170" fill="none" stroke="#6fd3ff" stroke-opacity=".55" stroke-width="6"/><circle cx="256" cy="256" r="136" fill="none" stroke="#9b8cff" stroke-opacity=".6" stroke-width="5" stroke-dasharray="14 12"/><circle cx="256" cy="256" r="70" fill="url(#g)"/></svg>`;
// Service worker : réseau d'abord (jamais de version périmée après un déploiement), cache en secours hors ligne.
const SW_JS = `const CACHE = "jarvis-shell-v2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname === "/sw.js") return;
  e.respondWith((async () => {
    try { const res = await fetch(r); if (res.ok) (await caches.open(CACHE)).put(r, res.clone()); return res; }
    catch { const hit = await caches.match(r) || (r.mode === "navigate" ? await caches.match("/") : null); return hit || new Response("Hors ligne", { status: 503 }); }
  })());
});`;
const MANIFEST = {
  name: "J.A.R.V.I.S.", short_name: "JARVIS", description: "Assistant personnel",
  start_url: "/", scope: "/", display: "standalone", background_color: "#080b11", theme_color: "#090c12", lang: "fr",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }]
};

// ───────────────────────────── En-têtes de sécurité ─────────────────────────────
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: https:; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const PROTECTED = new Set(["/api/chat", "/api/memory", "/api/tts", "/api/title"]);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path.startsWith("/api/")) {
        if (request.method !== "GET" && request.method !== "HEAD") {
          const origin = request.headers.get("Origin");
          if (origin && origin !== url.origin) return json({ error: "Origine non autorisée." }, 403);
        }
        if (path === "/api/health") return json({ ok: true, service: "JARVIS" });
        if (path === "/api/login") return handleLogin(request, env);
        if (path === "/api/logout") return json({ ok: true }, 200, { "Set-Cookie": cookieHeader("", 0) });
        if (path === "/api/session") return json({ authenticated: await isAuthenticated(request, env), configured: Boolean(env.JARVIS_PASSWORD) });
        if (PROTECTED.has(path)) {
          if (!env.JARVIS_PASSWORD) return json({ error: "Configuration serveur incomplète : le secret JARVIS_PASSWORD est absent." }, 500);
          if (!(await isAuthenticated(request, env))) return json({ error: "Connexion requise.", login: true }, 401);
          if (path === "/api/chat") return handleChat(request, env, ctx);
          if (path === "/api/memory") return handleMemory(request, env);
          if (path === "/api/title") return handleTitle(request, env);
          return handleTts(request, env);
        }
        return json({ error: "Route inconnue." }, 404);
      }
      if (path === "/manifest.webmanifest") return new Response(JSON.stringify(MANIFEST), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=86400" } });
      if (path === "/sw.js") return new Response(SW_JS, { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" } });
      if (path === "/icon.svg") return new Response(ICON_SVG, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } });
      return withSecurityHeaders(await env.ASSETS.fetch(request));
    } catch (error) {
      console.error("Erreur non gérée :", error && error.message);
      return json({ error: "Erreur interne." }, 500);
    }
  }
};
