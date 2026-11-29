
async function verifySession(request, password) {
  if (!password) return false;

  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)jarvis_session=([^;]+)/);
  if (!match) return false;

  const parts = match[1].split(".");
  if (parts.length !== 2) return false;

  const [expires, signature] = parts;
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now()) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  try {
    const bytes = Uint8Array.from(
      atob(signature.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - signature.length % 4) % 4)),
      c => c.charCodeAt(0)
    );

    return await crypto.subtle.verify(
      "HMAC",
      key,
      bytes,
      new TextEncoder().encode(expires)
    );
  } catch {
    return false;
  }
}

export async function onRequest({ request, env }) {
  const headers = { "Content-Type": "application/json" };

  if (!await verifySession(request, env.JARVIS_PASSWORD)) {
    return Response.json({ error: "Connexion requise." }, {
      status: 401,
      headers
    });
  }

  if (!env.DB) {
    return Response.json({ error: "Base de données indisponible." }, {
      status: 500,
      headers
    });
  }

  try {
    if (request.method === "GET") {
      const result = await env.DB.prepare(
        "SELECT id, content, created_at FROM memories WHERE user_id = ? ORDER BY id DESC LIMIT 50"
      ).bind("owner").all();

      return Response.json({ memories: result.results }, { headers });
    }

    if (request.method === "POST") {
      const body = await request.json();

      if (typeof body.content !== "string" ||
          !body.content.trim() ||
          body.content.length > 2000) {
        return Response.json({ error: "Souvenir invalide." }, {
          status: 400,
          headers
        });
      }

      await env.DB.prepare(
        "INSERT INTO memories (user_id, content) VALUES (?, ?)"
      ).bind("owner", body.content.trim()).run();

      return Response.json({ success: true }, { headers });
    }

    if (request.method === "DELETE") {
      const body = await request.json();
      if (!Number.isInteger(body.id)) {
        return Response.json({ error: "Identifiant invalide." }, {
          status: 400, headers
        });
      }
      await env.DB.prepare(
        "DELETE FROM memories WHERE id = ? AND user_id = ?"
      ).bind(body.id, "owner").run();
      return Response.json({ success: true }, { headers });
    }

    return Response.json({ error: "Méthode non autorisée." }, {
      status: 405,
      headers
    });
  } catch {
    return Response.json({ error: "Erreur de mémoire." }, {
      status: 500,
      headers
    });
  }
}
