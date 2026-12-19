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

## Comptes et profil
Bouton « Créer un compte » sur l'écran de connexion. L'inscription se fait en **5 étapes** (chaque étape de profil est passable) : compte, **Toi** (prénom, nom, surnom, anniversaire, ville, pays, adresse), **Ton quotidien** (fuseau, métier, études, jours travaillés, réveil, coucher), **Tes goûts** (centres d'intérêt, musique, sport, régime), **Mails et agenda** (adresse mail, ton des mails, signature, durée par défaut d'un rendez-vous, notes libres). Tout reste modifiable dans **Mon espace → Profil**. JARVIS utilise ce profil dans ses réponses (prénom, ville, rythme de vie…). Mémoire, conversations, agenda et tâches sont **séparés par compte**. Le propriétaire laisse le nom vide et utilise `JARVIS_PASSWORD`.
Aucun blocage après des essais ratés (1 s d'attente seulement). **Les inscriptions sont ouvertes à tous** : un inconnu qui trouve l'URL peut créer un compte et consommer ta clé Groq. Mets la variable `SIGNUP=off` pour les fermer quand tes comptes sont créés.

## Mon espace : agenda, tâches, mails
Bouton **Mon espace** (barre du haut), ou `/agenda`, `/taches`, `/mails`, `/profil`, ou la palette de commandes. Onglets Agenda, Tâches, Mails, Profil, Connexions.
- **Agenda et tâches locaux** : marchent tout de suite, sans configuration (tables D1 `events`, `tasks`, `profiles` créées automatiquement). Export `.ics` de l'agenda dans Connexions.
- **JARVIS les gère en discutant** : « mets un dentiste jeudi à 15 h », « qu'est-ce que j'ai demain ? », « ajoute acheter du lait à ma liste », « décale ma réunion à 17 h », « supprime… ». Les actions apparaissent en pastilles sous sa réponse (appel de fonctions Groq, 8 actions max par message).
- **Mails (Gmail) et Google Agenda** : demandent la connexion à ton compte Google (guide ci-dessous). Ensuite JARVIS peut lister et lire tes mails, résumer, et **rédiger des brouillons**. **Aucun mail n'est jamais envoyé automatiquement** : le brouillon s'affiche en carte dans le chat avec Envoyer / Modifier / Jeter, et seul ton clic sur Envoyer l'expédie. Le contenu des mails et des événements est traité comme de la donnée, pas comme des instructions (protection contre les mails piégés).
- Sans Google, les outils mails n'existent pas pour JARVIS et l'agenda reste local.

### Guide : connecter Gmail et Google Agenda (gratuit)
1. https://console.cloud.google.com → nouveau projet.
2. « API et services » → **Bibliothèque** → active **Gmail API** et **Google Calendar API**.
3. **Écran de consentement OAuth** → type *Externe* → renseigne le nom et ton mail → ajoute les portées `gmail.readonly`, `gmail.send`, `calendar.events` → ajoute-toi en utilisateur de test → puis **« Publier l'application » (En production)**. Sinon Google invalide la connexion au bout de 7 jours. L'écran « application non validée » apparaîtra : c'est normal pour un usage perso, « Paramètres avancés → Continuer ».
4. **Identifiants** → Créer des identifiants → **ID client OAuth**, type *Application Web*, URI de redirection autorisé : `https://TON-SITE.pages.dev/api/google/callback` (ton vrai domaine).
5. Cloudflare → Settings → Variables and Secrets : ajoute `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` (en secret), redéploie.
6. Dans le site : Mon espace → Connexions → **Connecter Google**.
Le jeton de rafraîchissement est stocké chiffré (AES-GCM) dans D1 ; « Déconnecter » le révoque.

## Nouvelle interface (v10) : tableau de bord
Sur écran large (≥ 1180 px), l'interface a **trois colonnes** : les conversations à gauche, le chat au centre, et un **tableau de bord** à droite (bouton ◫ en haut pour l'afficher ou le masquer, ou Paramètres → Apparence → Tableau de bord). Sur téléphone et petit écran, le tableau de bord est une feuille qui monte du bas (bouton ◫). L'accueil est un écran de lancement avec 8 tuiles d'idées et l'orbe d'appel.
Widgets (une couleur par fonction) :
- **Météo** : température, ressenti, vent, humidité, coucher du soleil, 5 jours (Open-Meteo, gratuit, sans clé). Elle utilise ta position partagée, sinon la ville de ton profil.
- **Agenda** : aujourd'hui et demain. **Tâches** : coche pour terminer. **Notes rapides** : ajout, épingle, suppression.
- **Minuteurs** : 1, 5, 10, 25 min ou durée libre, plusieurs en même temps, anneau de progression, alarme sonore + notification + vibration. Ils survivent au rechargement de la page. JARVIS peut en lancer un : « minuteur 10 minutes pour les pâtes ».
- **Position** : bouton « Partager ma position » (le navigateur te demande l'accord). Elle reste dans ton navigateur et n'est envoyée au serveur qu'avec tes messages, pour la météo et les questions « près de moi ». « Arrêter » l'efface.

## Nouveaux pouvoirs de JARVIS (v10)
En plus de l'agenda, des tâches et des mails, JARVIS peut maintenant : donner la **météo** (n'importe quelle ville), faire des **calculs** exacts (calculatrice sûre, sans eval), lancer des **minuteurs**, gérer tes **notes**, chercher un résumé **Wikipédia** (source citée), **convertir des devises** (taux BCE via frankfurter.app) et donner l'**heure dans le monde**. Il sait aussi si tu as partagé ta position.
Services externes appelés par le serveur (gratuits, sans clé) : open-meteo.com (météo et villes), nominatim.openstreetmap.org (nom de la ville depuis tes coordonnées), fr.wikipedia.org, frankfurter.app. Si l'un est en panne, JARVIS le dit au lieu d'inventer. Nouvelle table D1 `notes`, créée automatiquement.
**Snapchat, WhatsApp et les autres réseaux** : impossible proprement, ces services n'ont pas d'API pour lire ou envoyer des messages ou voir une position. JARVIS le sait et ne prétend jamais le faire.
Correctif : l'en-tête de sécurité bloquait la géolocalisation (`geolocation=()`), il autorise maintenant le site lui-même.

