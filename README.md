# J.A.R.V.I.S. — assistant personnel (Cloudflare Pages + Groq + D1)

Fichiers à la racine du dépôt : `index.html`, `_worker.js`, `README.md` (rien d'autre).
Les MP3 restent dans la Release publique `music-v1` du dépôt `09pornking09-maker/jarvis-music`.

## Installation
1. Remplace `index.html`, `_worker.js` et `README.md` dans le dépôt GitHub, puis commit → Cloudflare redéploie.
2. Cloudflare → ton projet Pages → Settings :
   - **Variables and Secrets** : `GROQ_API_KEY` et `JARVIS_PASSWORD` (déjà présents). **`JARVIS_PASSWORD` est maintenant réellement exigé** : choisis-en un long (12+ caractères).
   - **Bindings → D1** : `DB` (déjà présent). Les tables sont créées automatiquement au premier appel, rien à lancer.
3. Ouvre le site : écran de connexion → mot de passe → session de 30 jours sur l'appareil (cookie HttpOnly).

Variables optionnelles : `GROQ_MODEL` (défaut `openai/gpt-oss-120b`), `GROQ_REASONING` (`low` par défaut, `medium`/`high` = plus de réflexion mais plus lent), `SESSION_SECRET` (secret de signature distinct du mot de passe), `EDGE_TTS_CHROMIUM`, `EDGE_TTS_TIMEOUT_MS`.

## Ce qui a changé
**Sécurité**
- Avant, `JARVIS_PASSWORD` n'était vérifié nulle part : toute personne connaissant l'URL pouvait utiliser ta clé Groq et lire/effacer ta mémoire. Maintenant `/api/chat`, `/api/memory` et `/api/tts` exigent une session signée (HMAC‑SHA256, cookie `HttpOnly; Secure; SameSite=Strict`).
- Anti brute-force : 8 mauvais mots de passe par IP et par 15 min → blocage (compteur dans D1).
- En-têtes de sécurité (CSP, anti-iframe, nosniff), contrôle d'origine, rôle `system` envoyé par le navigateur ignoré, taille des messages limitée.

**Chat**
- Réponses en streaming (le texte s'écrit en direct) et bouton ■ pour arrêter.
- JARVIS connaît la date et l'heure (Paris) ; si la voix est activée, il répond plus court et plus oral.
- Si la mémoire (D1) a un souci, le chat continue de marcher. Mémoire : « retiens que… », « rappelle-toi que… ».

**Voix**
- Bug corrigé : une réponse de plus de 1200 caractères était refusée par le serveur et basculait sur la voix du navigateur. La lecture est maintenant découpée en phrases.
- Lecture dès la première phrase pendant que le reste s'écrit, phrase suivante préchargée (pas de coupure), repli automatique sur la voix du navigateur si Henri échoue, musique baissée pendant que JARVIS parle.

**Interface**
- Rendu complet des réponses : titres, listes numérotées, tableaux, citations, liens, code coloré avec bouton Copier (le HTML éventuel est neutralisé).
- Historique groupé (Épinglées, Aujourd'hui, Hier…), épingler / renommer / supprimer, recherche dans le contenu des conversations, titres générés automatiquement par une petite IA Groq (`llama-3.1-8b-instant`, modifiable via `GROQ_TITLE_MODEL`).
- Modifier un message envoyé (✎), exporter la conversation en Markdown (⇩), bouton « aller en bas », salutation selon l'heure.
- Mode **mains libres** (🎧) : JARVIS t'écoute, répond à voix haute, puis se remet à écouter ; la dictée affiche le texte en direct.
- Paramètres : vitesse de la voix, 4 couleurs d'accent, taille du texte. Raccourcis : Ctrl+K nouvelle conversation, Ctrl+/ saisie, Échap arrête ou ferme.
- Mémoire : vraie fenêtre de saisie à la place des pop-ups du navigateur.
- Installable comme application, fonctionne en coquille hors ligne (l'IA, elle, demande Internet), touches multimédia / écran verrouillé pour la musique, accessibilité clavier, animations coupées si le système le demande, déconnexion dans Paramètres.
- Bugs corrigés : virgules parasites dans le diagnostic, parenthèse CSS en trop, boutons d'historique invisibles sur téléphone.

## Si Henri ne répond plus
La voix utilise le service « Lecture à voix haute » d'Edge, **non documenté officiellement** : Microsoft peut changer son protocole. Ouvre Diagnostic système (⌁) ou `https://TON-SITE/api/tts` une fois connecté : `trace.attempts[].status` donne le code renvoyé (403 = jeton/protocole refusé, 429 = trop de requêtes). Pendant ce temps le texte et la voix du navigateur continuent de fonctionner. Une panne durable demande une mise à jour de `EDGE_TTS`/du jeton dans `_worker.js`.

## Tests (hors dépôt, dossier `jarvis-tests`)
- `node --test jarvis.test.mjs` : 16 tests **simulés** (Groq et D1 sont de faux objets) — authentification, brute-force, streaming, mémoire, en-têtes.
- `node ui.test.cjs index.html capture.png` : 20 vérifications **simulées** du frontend dans Chromium (backend factice) : connexion, streaming, voix par phrases, Markdown, sécurité HTML, historique, édition.
- `JARVIS_URL=https://ton-site JARVIS_PASSWORD=… node live-check.mjs` : **vrais tests réseau** sur le site déployé (Groq, D1, voix Henri). Seul celui-ci prouve que la voix et l'IA fonctionnent réellement.
