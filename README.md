# JARVIS — Cloudflare Pages (mode Worker avancé)

Tous les fichiers sont à la racine du dépôt : `index.html`, `_worker.js`, `README.md`. Pas de dossier `functions/`, pas de build.

## Fichiers
- `index.html` : interface JARVIS (chat, micro, voix, mémoire).
- `_worker.js` : serveur unique (connexion, chat Groq, mémoire D1, voix Henri).
- `README.md` : ce guide.

## Configuration Cloudflare Pages
**Rien de nouveau n'est obligatoire.** Les réglages existants suffisent :
- Dossier de sortie `.`, aucune commande de build.
- Secrets : `JARVIS_PASSWORD`, `GROQ_API_KEY`.
- Binding D1 : `DB` (base `jarvis-memory`, table `memories` existante).

Variables **optionnelles** (Settings > Variables and Secrets, type « Texte ») :

| Variable | Quand l'utiliser | Exemple |
|---|---|---|
| `EDGE_TTS_CHROMIUM` | Henri répond HTTP 403 : Microsoft a relevé la version Edge exigée | `155.0.4283.45` |
| `EDGE_TTS_TIMEOUT_MS` | Voix trop lente et coupée par le délai (défaut 15000) | `25000` |

Date de compatibilité Pages : aucun changement requis. Depuis le 2026-03-17, Cloudflare livre les trames WebSocket binaires en `Blob` ; le Worker demande des `ArrayBuffer` **et** sait lire les deux formats.

## Routes API
| Route | Méthode | Rôle |
|---|---|---|
| `/api/health` | GET | état du service (public) |
| `/api/login` | POST | connexion par mot de passe, cookie HttpOnly 7 jours |
| `/api/chat` | POST | conversation Groq `openai/gpt-oss-120b` + souvenirs D1 |
| `/api/memory` | GET / POST / DELETE | lire, ajouter, supprimer des souvenirs |
| `/api/tts` | POST | texte → MP3 voix Henri (connecté uniquement) |
| `/api/tts` | GET | diagnostic de la voix Henri avec trace détaillée (connecté uniquement) |

## Voix : trois niveaux
Le texte s'affiche toujours, quoi qu'il arrive.

1. **Henri (`fr-FR-HenriNeural`)** : le Worker ouvre une WebSocket sortante (`fetch` + `Upgrade: websocket`) vers le service « Lecture à voix haute » de Microsoft Edge. Aucune clé, aucun compte, aucune carte bancaire, aucun intermédiaire ; rien n'est exposé au navigateur. Les réponses longues sont découpées par phrases (1er morceau court pour démarrer vite), puis lues **bout à bout sans silence** grâce à Web Audio.
2. **Voix du navigateur** (repli automatique) : meilleure voix française masculine installée (Henri/Paul/Thomas…). Sans voix masculine identifiée, la hauteur est abaissée (sur Chromebook, la voix système est souvent féminine). Après un échec, JARVIS reste sur ce repli 1 minute avant de réessayer Henri. Le libellé en haut du chat indique la voix utilisée.
3. **Texte seul** si aucune voix n'est possible.

## Ce qui est démontré, et ce qui ne l'est pas
- **Démontré par des tests** (voir l'archive de tests) : logique du Worker, routes, format des trames, lecture `Blob`/`ArrayBuffer`, ordre des trames, correction d'horloge, replis, lecture sans coupure dans Chromium. Ces tests utilisent un **émulateur local** du service Microsoft, pas le vrai.
- **Non démontré depuis l'environnement de développement** : que Microsoft accepte les connexions venant des adresses de Cloudflare, et que l'envoi des en-têtes `Origin`, `Cookie` et `User-Agent` personnalisés est honoré par le runtime Workers (la documentation Cloudflare ne le précise pas).
- **Le seul vrai test est le tien** : après déploiement, connecte-toi puis ouvre `https://TON-SITE.pages.dev/api/tts`.
  - `{"ok":true, ...}` : Henri fonctionne depuis Cloudflare.
  - `{"ok":false, "error":..., "status":...}` : Henri est indisponible ; la `trace` indique à quelle étape (handshake, trames reçues, type binaire). Le repli navigateur prend le relais.
- Ce service Microsoft **n'est pas une API officielle documentée** : pas de garantie ni de quota publié, protocole déjà modifié par le passé. Usage personnel léger uniquement. Le texte lu est transmis à Microsoft.
- Limites Cloudflare (plan gratuit) : 10 ms de CPU par requête (l'attente réseau ne compte pas), 50 sous-requêtes ; JARVIS en utilise au plus 3 par synthèse. Le CPU réel sur workerd n'a pas pu être mesuré ; les morceaux courts côté interface limitent le risque.

## Si Henri ne répond plus
1. Ouvre `/api/tts` : si `status` vaut 403, mets à jour `EDGE_TTS_CHROMIUM` (version Edge stable actuelle, visible sur `edge://version`), puis redéploie. Le code tente déjà une correction d'horloge et l'ancien format de version avant d'abandonner.
2. Si `error` mentionne une connexion refusée dès la 1re tentative (`attempts` vide ou statut ≠ 403), Cloudflare ou Microsoft bloque la connexion : le repli navigateur reste actif.

## Déploiement
Remplacer les fichiers du dépôt par ceux de l'archive (uniquement `index.html`, `_worker.js`, `README.md` à la racine, plus les fichiers cachés propres à GitHub). Supprimer l'ancien dossier `functions/` et le fichier parasite `gdohjgkegj` s'ils existent. Commit, attendre le déploiement, tester `/api/tts`.