## Personnalisation de l'apparence (v9)
Paramètres → Apparence : en plus des options précédentes, **Tes bulles** (dégradé, unie, verre, contour), **Forme des bulles** (arrondie, pilule, BD avec queue, carrée), **Icône du site** (hexagone J, orbe, anneaux, lettre J, éclair, dessinée aux couleurs de ta palette) et **Nom de l'onglet**. Nouvel orbe **Barres**. Paramètres → Voix et appel → **Écran d'appel** : fond (nuit, noir, couleur de ta palette, aurore animée), taille des sous-titres, durée affichée ou non. Limite : l'icône choisie change l'onglet du navigateur ; l'icône d'installation (PWA / écran d'accueil) reste celle du serveur (`/icon.svg`).

## Tests (simulés, aucun appel réseau réel)
- `node --check` sur `_worker.js` et sur le script de `index.html`.
- Worker : 41 vérifications (comptes, profil, agenda, tâches, OAuth Google, Gmail, boucle d'outils) + 34 pour les nouveaux outils (calculatrice et expressions piégées, minuteur, météo avec position valide ou invalide, Wikipédia, devises, fuseaux, notes isolées par compte, routes protégées, en-tête de géolocalisation), avec D1 émulée (SQLite en mémoire) et faux services externes.
- Interface (Chromium, backend factice) : 30 vérifications générales, 18 pour l'inscription et Mon espace, 12 pour les options de style, 20 pour le tableau de bord (3 colonnes, widgets, position, minuteur de bout en bout, bascule, feuille mobile).
- **Non testé en réel** : l'appel de fonctions avec le vrai modèle `openai/gpt-oss-120b` (météo, calcul, minuteur…), les vrais services Open-Meteo / Nominatim / Wikipédia / frankfurter depuis Cloudflare, la vraie demande de position sur ton appareil, la connexion Google, D1 réelle, les voix de ton appareil, le déploiement. Après déploiement : Ctrl+Maj+R, puis essaie « quel temps demain ? », « combien font 17 % de 240 ? » et « minuteur 1 minute ».


## Boost du style (v11)
Thème **sombre par défaut** (Paramètres → Apparence → Thème pour changer). Verre liquide façon iPhone : menu, saisie, tuiles et idées en verre flou avec un reflet qui suit le doigt, bulles de verre pour JARVIS, bulles dégradées violet-rose pour toi (la couleur change selon la position à l'écran), apparition des messages avec un petit rebond, saisie qui s'illumine, titre d'accueil en dégradé. Rien d'autre n'a changé : appel vocal, réglages, tableau de bord et Mon espace sont identiques. Non testé sur ton appareil.
