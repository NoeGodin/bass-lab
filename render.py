#!/usr/bin/env python3
from __future__ import annotations

import argparse
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import effects
from effects import Settings

ROOT = Path(__file__).resolve().parent
CACHE_DIR = ROOT / "cache"
EXPORTS_DIR = ROOT / "exports"
MP3_BITRATE = "320k"


def probe(path: Path) -> tuple[int, float]:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", "stream=sample_rate:format=duration", "-of", "default=nw=1:nk=1", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout.split()
    if len(out) < 2:
        raise ValueError(f"Pas de flux audio lisible dans {path.name}")
    return int(out[0]), float(out[1])


def default_output(source: Path, s: Settings, folder: str = "") -> Path:
    """Le dossier entre dans le nom : deux sons de même titre ne s'écrasent pas."""
    place = f" [{folder}]" if folder else ""
    name = f"{source.stem}{place}_x{s.speed:g}_b{s.bass}_r{s.reverb}_m{s.muffle}.mp3"
    return EXPORTS_DIR / name


def render(source: Path, settings: Settings, output: Path | None = None) -> Path:
    if not source.is_file():
        raise FileNotFoundError(source)
    output = output or default_output(source, settings)
    src_rate, duration = probe(source)
    inputs = ["-i", str(source)]
    if settings.reverb > 0:
        inputs += ["-i", str(effects.impulse_response(settings.reverb, CACHE_DIR))]
    graph = effects.filter_graph(settings, src_rate, duration / settings.speed)
    output.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *inputs,
         "-filter_complex", graph, "-map", "[out]",
         "-c:a", "libmp3lame", "-b:a", MP3_BITRATE, str(output)],
        check=True, capture_output=True, text=True,
    )
    return output


def recording_output(now: datetime | None = None) -> Path:
    return EXPORTS_DIR / f"mix_{(now or datetime.now()):%Y%m%d-%H%M%S}.mp3"


def encode_recording(wav: bytes, output: Path | None = None) -> Path:
    output = output or recording_output()
    output.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "wav", "-i", "pipe:0",
         "-c:a", "libmp3lame", "-b:a", MP3_BITRATE, str(output)],
        input=wav, check=True, capture_output=True,
    )
    return output


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Rendu MP3 avec effets")
    p.add_argument("source", type=Path)
    p.add_argument("--speed", type=float, default=1.0)
    p.add_argument("--bass", type=int, default=0)
    p.add_argument("--reverb", type=int, default=0)
    p.add_argument("--muffle", type=int, default=0)
    p.add_argument("-o", "--output", type=Path)
    a = p.parse_args(argv)
    try:
        settings = Settings(speed=a.speed, bass=a.bass, reverb=a.reverb, muffle=a.muffle)
        print(render(a.source, settings, a.output))
    except (ValueError, FileNotFoundError) as exc:
        print(f"Erreur : {exc}", file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as exc:
        print(f"ffmpeg a échoué : {exc.stderr.strip()}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
