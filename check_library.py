#!/usr/bin/env python3
"""Liste les sons abîmés de library/. Lecture seule : ne modifie et ne supprime rien."""
from __future__ import annotations

import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import library
import render

LIBRARY = Path(__file__).resolve().parent / "library"
WORKERS = 4
MISSING_MAX_S = 1.0


def find_problem(path: Path) -> str | None:
    """Décode le son en entier ; renvoie le problème trouvé, ou None s'il est sain."""
    try:
        _, expected = render.probe(path)
    except (subprocess.CalledProcessError, ValueError):
        return "illisible"
    result = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-v", "error", "-i", str(path),
         "-map", "0:a:0", "-progress", "pipe:1", "-f", "null", "-"],
        capture_output=True, text=True, errors="replace",
    )
    times = [line.split("=", 1)[1] for line in result.stdout.splitlines() if line.startswith("out_time_us=")]
    decoded = int(times[-1]) / 1_000_000 if times and times[-1].isdigit() else 0.0
    if decoded == 0:
        return "aucun son décodé"
    if expected - decoded > MISSING_MAX_S:
        return f"coupé : {decoded:.0f} s sur {expected:.0f} s"
    if result.returncode or result.stderr.strip():
        return f"erreurs de décodage : {(result.stderr.strip().splitlines() or ['?'])[0]}"
    return None


def main() -> int:
    songs = library.list_songs(LIBRARY)
    with ThreadPoolExecutor(WORKERS) as pool:
        problems = list(pool.map(find_problem, (song["path"] for song in songs.values())))
    broken = [(song_id, problem) for song_id, problem in zip(songs, problems) if problem]
    for song_id, problem in broken:
        print(f"{song_id}\n    {problem}")
    print(f"{len(songs)} sons vérifiés, {len(broken)} abîmé(s)")
    return 1 if broken else 0


if __name__ == "__main__":
    sys.exit(main())
