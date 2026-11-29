# JARVIS — version simplifiée Cloudflare Pages

Tous les fichiers du projet sont à la racine du dépôt. Il n'y a plus de dossier `functions/` ni de sous-dossier `api/`. Les routes API sont regroupées dans `_worker.js`.

## Fichiers
- `index.html` : interface JARVIS.
- `_worker.js` : serveur Cloudflare unique (connexion, chat Groq, mémoire D1 et voix Henri).
- `README.md` : ce guide.

## Configuration Cloudflare Pages
Conserver le projet Pages existant, connecté à GitHub. Garder le dossier de sortie `.` et aucun build command. Le fichier `_worker.js` doit se trouver à la racine du dossier publié. Le mode avancé Pages est activé automatiquement par ce fichier.

Conserver les secrets/variables existants :
- `JARVIS_PASSWORD` (secret)
- `GROQ_API_KEY` (secret)
- `DB` (binding D1 vers la base `jarvis-memory`)

Aucune nouvelle clé ni migration SQL n'est nécessaire. La table `memories` existante est réutilisée.

## Voix Henri
JARVIS demande l'audio à un service communautaire compatible Edge TTS, avec la voix `fr-FR-HenriNeural`. Aucun compte ou clé API n'est requis dans cette intégration. Le service est externe et non officiel : il peut être lent ou indisponible. Le chat texte reste fonctionnel si la voix échoue. Le texte de la réponse est transmis au service pour la synthèse.

## Déploiement
Remplacer les anciens fichiers du dépôt par le contenu de cette archive. À la racine, il doit rester uniquement `index.html`, `_worker.js` et `README.md` (plus les fichiers cachés éventuels propres à GitHub). Supprimer l'ancien dossier `functions/` et le fichier parasite `gdohjgkegj`. Commit puis attendre le déploiement Cloudflare.
