
function toBase64Url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sign(value, password) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value)
  );

  return toBase64Url(signature);
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") {
    return Response.json(
      { error: "Méthode non autorisée." },
      { status: 405 }
    );
  }

  try {
    const body = await request.json();

    if (!env.JARVIS_PASSWORD) {
      return Response.json(
        { error: "Mot de passe serveur non configuré." },
        { status: 500 }
      );
    }

    if (body.password !== env.JARVIS_PASSWORD) {
      return Response.json(
        { error: "Mot de passe incorrect." },
        { status: 401 }
      );
    }

    const expires = String(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const signature = await sign(expires, env.JARVIS_PASSWORD);

    return Response.json(
      { success: true },
      {
        headers: {
          "Set-Cookie": `jarvis_session=${expires}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800`
        }
      }
    );
  } catch {
    return Response.json(
      { error: "Erreur de connexion au serveur." },
      { status: 500 }
    );
  }
}
