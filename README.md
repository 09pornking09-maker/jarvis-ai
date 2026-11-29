# JARVIS — Interface Aurora

Refonte complète de l'interface utilisateur, basée sur le projet JARVIS fourni.

## Déploiement
1. Remplacer les fichiers de ton dépôt GitHub par ceux de cette archive.
2. Conserver les variables d'environnement et paramètres Cloudflare déjà configurés.
3. Commit / push, puis attendre le déploiement Cloudflare.

`index.html` contient la nouvelle interface et conserve les appels API préexistants.
`_worker.js` est conservé depuis le projet original : ne le supprime pas.

## Fonctions conservées côté interface
- Authentification via `/api/login`
- Conversation via `/api/chat`
- Mémoire via `/api/memory`
- Voix navigateur et endpoint TTS via `/api/tts`
- Micro navigateur (SpeechRecognition si disponible)

Le panneau d'historique est une présentation de session : la conversation reste gérée par le contexte en mémoire de la page, et n'est pas ajoutée à un stockage persistant.
