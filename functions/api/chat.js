
async function verifySession(request, password) {
  if (!password) return false;

  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)jarvis_session=([^;]+)/);
  if (!match) return false;

  const [expires, signature] = match[1].split(".");
  if (!expires || !signature || !/^\d+$/.test(expires) ||
      Number(expires) < Date.now()) return false;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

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

export async function onRequestPost({ request, env }) {
  try {
    if (!await verifySession(request, env.JARVIS_PASSWORD)) {
      return Response.json({ error: "Connexion requise." }, {
        status: 401
      });
    }

    if (!env.GROQ_API_KEY || !env.DB) {
      return Response.json({ error: "Configuration serveur incomplète." }, {
        status: 500
      });
    }

    const body = await request.json();

    if (!Array.isArray(body.messages) || body.messages.length > 30) {
      return Response.json({ error: "Messages invalides." }, {
        status: 400
      });
    }

    const conversation = body.messages.filter(m =>
      ["user", "assistant"].includes(m.role) &&
      typeof m.content === "string"
    );

    if (!conversation.length) {
      return Response.json({ error: "Conversation vide." }, {
        status: 400
      });
    }

    const saved = await env.DB.prepare(
      "SELECT content FROM memories WHERE user_id = ? ORDER BY id DESC LIMIT 20"
    ).bind("owner").all();

    const memoryContext = (saved.results || [])
      .reverse()
      .map(item => item.content)
      .join("\n");

    const systemPrompt = `Tu es JARVIS, un assistant personnel intelligent.
Tu parles toujours français, sauf demande contraire.
Tu es naturel, sympathique, efficace et doté d'humour.

Écris comme dans une conversation normale.
N'utilise jamais de tableaux, de barres verticales ou de syntaxe Markdown.
Évite les caractères décoratifs inutiles.
Fais des paragraphes courts et faciles à lire.
Tu ne prétends jamais avoir effectué une action que tu n'as pas réalisée.

Voici les souvenirs enregistrés de l'utilisateur :
${memoryContext || "Aucun souvenir enregistré pour le moment."}

Utilise ces souvenirs uniquement lorsqu'ils sont utiles.
Ne prétends jamais te souvenir d'une information qui n'est pas présente.`;

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          messages: [
            { role: "system", content: systemPrompt },
            ...conversation
          ],
          temperature: 0.7,
          max_tokens: 1024
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return Response.json({
        error: data.error?.message || "Erreur Groq."
      }, { status: response.status });
    }

    const reply = data.choices?.[0]?.message?.content;

    if (typeof reply !== "string") {
      return Response.json({ error: "Réponse invalide de Groq." }, {
        status: 502
      });
    }

    const lastUserMessage = conversation
      .filter(m => m.role === "user")
      .at(-1)?.content;

    if (lastUserMessage) {
      await env.DB.prepare(
        "INSERT INTO memories (user_id, content) VALUES (?, ?)"
      ).bind("owner", "Utilisateur : " + lastUserMessage.slice(0, 2000)).run();
    }

    await env.DB.prepare(
      "INSERT INTO memories (user_id, content) VALUES (?, ?)"
    ).bind("owner", "JARVIS : " + reply.slice(0, 2000)).run();

    return Response.json({ reply });

  } catch (error) {
    return Response.json({
      error: "Impossible de contacter le cerveau de JARVIS."
    }, { status: 500 });
  }
}
