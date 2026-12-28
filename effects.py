from __future__ import annotations

import math
import random
import struct
import wave
from dataclasses import dataclass, fields
from pathlib import Path

LEVEL_MIN = 0
LEVEL_STANDARD_MAX = 10
LEVEL_MAX = 20
SPEED_STANDARD_MIN, SPEED_STANDARD_MAX = 0.5, 2.0
SPEED_MIN, SPEED_MAX = 0.25, 3.0
SAMPLE_RATE = 44100
CLIP_OVERSAMPLE_RATE = SAMPLE_RATE * 4

SUB_CUT_HZ = 30
BASS_HZ = 70
BASS_Q = math.sqrt(2)
TOP_LP_HZ = 16000
MUFFLE_SHELF_HZ = 120
MUFFLE_MIN_CUTOFF_HZ = 250
MUFFLE_EXTREME_CUTOFF_HZ = 60
REVERB_SEND_LOW_CUT_HZ = 200
REVERB_PREDELAY_S = 0.015
REVERB_DAMPING = 0.35
REVERB_SEED = 20261216
OUTPUT_TRIM_DB = -0.3
FADE_OUT_S = 2.0


@dataclass(frozen=True)
class Settings:
    speed: float = 1.0
    bass: int = 0
    reverb: int = 0
    muffle: int = 0

    def __post_init__(self) -> None:
        if not SPEED_MIN <= self.speed <= SPEED_MAX:
            raise ValueError(f"speed doit être entre {SPEED_MIN} et {SPEED_MAX}")
        for name in ("bass", "reverb", "muffle"):
            value = getattr(self, name)
            if isinstance(value, bool) or not isinstance(value, int) or not LEVEL_MIN <= value <= LEVEL_MAX:
                raise ValueError(f"{name} doit être un entier entre {LEVEL_MIN} et {LEVEL_MAX}")


def parse_settings(req: dict) -> Settings:
    """Ne garde que les réglages connus."""
    return Settings(**{f.name: req[f.name] for f in fields(Settings) if f.name in req})


def _beyond(level: int) -> int:
    return max(level - LEVEL_STANDARD_MAX, 0)


def bass_params(level: int) -> dict:
    if level == 0:
        return {"boost_db": 0.0, "drive_db": 0.0}
    steps = min(level, LEVEL_STANDARD_MAX) - 1
    return {"boost_db": 2.0 * (level - 1), "drive_db": 10.0 + 0.5 * steps + 1.5 * _beyond(level)}


def reverb_params(level: int) -> dict:
    if level == 0:
        return {"decay_s": 0.0, "wet_db": None, "dry_db": 0.0}
    std, extra = min(level, LEVEL_STANDARD_MAX), _beyond(level)
    return {
        "decay_s": round(1.5 + 0.49 * level, 2),
        "wet_db": round(-24.0 + 2.0 * std + 0.6 * extra, 2),
        "dry_db": round(-0.2 * std - 0.8 * extra, 2),
    }


def muffle_params(level: int) -> dict:
    if level <= LEVEL_STANDARD_MAX:
        cutoff = 20000.0 * (MUFFLE_MIN_CUTOFF_HZ / 20000.0) ** (level / LEVEL_STANDARD_MAX)
    else:
        ratio = MUFFLE_EXTREME_CUTOFF_HZ / MUFFLE_MIN_CUTOFF_HZ
        cutoff = MUFFLE_MIN_CUTOFF_HZ * ratio ** (_beyond(level) / (LEVEL_MAX - LEVEL_STANDARD_MAX))
    return {"cutoff_hz": round(cutoff, 1), "shelf_db": round(0.8 * level, 2)}


