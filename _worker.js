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
  if (!body || !Array.isArray(body.messages) || body.messages.length > 30) return json({ error: "Messages invalides." }, 400);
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

async function handleTts(request, env) {
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, { Allow: "POST" });
  if (!await verifySession(request, env.JARVIS_PASSWORD)) return json({ error: "Connexion requise." }, 401);
  const body = await readJson(request);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 1200) return json({ error: "Texte invalide (1200 caractères maximum)." }, 400);
  try {
    const upstream = await fetch("https://oopstts.vercel.app/azure/tts", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice: "fr-FR-HenriNeural" })
    });
    if (!upstream.ok) return json({ error: `Service vocal indisponible (${upstream.status}).` }, 502);
    const audio = await upstream.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > 8 * 1024 * 1024) return json({ error: "Audio invalide reçu du service vocal." }, 502);
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch { return json({ error: "Impossible de joindre le service vocal Henri." }, 502); }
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
