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

**Appel vocal (nouveau)**
- Bouton **📞 Appeler** (barre du haut, zone de saisie, accueil) : conversation parlée continue, comme ChatGPT ou Gemini. Tu parles, JARVIS répond à voix haute, puis se remet à t'écouter tout seul.
- **Tu peux le couper** : en touchant le grand cercle ou le bouton ■ (ou **Espace**), ou simplement en te mettant à parler. L'appel garde en mémoire uniquement ce qui a vraiment été dit avant la coupure.
- Orbe animée selon l'état (j'écoute / je réfléchis / je parle), sous-titres, micro coupable (**M**), durée d'appel, « au revoir » ou « raccroche » pour terminer, **Échap** pour raccrocher. L'écran reste allumé pendant l'appel.
- En appel, JARVIS adopte un ton chill, tutoie, répond en 1 à 3 phrases sans listes ni symboles. Si tu utilises des haut-parleurs, mets Paramètres → « Couper JARVIS à la voix » sur **Prudente** (le casque est le plus fiable) ; le toucher et Espace coupent toujours.
- Nécessite Chrome ou Edge (reconnaissance vocale du navigateur) et l'autorisation du micro.

**Voix**
- Nouvelle voix par défaut : **Rémy** (`fr-FR-RemyMultilingualNeural`), plus grave et plus naturelle ; repli automatique sur **Henri** si le service refuse Rémy, puis sur la voix du navigateur. Réglages : voix, tonalité (naturelle / grave / très grave), débit (posé par défaut).
- Bouton **■ Couper la voix** visible dès que JARVIS parle dans le chat ; Échap coupe aussi.
- Lecture dès la première phrase (coupée plus tôt à la virgule si elle est longue), phrase suivante préchargée, musique baissée pendant que JARVIS parle.

**Interface**
- Accueil « tableau de bord » : horloge, compteurs (conversations, messages, souvenirs, voix), raccourcis, 8 idées de départ. Barre d'état vivante (J'ÉCOUTE / RÉFLEXION / JE PARLE), heure et nombre de mots sur chaque réponse, note « 📞 Appel · durée » dans l'historique, réglages regroupés.
- Rendu complet des réponses : titres, listes numérotées, tableaux, citations, liens, code coloré avec bouton Copier (le HTML éventuel est neutralisé).
- Historique groupé (Épinglées, Aujourd'hui, Hier…), épingler / renommer / supprimer, recherche dans le contenu des conversations, titres générés automatiquement par une petite IA Groq (`llama-3.1-8b-instant`, modifiable via `GROQ_TITLE_MODEL`).
- Modifier un message envoyé (✎), exporter la conversation en Markdown (⇩), bouton « aller en bas », salutation selon l'heure.
- Mode **mains libres** (🎧) : JARVIS t'écoute, répond à voix haute, puis se remet à écouter ; la dictée affiche le texte en direct.
- Paramètres : vitesse de la voix, 4 couleurs d'accent, taille du texte. Raccourcis : Ctrl+K nouvelle conversation, Ctrl+/ saisie, Échap arrête ou ferme.
- Mémoire : vraie fenêtre de saisie à la place des pop-ups du navigateur.
- Installable comme application, fonctionne en coquille hors ligne (l'IA, elle, demande Internet), touches multimédia / écran verrouillé pour la musique, accessibilité clavier, animations coupées si le système le demande, déconnexion dans Paramètres.
- Bugs corrigés : virgules parasites dans le diagnostic, parenthèse CSS en trop, boutons d'historique invisibles sur téléphone.

## Si la voix ne répond plus
La voix (Rémy, ou Henri en repli) utilise le service « Lecture à voix haute » d'Edge, **non documenté officiellement** : Microsoft peut changer son protocole. Ouvre Diagnostic système (⌁) ou `https://TON-SITE/api/tts` une fois connecté : `trace.attempts[].status` donne le code renvoyé (403 = jeton/protocole refusé, 429 = trop de requêtes). Pendant ce temps le texte et la voix du navigateur continuent de fonctionner. Une panne durable demande une mise à jour de `EDGE_TTS`/du jeton dans `_worker.js`.

## Tests (hors dépôt, dossier `jarvis-tests`)
- `node --test jarvis.test.mjs` : 16 tests **simulés** (Groq et D1 sont de faux objets) — authentification, brute-force, streaming, mémoire, en-têtes.
- `node ui.test.cjs index.html capture.png` : 20 vérifications **simulées** du frontend dans Chromium (backend factice) : connexion, streaming, voix par phrases, Markdown, sécurité HTML, historique, édition.
- `JARVIS_URL=https://ton-site JARVIS_PASSWORD=… node live-check.mjs` : **vrais tests réseau** sur le site déployé (Groq, D1, voix). Seul celui-ci prouve que la voix et l'IA fonctionnent réellement.
- Pour cette version : tests simulés dans Chromium (faux micro, fausse reconnaissance vocale, faux backend) du mode appel, de la coupure et des réglages, et test simulé du Worker (choix de la voix, repli Rémy → Henri). **Non testé en réel** : la voix Rémy sur le vrai service Edge et la coupure à la voix avec de vrais haut-parleurs.