def level_table() -> dict:
    levels = range(LEVEL_MIN, LEVEL_MAX + 1)
    return {
        "bass": [bass_params(i) for i in levels],
        "reverb": [reverb_params(i) for i in levels],
        "muffle": [muffle_params(i) for i in levels],
        "constants": {
            "level_standard_max": LEVEL_STANDARD_MAX, "level_max": LEVEL_MAX,
            "speed_standard_min": SPEED_STANDARD_MIN, "speed_standard_max": SPEED_STANDARD_MAX,
            "speed_min": SPEED_MIN, "speed_max": SPEED_MAX,
            "sub_cut_hz": SUB_CUT_HZ, "bass_hz": BASS_HZ, "bass_q": BASS_Q, "top_lp_hz": TOP_LP_HZ,
            "muffle_shelf_hz": MUFFLE_SHELF_HZ, "reverb_send_low_cut_hz": REVERB_SEND_LOW_CUT_HZ,
            "output_trim_db": OUTPUT_TRIM_DB,
        },
    }


def _tail(rng: random.Random, n: int, decay_s: float) -> list[float]:
    predelay = int(REVERB_PREDELAY_S * SAMPLE_RATE)
    k = math.log(1000.0) / (decay_s * SAMPLE_RATE)
    out = [0.0] * n
    lp = 0.0
    for i in range(predelay, n):
        lp += (1.0 - REVERB_DAMPING) * (rng.gauss(0.0, 1.0) - lp)
        out[i] = lp * math.exp(-k * (i - predelay))
    norm = math.sqrt(sum(x * x for x in out)) or 1.0
    return [x / norm for x in out]


def impulse_response(level: int, cache_dir: Path) -> Path:
    if not 1 <= level <= LEVEL_MAX:
        raise ValueError("la reverb 0 n'a pas de réponse impulsionnelle")
    path = cache_dir / f"reverb_ir_{level:02d}_v1.wav"
    if path.is_file():
        return path
    decay = reverb_params(level)["decay_s"]
    n = int((decay * 1.1 + REVERB_PREDELAY_S) * SAMPLE_RATE)
    rng = random.Random(REVERB_SEED + level)
    left, right = _tail(rng, n, decay), _tail(rng, n, decay)
    scale = 2**31 - 1
    frames = b"".join(struct.pack("<ii", round(a * scale), round(b * scale)) for a, b in zip(left, right))
    cache_dir.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with wave.open(str(tmp), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(4)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(frames)
    tmp.replace(path)
    return path


def filter_graph(settings: Settings, src_rate: int, out_duration_s: float) -> str:
    b = bass_params(settings.bass)
    m = muffle_params(settings.muffle)
    r = reverb_params(settings.reverb)
    head = (
        f"[0:a]aformat=channel_layouts=stereo,asetrate={src_rate}*{settings.speed},"
        f"aresample={SAMPLE_RATE},"
        f"highpass=f={SUB_CUT_HZ}:p=2,"
        f"equalizer=f={BASS_HZ}:t=q:w={BASS_Q}:g={b['boost_db']},"
        f"volume={b['drive_db']}dB,aresample={CLIP_OVERSAMPLE_RATE},asoftclip=type=hard,"
        f"lowpass=f={TOP_LP_HZ}:p=2,aresample={SAMPLE_RATE},"
        f"lowshelf=f={MUFFLE_SHELF_HZ}:t=s:w=1:g={m['shelf_db']},"
        f"lowpass=f={m['cutoff_hz']}:p=2,lowpass=f={m['cutoff_hz']}:p=2"
    )
    fade_start = max(out_duration_s - FADE_OUT_S, 0.0)
    tail = (
        f"volume={OUTPUT_TRIM_DB}dB,asoftclip=type=hard,"
        f"afade=t=out:st={fade_start:.3f}:d={FADE_OUT_S}[out]"
    )
    if settings.reverb == 0:
        return f"{head},{tail}"
    return (
        f"{head},asplit[dry][send];"
        f"[send]highpass=f={REVERB_SEND_LOW_CUT_HZ}:p=2[sendf];"
        f"[sendf][1:a]afir=gtype=none:irnorm=-1,volume={r['wet_db']}dB[wet];"
        f"[dry]volume={r['dry_db']}dB[dryg];"
        f"[dryg][wet]amix=inputs=2:normalize=0:duration=first,{tail}"
    )
