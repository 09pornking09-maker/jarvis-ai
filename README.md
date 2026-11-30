# JARVIS — playlist musicale via GitHub Releases

Tous les MP3 sont hébergés dans la Release publique `music-v1` du dépôt `jarvis-music`.
Le code de ce dépôt JARVIS n'embarque plus les fichiers audio : aucun dossier assets ni MP3 à pousser ici.

## Installation
1. Remplacer `index.html`, `_worker.js` et `README.md` par ces fichiers dans le dépôt JARVIS.
2. Redéployer sur Cloudflare Pages/Workers.
3. Vérifier que la Release `music-v1` reste publique et que ses assets sont disponibles.

Commande reconnue : « met de la musique », « mets de la musique », « mets une bonne musique », « lance la musique ».
La bibliothèque est mélangée aléatoirement sans répétition avant d'avoir fait le tour. Le lecteur flottant permet pause, reprise, précédent, suivant, volume et recherche dans la progression.

Musiques référencées dans la Release :
Metaverse, Flocko, Fixette, Peur, McFlurry, Match, Salement, COMMENT, Ferrero, Nirvana, Umbrella.

Les fichiers audio restent hébergés dans le dépôt public `09pornking09-maker/jarvis-music`, Release `music-v1`.
