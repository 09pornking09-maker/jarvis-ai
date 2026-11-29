# J.A.R.V.I.S. — Metaverse music integration

Refonte visuelle : palette graphite/cyan/indigo avec halos dégradés animés, identité JARVIS/Iron Man conservée.

Commande musicale :
- Dire ou écrire « mets une bonne musique » (ou « met une bonne musique », « lance une musique », « joue une playlist ») lance le fichier fourni `metaverse.mp3`.
- Le lecteur flottant permet pause/reprise, avancer/reculer de 10 secondes, régler le volume, naviguer dans la piste et arrêter.
- Si l'autoplay est bloqué par le navigateur, appuyer sur ▶ dans le lecteur.
- Le lecteur ne contacte pas Spotify : il joue localement le MP3 fourni.

Déploiement : conserver `index.html`, `_worker.js` et `metaverse.mp3` dans le dépôt, les quatre fichiers doivent être placés à la racine du dépôt, dans le même dossier statiques.
