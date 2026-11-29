# JARVIS — Cloudflare Pages (mode Worker avancé)

Tous les fichiers sont à la racine du dépôt : `index.html`, `_worker.js`, `README.md`. Pas de dossier `functions/`, pas de build.

## Fichiers
- `index.html` : interface JARVIS (chat, micro, voix, mémoire).
- `_worker.js` : serveur unique (connexion, chat Groq, mémoire D1, voix du navigateur).
- `README.md` : ce guide.

## Configuration Cloudflare Pages
**Rien de nouveau n'est obligatoire.** Les réglages existants suffisent :
- Dossier de sortie `.`, aucune commande de build.
- Secrets : `JARVIS_PASSWORD`, `GROQ_API_KEY`.
- Binding D1 : `DB` (base `jarvis-memory`, table `memories` existante).

Aucune configuration vocale supplémentaire n'est nécessaire : la synthèse vocale est fournie par le navigateur.

## Routes API
| Route | Méthode | Rôle |
|---|---|---|
| `/api/health` | GET | état du service (public) |
| `/api/login` | POST | connexion par mot de passe, cookie HttpOnly 7 jours |
| `/api/chat` | POST | conversation Groq `openai/gpt-oss-120b` + souvenirs D1 |
| `/api/memory` | GET / POST / DELETE | lire, ajouter, supprimer des souvenirs |

## Voix
JARVIS utilise directement la synthèse vocale du navigateur. Il privilégie la voix française n°16 choisie par l'utilisateur (`fr-FR x-frb-network`), avec repli sur une autre voix française disponible si elle manque. Vitesse de base `1.12`, hauteur normale `1.0`. Le découpage respecte les phrases et la ponctuation ; le débit varie très légèrement (environ `1.10` à `1.14`) pour un rendu moins monotone, sans changer le timbre. Le navigateur ne contacte plus le service Henri et aucun message « Henri indisponible » n'est affiché.

## Fonctionnement vocal
- Aucun appel à `/api/tts` n'est effectué depuis l'interface.
- La voix française n°16 choisie pendant le test (`fr-FR x-frb-network`) est prioritaire.
- Vitesse `1.12`, hauteur `1.0` (normale).
- Si cette voix n'est pas disponible, JARVIS choisit une autre voix française installée.
- Le texte de la réponse reste affiché même si la synthèse vocale du navigateur échoue.

## Déploiement
Remplacer les fichiers du dépôt par ceux de l'archive (uniquement `index.html`, `_worker.js`, `README.md` à la racine, plus les fichiers cachés propres à GitHub). Supprimer l'ancien dossier `functions/` et le fichier parasite `gdohjgkegj` s'ils existent. Commit, attendre le déploiement, tester `/api/tts`.
