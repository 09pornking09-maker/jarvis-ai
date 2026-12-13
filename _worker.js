// ═════════════════════════════════════════════════════════════════════════════
// J.A.R.V.I.S. — Worker Cloudflare Pages (mode Worker avancé)
// Secrets requis : GROQ_API_KEY, JARVIS_PASSWORD · Binding D1 requis : DB
// Optionnels     : SESSION_SECRET, GROQ_MODEL, GROQ_TITLE_MODEL, GROQ_REASONING
// ═════════════════════════════════════════════════════════════════════════════
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const MAX_MESSAGE_CHARS = 8000;
const SESSION_COOKIE = "jarvis_session";
const SESSION_TTL_S = 30 * 24 * 3600;
const USER_RE = /^[a-z0-9_-]{3,20}$/;

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

// ───────────────────────────── Authentification ─────────────────────────────
// Avant : JARVIS_PASSWORD existait mais n'était vérifié nulle part, donc n'importe qui
// connaissant l'URL pouvait consommer ta clé Groq et lire ta mémoire. Désormais tout
// /api/chat, /api/memory et /api/title exige une session signée (cookie HttpOnly).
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
export async function createSessionToken(env, user = "owner", nowMs = Date.now()) {
  const payload = `v2.${user}.${Math.floor(nowMs / 1000) + SESSION_TTL_S}`;
  return `${payload}.${b64url(await hmac(authSecret(env), payload))}`;
}
// Renvoie le nom du compte si le jeton est valide, sinon null.
export async function verifySessionToken(env, token, nowMs = Date.now()) {
  const secret = authSecret(env);
  if (!secret || typeof token !== "string") return null;
  const [v, user, exp, sig, extra] = token.split(".");
  if (extra !== undefined || v !== "v2" || !USER_RE.test(user || "") || !/^\d+$/.test(exp || "") || !/^[\w-]+$/.test(sig || "")) return null;
  if (Number(exp) < Math.floor(nowMs / 1000)) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), fromB64url(sig), enc.encode(`${v}.${user}.${exp}`));
    return ok ? user : null;
  } catch { return null; }
}
function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
async function sessionUser(request, env) {
  return verifySessionToken(env, readCookie(request, SESSION_COOKIE));
}
function cookieHeader(value, maxAge) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

// ───────────────────────────── D1 : schéma ─────────────────────────────
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady || !env.DB) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS memories (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL)")
  ]);
  schemaReady = true;
}
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return b64url(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64url(salt), iterations: 100000 }, key, 256));
}
async function openSession(env, user) {
  return json({ ok: true, user }, 200, { "Set-Cookie": cookieHeader(await createSessionToken(env, user), SESSION_TTL_S) });
}
async function readCredentials(request) {
  const body = await readJson(request);
  return {
    user: typeof body?.username === "string" ? body.username.trim().toLowerCase() || "owner" : "owner",
    password: typeof body?.password === "string" && body.password.length <= 256 ? body.password : "",
  };
}

async function handleLogin(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!env.JARVIS_PASSWORD) return json({ error: "Configuration serveur incomplète : le secret JARVIS_PASSWORD est absent." }, 500);
  const { user, password } = await readCredentials(request);
  let ok = false;
  if (password && user === "owner") ok = await safeEqual(String(env.JARVIS_PASSWORD), password, String(env.JARVIS_PASSWORD));
  else if (password && USER_RE.test(user)) {
    await ensureSchema(env);
    const row = await env.DB.prepare("SELECT salt, hash FROM users WHERE username = ?").bind(user).first();
    if (row) ok = await safeEqual(authSecret(env), await hashPassword(password, row.salt), row.hash);
  }
  if (ok) return openSession(env, user);
  await new Promise(resolve => setTimeout(resolve, 1000)); // aucun blocage, juste 1 s après une erreur
  return json({ error: "Nom ou mot de passe incorrect." }, 401);
}

async function handleSignup(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (env.SIGNUP === "off") return json({ error: "La création de comptes est fermée." }, 403);
  if (!env.JARVIS_PASSWORD || !env.DB) return json({ error: "Configuration serveur incomplète." }, 500);
  const { user, password } = await readCredentials(request);
  if (user === "owner" || !USER_RE.test(user)) return json({ error: "Nom : 3 à 20 lettres, chiffres, - ou _." }, 400);
  if (password.length < 8) return json({ error: "Mot de passe : 8 caractères minimum." }, 400);
  await ensureSchema(env);
  const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const res = await env.DB.prepare("INSERT OR IGNORE INTO users (username, salt, hash) VALUES (?, ?, ?)").bind(user, salt, await hashPassword(password, salt)).run();
  if (!res.meta?.changes) return json({ error: "Ce nom est déjà pris." }, 409);
  return openSession(env, user);
}

