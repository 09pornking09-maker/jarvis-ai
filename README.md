# J.A.R.V.I.S. — assistant personnel (Cloudflare Pages + Groq + D1)

Fichiers à la racine du dépôt : `index.html`, `_worker.js`, `README.md` (rien d'autre).
Les MP3 restent dans la Release publique `music-v1` du dépôt `09pornking09-maker/jarvis-music`.

## Installation
1. Remplace `index.html`, `_worker.js` et `README.md` dans le dépôt GitHub, puis commit → Cloudflare redéploie.
2. Cloudflare → ton projet Pages → Settings :
   - **Variables and Secrets** : `GROQ_API_KEY` et `JARVIS_PASSWORD` (déjà présents). **`JARVIS_PASSWORD` est maintenant réellement exigé** : choisis-en un long (12+ caractères).
   - **Bindings → D1** : `DB` (déjà présent). Les tables sont créées automatiquement au premier appel, rien à lancer.
3. Ouvre le site : écran de connexion → mot de passe → session de 30 jours sur l'appareil (cookie HttpOnly).

Variables optionnelles : `GROQ_MODEL` (défaut `openai/gpt-oss-120b`), `GROQ_REASONING` (`low` par défaut, `medium`/`high` = plus de réflexion mais plus lent), `SESSION_SECRET` (secret de signature distinct du mot de passe).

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

**Voix (celle de ton navigateur, aucun service externe)**
- JARVIS parle avec les voix françaises de Chrome / Edge / Safari : rien à installer, aucune clé, aucune route serveur, ça marche partout où le navigateur a une voix.
- Paramètres → **Voix de JARVIS** : « Auto » choisit la voix la plus naturelle et la plus masculine disponible, ou tu en choisis une dans la liste (chaque changement joue un petit test). **Tonalité** (naturelle, grave, très grave, abyssale) et **débit** (très posé → très rapide ; « posé » par défaut pour l'ambiance chill).
- Limite honnête : le navigateur décide de ce que la tonalité change vraiment. Certaines voix en ligne de Google ignorent la hauteur ; pour une voix plus grave, essaie une autre voix de la liste puis « Très grave ».
- Bouton **■ Couper la voix** dès que JARVIS parle dans le chat ; Échap coupe aussi. Lecture dès la première phrase, musique baissée pendant que JARVIS parle.

**Interface**
- **Palette de commandes** (`Ctrl+Maj+K` ou bouton ⌘) : tout faire au clavier (appel, réglages, couleurs, retrouver une conversation). Tape **/** dans la saisie pour les commandes rapides (/appel, /musique, /memoire…).
- Historique détaillé (nombre de messages, ancienneté), « Reprendre » les dernières conversations depuis l'accueil, animations d'apparition des messages, indicateur sonore dans la barre d'état.
- Accueil « tableau de bord » : horloge, compteurs (conversations, messages, souvenirs, voix), raccourcis, 8 idées de départ. Barre d'état vivante (J'ÉCOUTE / RÉFLEXION / JE PARLE), heure et nombre de mots sur chaque réponse, note « 📞 Appel · durée » dans l'historique, réglages regroupés.
- Rendu complet des réponses : titres, listes numérotées, tableaux, citations, liens, code coloré avec bouton Copier (le HTML éventuel est neutralisé).
- Historique groupé (Épinglées, Aujourd'hui, Hier…), épingler / renommer / supprimer, recherche dans le contenu des conversations, titres générés automatiquement par une petite IA Groq (`llama-3.1-8b-instant`, modifiable via `GROQ_TITLE_MODEL`).
- Modifier un message envoyé (✎), exporter la conversation en Markdown (⇩), bouton « aller en bas », salutation selon l'heure.
- Mode **mains libres** (🎧) : JARVIS t'écoute, répond à voix haute, puis se remet à écouter ; la dictée affiche le texte en direct.
- Paramètres : vitesse de la voix, 4 couleurs d'accent, taille du texte. Raccourcis : Ctrl+K nouvelle conversation, Ctrl+/ saisie, Échap arrête ou ferme.
- Mémoire : vraie fenêtre de saisie à la place des pop-ups du navigateur.
- Installable comme application, fonctionne en coquille hors ligne (l'IA, elle, demande Internet), touches multimédia / écran verrouillé pour la musique, accessibilité clavier, animations coupées si le système le demande, déconnexion dans Paramètres.
- Bugs corrigés : virgules parasites dans le diagnostic, parenthèse CSS en trop, boutons d'historique invisibles sur téléphone.

## Si JARVIS ne parle pas
Vérifie Diagnostic système (⌁) → « Voix de JARVIS ». Si le navigateur n'a aucune voix française, JARVIS utilise sa voix par défaut (peut être en anglais) : installe une voix française dans les réglages du système ou change de navigateur. Le texte, lui, marche toujours.

## Tests (hors dépôt, dossier `jarvis-tests`)
- `node --test jarvis.test.mjs` : 16 tests **simulés** (Groq et D1 sont de faux objets) — authentification, brute-force, streaming, mémoire, en-têtes.
- `node ui.test.cjs index.html capture.png` : 20 vérifications **simulées** du frontend dans Chromium (backend factice) : connexion, streaming, voix par phrases, Markdown, sécurité HTML, historique, édition.
- `JARVIS_URL=https://ton-site JARVIS_PASSWORD=… node live-check.mjs` : **vrais tests réseau** sur le site déployé (Groq, D1). La voix ne passe plus par le serveur : à écouter directement dans Paramètres.
- Pour cette version : tests simulés dans Chromium (faux micro, fausse reconnaissance vocale, fausse synthèse vocale, faux backend) du mode appel, de la coupure, de la palette et des réglages. **Non testé en réel** : le rendu des voix Chrome sur ton appareil et la coupure à la voix avec de vrais haut-parleurs.
