from __future__ import annotations

import re
import threading
import unicodedata
from pathlib import Path

CONTENT_TYPES = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
                 ".flac": "audio/flac", ".ogg": "audio/ogg", ".aac": "audio/aac"}
FOLDER_NAME_MAX = 60
ROOT_FOLDER = ""

_lock = threading.Lock()


def _visible(entries) -> list[Path]:
    return sorted((p for p in entries if not p.name.startswith(".")), key=lambda p: p.name.lower())


def list_folders(library: Path) -> list[str]:
    """Dossiers de premier niveau, vides compris."""
    if not library.is_dir():
        return []
    return [p.name for p in _visible(library.iterdir()) if p.is_dir()]


def list_songs(library: Path) -> dict[str, dict]:
    """Sons de la racine puis de chaque dossier ; l'identifiant est le chemin relatif."""
    if not library.is_dir():
        return {}
    return {
        f.relative_to(library).as_posix(): {"title": f.stem, "folder": folder, "path": f}
        for folder in (ROOT_FOLDER, *list_folders(library))
        for f in _visible((library / folder).iterdir())
        if f.is_file() and f.suffix.lower() in CONTENT_TYPES
    }


def safe_filename(raw: str) -> str | None:
    name = Path(raw).name
    stem, ext = Path(name).stem, Path(name).suffix.lower()
    stem = re.sub(r"[^\w\- .()\[\]&']", "_", stem).strip(" .")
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
    if not name or len(name) > FOLDER_NAME_MAX or name.startswith(".") or not re.fullmatch(r"[\w\- .()\[\]&'!+,]+", name):
        raise ValueError(f"nom invalide (1 à {FOLDER_NAME_MAX} lettres, chiffres ou espaces, sans / ni :)")
    library.mkdir(parents=True, exist_ok=True)
    try:
        (library / name).mkdir()
    except FileExistsError as exc:
        raise ValueError(f"« {name} » existe déjà") from exc
    return name


def move_songs(library: Path, ids: list[str], folder: object) -> dict[str, str]:
    """Déplace tout ou rien ; n'écrase jamais un fichier. Renvoie {ancien identifiant: nouveau}."""
    with _lock:
        target = folder_path(library, folder)
        songs = list_songs(library)
        sources = {song_id: songs[song_id]["path"] for song_id in ids}
        moves = {song_id: (path, target / path.name) for song_id, path in sources.items() if path.parent != target}
        names = [new.name.lower() for _, new in moves.values()]
        clash = next((new.name for _, new in moves.values() if new.exists() or names.count(new.name.lower()) > 1), None)
        if clash:
            raise FileExistsError(clash)
        for old, new in moves.values():
            old.rename(new)
    return {song_id: new.relative_to(library).as_posix() for song_id, (_, new) in moves.items()}
