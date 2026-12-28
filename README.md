# Bass Lab

Modificateur audio local : vitesse, bass boost, reverb et muffle.
Aperçu en temps réel dans le navigateur, export MP3 de la chanson entière.

## Prérequis

- Python 3.10+ (bibliothèque standard uniquement)
- `ffmpeg` / `ffprobe` dans le `PATH` (`brew install ffmpeg`)

## Lancer l'interface

```bash
python3 app.py
```

Puis ouvrir <http://127.0.0.1:8765>. Les sons sont lus depuis `library/`
(bouton « + » pour en importer), les exports vont dans `exports/`.

## Ligne de commande

```bash
python3 render.py "library/Mon son.wav" --speed 1.25 --bass 5 --reverb 3 --muffle 0
```

Lister les sons abîmés ou coupés de `library/` (lecture seule) :

```bash
python3 check_library.py
```

Télécharger un son YouTube en MP3 (`brew install yt-dlp`) :

```bash
yt-dlp -x --audio-format mp3 --audio-quality 0 --no-playlist -o "library/%(title)s.%(ext)s" "URL"
```

## Effets

| Réglage | Plage standard | Mode Max | Traitement |
|---|---|---|---|
| Vitesse | ×0.5 à ×2 | ×0.25 à ×3 | Rééchantillonnage : tempo et hauteur changent ensemble |
| Bass | 0 à 10 | 0 à 20 | Bosse à 70 Hz + gain avant écrêtage dur |
| Reverb | 0 à 10 | 0 à 20 | Convolution, envoi filtré sous 200 Hz, queue de 2 à 11.3 s |
| Muffle | 0 à 10 | 0 à 20 | Étagère de basses + double passe-bas, de 20 kHz à 250 Hz (60 Hz en mode Max) |

0 = effet coupé. Le mode Max s'active dans l'interface (soulever le capot rouge, puis basculer
le levier ; refermer le capot le coupe) ; en ligne de commande, les niveaux 11-20 sont toujours acceptés.

## Interface

- Potentiomètres : glisser verticalement (Maj = réglage fin), molette, flèches / Page ↑↓ / Début / Fin,
  double-clic = valeur par défaut.
- Volume : écoute seulement, n'affecte pas l'export.
- Recharger la page garde le volume, les potentiomètres, Max, Shuffle, Boucle et les dossiers choisis.
- Rec : un appui démarre l'enregistrement de la sortie (après effets, avant le volume), un second l'arrête et exporte `exports/mix_<date>.mp3`. Changer de son ou de réglage pendant l'enregistrement est capturé. Durée max 25 min.
- Export MP3 : rendu hors ligne de la chanson entière avec les réglages actuels.
- Dossiers : chaque dossier de `library/` est une playlist. Un clic l'active ou le coupe, plusieurs peuvent être
  actifs ensemble, « Tout » lit la bibliothèque entière. Un ajout va dans le dossier actif s'il est seul, sinon à la racine.
- Ranger : ouvre un seul dossier à la fois, sans changer ce qui est écouté. Rien de coché : un clic sur un dossier l'ouvre.
  Des sons cochés : un clic sur un autre dossier les y déplace (ou les glisser dessus). « Terminer » pour sortir.
- Doublons : un dossier n'a jamais deux sons du même titre (casse et format ignorés). Au déplacement ou à l'ajout,
  le son en double est laissé de côté et signalé, les autres passent.
- Sons : cliquer dans la liste lance la lecture. À la fin d'un son, le suivant démarre.
  Shuffle : ordre aléatoire, un son déjà entendu ne revient qu'une fois toute la sélection écoutée, même après
  un changement de dossier ou un passage hors Shuffle (recharger la page remet à zéro). Boucle : le son en cours
  se répète (prioritaire sur Shuffle).
- Presets : une touche rappelle tous les effets. « Nouveau preset » enregistre les réglages actuels
  (un nom déjà pris remplace le preset). Stockés dans `library/effect_presets.json`, 64 maximum.
  Un preset au-delà des plages standard active le mode Max.
- Changer de son garde les réglages ; la lecture continue si elle était lancée.
- VU-mètre : niveau moyen du son rendu (les deux canaux réunis), de -30 à 0 dB pleine échelle.
  Voyant Peak : aiguille dans le rouge, au-dessus de -1 dB.
- Écran ASCII : une enceinte 3D qui suit chaque son entendu, à la vitesse du bouton Vitesse. Grosse caisse et basse :
  elle retombe pile sur le coup et lance une onde blanche. Voix, mélodie et caisse claire : elle s'étire et lance une
  onde dorée, fine et rapide. Aigus : le tweeter s'allume. Pulsation : elle se balance d'un côté à l'autre. Tout est
  repéré d'avance sur le son entier (`web/rhythm.js`, méthode Ellis 2007 pour la pulsation, `web/hits.js` pour les
  coups), et le retard du casque est compensé. Chaque effet a sa couleur et ils se combinent. Bass (rouge) : sauts
  plus hauts, membrane rougeoyante, ondes rouges et plus fortes. Reverb (cyan à violet) : un halo quitte la silhouette
  et s'éteint au loin, et les ondes durent plus longtemps. Muffle (bleu) : l'eau monte avec le niveau et brouille ce qu'elle couvre.
  Image fixe si le système demande de réduire les animations.

Les paramètres de chaque niveau sont définis une seule fois dans `effects.py` ;
l'interface les récupère via `/api/levels`, l'aperçu et l'export sont donc identiques.

## Tests

```bash
python3 -m unittest discover -s tests -v
node --test tests/*.test.js
```

## Ajouter une playlist Spotify

À lancer depuis le dossier de destination, par exemple `library/Ma playlist/`.
`n` : numéro du premier son à télécharger (1 = toute la playlist).

```bash
spotdl save "LIEN" --save-file playlist.spotdl --lyrics
python3 -c "import json; n=50; d=json.load(open('playlist.spotdl',encoding='utf-8')); d.sort(key=lambda s: s.get('list_position') or 0); json.dump(d[n-1:],open('suite.spotdl','w',encoding='utf-8'))"
spotdl download suite.spotdl
```
