# JARVIS — Interface Gemini / édition fonctionnelle

## Inclus
- Interface inspirée des assistants IA modernes, avec sidebar et conversations.
- Historique local des conversations (stocké dans le navigateur), recherche, suppression et export JSON.
- Affichage des réponses avec Markdown, blocs de code et boutons copier / lire.
- Panneau mémoire : afficher, ajouter et supprimer des souvenirs via `/api/memory`.
- Paramètres : voix, lecture automatique, test micro, test voix, diagnostic des endpoints et export/suppression d'historique.
- Henri Neural via `/api/tts`, puis voix française de secours du navigateur si l'endpoint ne répond pas.
- Worker Cloudflare sans écran ni vérification de mot de passe.

## Déploiement
Remplace `index.html`, `_worker.js` et `README.md` dans ton dépôt, puis déploie Cloudflare Pages/Workers.
Le Worker nécessite toujours le secret `GROQ_API_KEY` et le binding D1 `DB` (table `memories`).

## Important : site ouvert
L'authentification a été retirée. Les routes conversation, mémoire et voix sont donc accessibles aux visiteurs de ton site. Si tu veux garder l'interface sans login mais éviter que des inconnus consomment ton quota, protège le domaine avec Cloudflare Access ou ajoute des limites côté Worker.
