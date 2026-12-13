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

**Interface (design « Aurore », entièrement refait)**
- Fond **clair et vivant** (aurore animée, grain, halo qui suit le curseur) ou mode **Nuit** ; menu en **tiroir** (☰), bulles de verre, saisie en pilule avec bordure lumineuse.
- **Paramètres en 5 onglets** :
  - *Apparence* : 8 looks prêts à l'emploi (Aurore, Néon nuit, Papier, Océan, Lave, Sakura, Forêt, Terminal), 9 palettes, thème Auto/Jour/Nuit, fond (aurore, dégradé, étoiles, grille, uni), style de l'orbe (sphère, anneaux, particules), police, taille du texte, bulles, coins, largeur, densité, effet verre, effets lumineux, animations.
  - *Accueil et chat* : ton prénom (salutation personnalisée), heure, bilan, idées de départ, pastille JARVIS, heures, note du bas, touche Entrée / Ctrl+Entrée.
  - *JARVIS* : personnalité (chill, pro, drôle, ultra concis, coach, prof), longueur des réponses, tutoiement/vouvoiement, **humour** (par défaut : humour noir ; les blagues demandées sont écrites dans `index.html`, liste `BLAGUES`, sans appel à Groq). Ces choix sont envoyés au serveur (champ `style`, filtré côté Worker, jamais de texte libre sauf le prénom nettoyé).
  - *Voix et appel* : voix (♂ = masculine, choisie par défaut), tonalité, débit, test, coupure à la voix, sous-titres.
  - *Données* : exports, export/import des réglages, remise à zéro, raccourcis, déconnexion.
- Accueil : salutation selon l'heure, un grand **orbe vivant** qui suit ton curseur, pulse quand JARVIS parle et sert de bouton d'appel, une phrase de bilan (conversations, messages, souvenirs, voix), des idées de départ en pastilles.
- Mode appel plein écran avec l'orbe qui change de couleur selon l'état, sous-titres en grand, boutons micro, couper, sous-titres, raccrocher.
- **Palette de commandes** (`Ctrl+Maj+K` ou bouton ⌘) et commandes rapides en tapant **/** dans la saisie (/appel, /musique, /memoire…).
- Historique détaillé (nombre de messages, ancienneté), heure et nombre de mots sur chaque réponse, note « 📞 Appel · durée » dans la conversation.

## Si JARVIS ne parle pas
Vérifie Diagnostic système (⌁) → « Voix de JARVIS ». Si le navigateur n'a aucune voix française, JARVIS utilise sa voix par défaut (peut être en anglais) : installe une voix française dans les réglages du système ou change de navigateur. Le texte, lui, marche toujours.

## Tests (hors dépôt, dossier `jarvis-tests`)
- `node --test jarvis.test.mjs` : 16 tests **simulés** (Groq et D1 sont de faux objets) — authentification, brute-force, streaming, mémoire, en-têtes.
- `node ui.test.cjs index.html capture.png` : 20 vérifications **simulées** du frontend dans Chromium (backend factice) : connexion, streaming, voix par phrases, Markdown, sécurité HTML, historique, édition.
- `JARVIS_URL=https://ton-site JARVIS_PASSWORD=… node live-check.mjs` : **vrais tests réseau** sur le site déployé (Groq, D1). La voix ne passe plus par le serveur : à écouter directement dans Paramètres.
- Pour cette version : tests simulés dans Chromium (faux micro, fausse reconnaissance vocale, fausse synthèse vocale, faux backend) du mode appel, de la coupure, de la palette et des réglages. **Non testé en réel** : le rendu des voix Chrome sur ton appareil et la coupure à la voix avec de vrais haut-parleurs.

## Comptes
Bouton « Créer un compte » sur l'écran de connexion, nombre illimité, mémoire et conversations séparées. Le propriétaire laisse le nom vide et utilise `JARVIS_PASSWORD`. Aucun blocage après des essais ratés (1 s d'attente). Variable `SIGNUP=off` pour fermer les inscriptions.
