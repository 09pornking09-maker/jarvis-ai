async function verifySession(request, password) {
  if (!password) return false;
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)jarvis_session=([^;]+)/);
  if (!match) return false;
  const [expires, signature] = match[1].split(".");
  if (!expires || !signature || !/^\d+$/.test(expires) || Number(expires) < Date.now()) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const bytes = Uint8Array.from(
      atob(signature.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - signature.length % 4) % 4)),
      c => c.charCodeAt(0)
    );
    return await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(expires));
  } catch { return false; }
}

export async function onRequestPost({ request, env }) {
  if (!await verifySession(request, env.JARVIS_PASSWORD)) {
    return Response.json({ error: "Connexion requise." }, { status: 401 });
  }
  try {
    const body = await request.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 1200) {
      return Response.json({ error: "Texte invalide ou trop long (1200 caractères maximum)." }, { status: 400 });
    }
    const upstream = await fetch("https://oopstts.vercel.app/azure/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice: "fr-FR-HenriNeural" })
    });
    if (!upstream.ok) {
      return Response.json({ error: "Le service vocal est momentanément indisponible." }, { status: 502 });
    }
    const audio = await upstream.arrayBuffer();
    if (!audio.byteLength || audio.byteLength > 8 * 1024 * 1024) {
      return Response.json({ error: "Audio invalide reçu du service vocal." }, { status: 502 });
    }
    return new Response(audio, { headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }});
  } catch {
    return Response.json({ error: "Impossible de générer la voix pour le moment." }, { status: 502 });
  }
}