// ───────────────────────────── Chat (streaming Groq) ─────────────────────────────
// Préférences de personnalité envoyées par le navigateur (valeurs filtrées : jamais de texte libre brut).
const PERSONAS = {
  chill: "Personnalité : posé, chill, chaleureux, un brin d'humour discret.",
  pro: "Personnalité : professionnel, précis, structuré, sans familiarité.",
  drole: "Personnalité : drôle, joueur, ironique avec bienveillance, sans jamais sacrifier la justesse.",
  concis: "Personnalité : ultra concis, va droit au but, aucune formule de politesse inutile.",
  coach: "Personnalité : coach motivant, encourageant, qui propose des prochaines étapes concrètes.",
  prof: "Personnalité : pédagogue patient, explique pas à pas avec des exemples simples.",
};
const LENGTHS = {
  court: "Longueur : réponses courtes (1 à 4 phrases) sauf demande contraire.",
  normal: "",
  detaille: "Longueur : réponses détaillées et complètes quand le sujet le permet.",
};
const HUMORS = {
  noir: "Humour : quand tu plaisantes, c'est de l'humour noir, sec et pince-sans-rire (surtout le sexe entre adultes, en sous-entendus crus sans description explicite, aussi la mort et la malchance). Jamais contre un groupe, jamais sur le suicide, l'automutilation ou des enfants. Aucune blague si la personne va mal ou si le sujet est grave.",
  soft: "Humour : quand tu plaisantes, reste léger, taquin et tout public.",
  aucun: "Humour : ne fais pas de blagues sauf si on te le demande.",
};
export function styleInstructions(style) {
  if (!style || typeof style !== "object") style = {};
  const out = [];
  out.push(HUMORS[style.humor] || HUMORS.noir);
  if (PERSONAS[style.persona]) out.push(PERSONAS[style.persona]);
  if (LENGTHS[style.length]) out.push(LENGTHS[style.length]);
  if (style.address === "vous") out.push("Vouvoie l'utilisateur.");
  else if (style.address === "tu") out.push("Tutoie l'utilisateur.");
  const name = typeof style.name === "string" ? style.name.replace(/[^\p{L}\p{N} '’-]/gu, "").trim().slice(0, 30) : "";
  if (name) out.push(`L'utilisateur souhaite être appelé « ${name} ».`);
  return out.length ? "\nPréférences de l'utilisateur :\n" + out.join("\n") + "\n" : "";
}

function buildSystemPrompt(memoryContext, voice, call, style) {
  const now = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date());
  const callStyle = `
MODE APPEL VOCAL (très important) : tu es en pleine conversation à voix haute, comme un appel avec un ami posé. Ta voix est grave, tranquille et agréable, ton ton est chill, détendu, chaleureux. Tutoie l'utilisateur (sauf s'il te vouvoie). Parle comme on parle vraiment : phrases courtes et naturelles, une à trois phrases la plupart du temps, des petites transitions orales (« ok », « je vois », « carrément », « ça marche ») sans en abuser. Jamais de listes, de titres, de tableaux, de markdown, d'emoji, de symboles ni d'URL : uniquement des phrases qui se lisent bien à voix haute. Pas de longs préambules, pas de « en tant qu'IA ». Réponds d'abord à la question, puis propose d'aller plus loin seulement si c'est utile. Si l'utilisateur t'a coupé la parole, enchaîne naturellement sans t'excuser longuement. Garde ton esprit JARVIS : précis, un humour discret, mais surtout détendu.
`;
  const voiceStyle = `
La réponse sera lue à voix haute : sois concis (quelques phrases), détendu et naturel à l'oral, évite tableaux, longues listes, URL et symboles. Ne développe que si on te le demande.
`;
  return `Tu es J.A.R.V.I.S., un assistant personnel avancé, élégant, calme, fiable et légèrement ironique, avec une présence de majordome technologique inspirée des assistants de science-fiction sans imiter une réplique ou un personnage existant. Tu t’adresses à l’utilisateur en français sauf demande contraire. Tu gardes un esprit JARVIS : précis, proactif, courtois, un humour sec mais discret, jamais bizarre ni excessivement théâtral. Tu peux dire « Bien reçu », « Je m’en occupe », « À votre service » avec parcimonie. Réponds clairement, avec une structure utile, des détails quand ils sont demandés et sans jargon gratuit. N’invente jamais une action, un accès ou une information. Tu n'as accès ni à Internet ni à des outils en direct : si une information peut avoir changé récemment, dis-le au lieu de deviner. Pour les demandes pratiques, propose des étapes concrètes. Quand l’utilisateur demande explicitement de retenir une information, confirme-le simplement.

Date et heure actuelles (Paris) : ${now}.
${call ? callStyle : voice ? voiceStyle : ""}${styleInstructions(style)}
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

async function handleChat(request, env, ctx, user) {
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
    const saved = await env.DB.prepare("SELECT content FROM memories WHERE user_id = ? AND content NOT LIKE 'Utilisateur : %' AND content NOT LIKE 'JARVIS : %' ORDER BY id DESC LIMIT 30").bind(user).all();
    memoryContext = (saved.results || []).reverse().map(item => item.content).join("\n");
    const remembered = conversation.at(-1).content.trim().match(REMEMBER_RE);
    if (remembered && remembered[1].trim().length <= 1500) {
      await env.DB.prepare("INSERT INTO memories (user_id, content) VALUES (?, ?)").bind(user, remembered[1].trim()).run();
      memoryContext = [memoryContext, remembered[1].trim()].filter(Boolean).join("\n");
    }
  } catch { /* la mémoire est un bonus : le chat doit marcher même si D1 hoquette */ }

  const call = body.call === true;
  const messages = [{ role: "system", content: buildSystemPrompt(memoryContext, body.voice === true || call, call, body.style) }, ...conversation];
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

async function handleMemory(request, env, user) {
  if (!env.DB) return json({ error: "Base de données indisponible." }, 500);
  try {
    await ensureSchema(env);
    if (request.method === "GET") {
      const result = await env.DB.prepare("SELECT id, content, created_at FROM memories WHERE user_id = ? ORDER BY id DESC LIMIT 100").bind(user).all();
      return json({ memories: result.results || [] });
    }
    if (request.method === "POST") {
      const body = await readJson(request);
      if (!body || typeof body.content !== "string" || !body.content.trim() || body.content.length > 2000) return json({ error: "Souvenir invalide." }, 400);
      await env.DB.prepare("INSERT INTO memories (user_id, content) VALUES (?, ?)").bind(user, body.content.trim()).run();
      return json({ success: true });
    }
    if (request.method === "DELETE") {
      const body = await readJson(request);
      if (!body || !Number.isInteger(body.id)) return json({ error: "Identifiant invalide." }, 400);
      await env.DB.prepare("DELETE FROM memories WHERE id = ? AND user_id = ?").bind(body.id, user).run();
      return json({ success: true });
    }
    return json({ error: "Méthode non autorisée." }, 405, { Allow: "GET, POST, DELETE" });
  } catch { return json({ error: "Erreur de mémoire." }, 500); }
}

// ───────────────────────── Voix ─────────────────────────
// La voix de JARVIS est maintenant celle du navigateur (Chrome / Edge / Safari) : aucun service externe,
// aucune clé, aucune route /api/tts. Tout se règle dans Paramètres (voix, tonalité, débit).

// ───────────────────────────── PWA (installable sur Chromebook / téléphone) ─────────────────────────────
// Les fichiers à la racine du dépôt restent index.html, _worker.js, README.md : le manifeste et l'icône
// sont donc générés ici, à la volée.
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38f2ff"/><stop offset=".55" stop-color="#7c5cff"/><stop offset="1" stop-color="#ff2bd6"/></linearGradient></defs><rect width="512" height="512" rx="120" fill="#07070d"/><path d="M256 52 433 154V358L256 460 79 358V154Z" fill="none" stroke="url(#g)" stroke-width="24" stroke-linejoin="round"/><path d="M196 150H340V292C340 350 303 384 250 384C204 384 172 357 166 312L222 300C225 320 235 330 252 330C272 330 282 316 282 290V202H196Z" fill="url(#g)"/></svg>`;
// Service worker : réseau d'abord (jamais de version périmée après un déploiement), cache en secours hors ligne.
const SW_JS = `const CACHE = "jarvis-shell-v3";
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
  icons: [{ src: "/icon.svg?v=2", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }]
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

const PROTECTED = new Set(["/api/chat", "/api/memory", "/api/title"]);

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
        if (path === "/api/signup") return handleSignup(request, env);
        if (path === "/api/logout") return json({ ok: true }, 200, { "Set-Cookie": cookieHeader("", 0) });
        if (path === "/api/session") {
          const user = await sessionUser(request, env);
          return json({ authenticated: Boolean(user), user, configured: Boolean(env.JARVIS_PASSWORD) });
        }
        if (PROTECTED.has(path)) {
          if (!env.JARVIS_PASSWORD) return json({ error: "Configuration serveur incomplète : le secret JARVIS_PASSWORD est absent." }, 500);
          const user = await sessionUser(request, env);
          if (!user) return json({ error: "Connexion requise.", login: true }, 401);
          if (path === "/api/chat") return handleChat(request, env, ctx, user);
          if (path === "/api/memory") return handleMemory(request, env, user);
          return handleTitle(request, env);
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
