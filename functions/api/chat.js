
export async function onRequestPost({ request, env }) {
  try {
    if (!env.GROQ_API_KEY) {
      return Response.json({ error: "Clé API manquante." }, { status: 500 });
    }

    const body = await request.json();

    if (!Array.isArray(body.messages) || body.messages.length > 30) {
      return Response.json({ error: "Messages invalides." }, { status: 400 });
    }

    const messages = [
      {
        role: "system",
        content: `Tu es JARVIS, un assistant personnel intelligent.
Tu parles toujours français, sauf demande contraire.
Tu es naturel, sympathique, efficace et doté d'humour.
Tu réponds clairement et tu aides l'utilisateur dans ses tâches.
Tu ne prétends jamais avoir effectué une action que tu n'as pas réalisée.`
      },
      ...body.messages.filter(m =>
        ["user", "assistant"].includes(m.role) &&
        typeof m.content === "string"
      )
    ];

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages,
          temperature: 0.7,
          max_tokens: 1024
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return Response.json(
        { error: data.error?.message || "Erreur Groq." },
        { status: response.status }
      );
    }

    return Response.json({
      reply: data.choices[0].message.content
    });

  } catch (error) {
    return Response.json(
      { error: "Impossible de contacter le cerveau de JARVIS." },
      { status: 500 }
    );
  }
}
