# JARVIS — Gemini-inspired interface (no password)

Cette version reprend le Worker et les fonctionnalités vocales de la version V4 fournie, avec une interface plus proche d'un assistant IA moderne : sidebar, accueil, suggestions, barre de saisie dégradée, fond lumineux subtil et responsive.

## Déploiement
1. Remplace `index.html`, `_worker.js` et les fichiers de ton dépôt Cloudflare par ceux de cette archive.
2. Conserve les bindings et variables Cloudflare nécessaires : `GROQ_API_KEY`, le binding D1 `DB`, et les secrets/variables vocaux éventuels comme `EDGE_TTS_CHROMIUM`.
3. Déploie.

## Important : accès sans mot de passe
L'authentification a été supprimée du frontend et du Worker. **Si ton site Cloudflare est public, n'importe qui qui trouve son URL peut utiliser le chat, la mémoire et le service vocal.** Cela peut entraîner une consommation de quota ou de coûts. Pour un usage personnel, protège idéalement le site par Cloudflare Access ou une autre restriction au niveau du site, sans remettre le formulaire de mot de passe dans JARVIS.

La voix Henri Neural et le repli sur la voix française du navigateur, la reconnaissance micro, le chat et la mémoire sont conservés.
