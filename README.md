# JARVIS — assistant personnel

Site statique et Cloudflare Pages Functions. Les secrets restent côté serveur.

## Fonctions ajoutées
- Réponses vocales en français (SpeechSynthesis du navigateur).
- Dictée vocale (Web Speech API, selon le navigateur et les permissions).
- Activation/désactivation de la voix et arrêt immédiat.
- Mémorisation manuelle avec le bouton « Mémoriser ».
- Mémorisation automatique uniquement lorsque l'utilisateur écrit explicitement « souviens-toi que… », « retiens que… », « mémorise que… » ou « n'oublie pas que… ».
- Les nouveaux échanges ordinaires ne sont plus enregistrés dans la table des souvenirs.

## Déploiement
Remplacer les fichiers du dépôt GitHub par ceux de cette archive en conservant la structure :
- `index.html`
- `functions/api/login.js`
- `functions/api/chat.js`
- `functions/api/memory.js`

Conserver dans Cloudflare les variables/secrets existants : `JARVIS_PASSWORD`, `GROQ_API_KEY` et le binding D1 `DB`.

Aucune migration D1 n'est nécessaire : la table `memories` existante est réutilisée.

La dictée vocale dépend de la prise en charge du navigateur. Sur certains navigateurs, elle nécessite une connexion internet et l'autorisation du microphone.


## Voix de JARVIS
La synthèse vocale utilise la voix française masculine `fr-FR-HenriNeural` via un endpoint communautaire compatible Edge TTS. Aucun compte, clé API, carte bancaire ou installation locale n'est requis pour cette intégration. Le texte de la réponse est transmis à ce service externe pour générer l'audio. Ce service n'est pas une API officielle Microsoft et peut évoluer ou devenir indisponible ; dans ce cas, le chat texte continue de fonctionner.
