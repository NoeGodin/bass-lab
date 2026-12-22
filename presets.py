from __future__ import annotations

import json
import threading
import unicodedata
from dataclasses import asdict, fields
from pathlib import Path

from effects import Settings

NAME_MAX = 32
PRESETS_MAX = 64

_lock = threading.Lock()


def clean_name(raw: object) -> str:
    if not isinstance(raw, str):
        raise ValueError("nom manquant")
    name = " ".join(unicodedata.normalize("NFC", raw).split())
    if not name or len(name) > NAME_MAX or not name.isprintable():
        raise ValueError(f"le nom doit faire entre 1 et {NAME_MAX} caractères")
    return name


def parse(req: dict) -> Settings:
    """Ne garde que les réglages connus."""
    return Settings(**{f.name: req[f.name] for f in fields(Settings) if f.name in req})


def load(path: Path) -> dict[str, Settings]:
    """Presets enregistrés ; ValueError si le fichier est illisible."""
    if not path.is_file():
        return {}
    try:
        return {name: parse(values) for name, values in json.loads(path.read_text(encoding="utf-8")).items()}
    except (ValueError, TypeError, AttributeError) as exc:
        raise ValueError(f"{path.name} illisible : {exc}") from exc


def as_list(presets: dict[str, Settings]) -> list[dict]:
    return [{"name": name, **asdict(settings)} for name, settings in presets.items()]


def _write(path: Path, presets: dict[str, Settings]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({n: asdict(s) for n, s in presets.items()}, ensure_ascii=False, indent=2),
                   encoding="utf-8")
    tmp.replace(path)


def save(path: Path, raw_name: object, settings: Settings) -> dict[str, Settings]:
    name = clean_name(raw_name)
    with _lock:
        presets = {**load(path), name: settings}
        if len(presets) > PRESETS_MAX:
            raise ValueError(f"{PRESETS_MAX} presets maximum")
        _write(path, presets)
    return presets


def delete(path: Path, raw_name: object) -> dict[str, Settings]:
    name = clean_name(raw_name)
    with _lock:
        presets = load(path)
        if name not in presets:
            raise KeyError(name)
        remaining = {n: s for n, s in presets.items() if n != name}
        _write(path, remaining)
    return remaining
