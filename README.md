# Bass Lab

![Interface de Bass Lab](docs/apercu.png)

Lecteur audio local : vitesse, bass, reverb et muffle en direct, export MP3.

```bash
brew install ffmpeg yt-dlp   # prérequis, avec Python 3.10+
pipx install spotdl          # pour Spotify

python3 app.py               # interface : http://127.0.0.1:8765
python3 render.py "library/Mon son.wav" --speed 1.25 --bass 5 --reverb 3 --muffle 0
python3 check_library.py     # sons abîmés ou coupés
```

Sons dans `library/` (un dossier = une playlist), exports dans `exports/`. Pour ranger des sons : `Cocher` puis `Ranger`, les glisser sur un dossier, ou touche R.

## Sur le téléphone

Avec Tailscale sur les deux appareils (tout appareil du réseau Tailscale autorisé à joindre l'ordinateur peut aussi ajouter et ranger des sons) :

```bash
tailscale serve --bg 8765                  # affiche l'adresse https://…ts.net
python3 app.py mon-ordi.mon-reseau.ts.net  # la même, sans https://
```

## Télécharger

```bash
# YouTube
yt-dlp -x --audio-format mp3 --audio-quality 0 --no-playlist -o "library/%(title)s.%(ext)s" "URL"

# Liste d'URL, une par ligne (pauses entre les sons, sinon YouTube bloque)
yt-dlp -x --audio-format mp3 --audio-quality 0 --no-playlist -t sleep -o "library/%(title)s.%(ext)s" -a library/failed.txt

# Playlist Spotify, depuis son dossier dans library/
spotdl download "LIEN" --lyrics

# Pareil, à partir du son n
spotdl save "LIEN" --save-file playlist.spotdl --lyrics
python3 -c "import json; n=1; d=json.load(open('playlist.spotdl',encoding='utf-8')); d.sort(key=lambda s: s.get('list_position') or 0); json.dump(d[n-1:],open('suite.spotdl','w',encoding='utf-8'))"
spotdl download suite.spotdl
```

## Tests

```bash
python3 -m unittest discover -s tests
node --test tests/*.test.js
```
