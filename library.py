from __future__ import annotations

import re
import threading
import unicodedata
from pathlib import Path

CONTENT_TYPES = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
                 ".flac": "audio/flac", ".ogg": "audio/ogg", ".aac": "audio/aac"}
FOLDER_NAME_MAX = 60
NAME_CHARS = r"\w\- .()\[\]&'!+,"
ROOT_FOLDER = ""

_lock = threading.Lock()


def _visible(entries) -> list[Path]:
    return sorted((p for p in entries if not p.name.startswith(".")), key=lambda p: p.name.lower())


def list_folders(library: Path) -> list[str]:
    """Dossiers de premier niveau, vides compris."""
    if not library.is_dir():
        return []
    return [p.name for p in _visible(library.iterdir()) if p.is_dir()]


def _added_at(path: Path) -> float:
    """Date de création du fichier, gardée quand on le déplace ; à défaut (Linux), celle de modification."""
    info = path.stat()
    return getattr(info, "st_birthtime", info.st_mtime)


def list_songs(library: Path) -> dict[str, dict]:
    """Sons de la racine puis de chaque dossier ; l'identifiant est le chemin relatif."""
    if not library.is_dir():
        return {}
    return {
        f.relative_to(library).as_posix(): {"title": f.stem, "folder": folder, "added": _added_at(f), "path": f}
        for folder in (ROOT_FOLDER, *list_folders(library))
        for f in _visible((library / folder).iterdir())
        if f.is_file() and f.suffix.lower() in CONTENT_TYPES
    }


def safe_filename(raw: str) -> str | None:
    # macOS donne parfois « é » en deux caractères : recomposé, il reste une lettre.
    name = unicodedata.normalize("NFC", Path(raw).name)
    stem, ext = Path(name).stem, Path(name).suffix.lower()
    stem = re.sub(f"[^{NAME_CHARS}]", "_", stem).strip(" .")
    if not stem or ext not in CONTENT_TYPES:
        return None
    return f"{stem}{ext}"


def folder_path(library: Path, folder: object) -> Path:
    """Chemin d'un dossier existant ; tout autre nom est refusé."""
    if folder == ROOT_FOLDER:
        return library
    if folder not in list_folders(library):
        raise KeyError(folder)
    return library / folder


def create_folder(library: Path, raw_name: object) -> str:
    if not isinstance(raw_name, str):
        raise ValueError("nom manquant")
    name = " ".join(unicodedata.normalize("NFC", raw_name).split())
    if not name or len(name) > FOLDER_NAME_MAX or name.startswith(".") or not re.fullmatch(f"[{NAME_CHARS}]+", name):
        raise ValueError(f"nom invalide (1 à {FOLDER_NAME_MAX} lettres, chiffres ou espaces, sans / ni :)")
    library.mkdir(parents=True, exist_ok=True)
    try:
        (library / name).mkdir()
    except FileExistsError as exc:
        raise ValueError(f"« {name} » existe déjà") from exc
    return name


def _title_key(title: str) -> str:
    """Deux sons d'un même dossier sont en double si leurs titres sont égaux, casse et format mis à part."""
    return unicodedata.normalize("NFC", title).casefold()


def _titles_in(library: Path, folder: str) -> set[str]:
    return {_title_key(song["title"]) for song in list_songs(library).values() if song["folder"] == folder}


def add_song(library: Path, folder: str, filename: str, body: bytes) -> str:
    """Enregistre un son et renvoie son identifiant ; refuse un titre déjà présent dans le dossier."""
    library.mkdir(parents=True, exist_ok=True)
    with _lock:
        path = folder_path(library, folder) / filename
        if _title_key(path.stem) in _titles_in(library, folder):
            raise FileExistsError(path.stem)
        path.write_bytes(body)
    return path.relative_to(library).as_posix()


def move_songs(library: Path, ids: list[str], folder: str) -> tuple[dict[str, str], list[str]]:
    """Déplace des sons ; un titre déjà présent à l'arrivée reste où il est.

    Renvoie ({ancien identifiant: nouveau}, [titres laissés en place]).
    """
    with _lock:
        target = folder_path(library, folder)
        songs = list_songs(library)
        sources = [(song_id, songs[song_id]["path"]) for song_id in ids]
        taken = _titles_in(library, folder)
        moved: dict[str, str] = {}
        skipped: list[str] = []
        for song_id, path in sources:
            if path.parent == target:
                continue
            key, new = _title_key(path.stem), target / path.name
            if key in taken or new.exists():
                skipped.append(path.stem)
                continue
            path.rename(new)
            taken.add(key)
            moved[song_id] = new.relative_to(library).as_posix()
    return moved, skipped
