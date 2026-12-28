#!/usr/bin/env python3
from __future__ import annotations

import json
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import effects
import library
import presets
import render
from library import CONTENT_TYPES

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
LIBRARY = ROOT / "library"
PRESETS = LIBRARY / "effect_presets.json"
HOST, PORT = "127.0.0.1", 8765
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
CSRF_HEADER = "X-Bass-Lab"
MAX_UPLOAD = 300 * 1024 * 1024
STATIC_TYPES = {".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                ".woff2": "font/woff2"}
FONT_CACHE = "public, max-age=31536000, immutable"
CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; "
       "img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")


def static_files() -> dict[str, Path]:
    return {"/" + f.relative_to(WEB).as_posix(): f
            for f in WEB.rglob("*") if f.is_file() and f.suffix in STATIC_TYPES}


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: bytes, ctype: str, cache: str = "no-store") -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", cache)
        if ctype.startswith("text/html"):
            self.send_header("Content-Security-Policy", CSP)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, obj: object) -> None:
        self._send(status, json.dumps(obj).encode(), "application/json")

    def _ok(self, data: object) -> None:
        self._json(200, {"ok": True, "data": data})

    def _error(self, status: int, msg: str) -> None:
        self._json(status, {"ok": False, "error": msg})

    def _host_ok(self) -> bool:
        if self.headers.get("Host") in ALLOWED_HOSTS:
            return True
        self._error(403, "Hôte refusé")
        return False

    def do_GET(self) -> None:
        if not self._host_ok():
            return
        url = urlparse(self.path)
        query = parse_qs(url.query)
        if url.path in ("/", "/index.html"):
            self._send(200, (WEB / "index.html").read_bytes(), "text/html; charset=utf-8")
        elif url.path in (statics := static_files()):
            f = statics[url.path]
            self._send(200, f.read_bytes(), STATIC_TYPES[f.suffix], FONT_CACHE if f.suffix == ".woff2" else "no-store")
        elif url.path == "/api/library":
            songs = library.list_songs(LIBRARY).items()
            self._ok({"folders": library.list_folders(LIBRARY),
                      "songs": [{"id": k, "title": v["title"], "folder": v["folder"]} for k, v in songs]})
        elif url.path == "/api/levels":
            self._ok(effects.level_table())
        elif url.path == "/api/presets":
            try:
                self._ok(presets.as_list(presets.load(PRESETS)))
            except ValueError as exc:
                self._error(500, str(exc))
        elif url.path == "/api/audio":
            song = library.list_songs(LIBRARY).get(query.get("id", [""])[0])
            if not song:
                return self._error(404, "Son inconnu")
            path: Path = song["path"]
            self._send(200, path.read_bytes(), CONTENT_TYPES[path.suffix.lower()])
        elif url.path == "/api/ir":
            try:
                level = int(query.get("level", [""])[0])
                path = effects.impulse_response(level, render.CACHE_DIR)
            except ValueError:
                return self._error(400, f"level doit être un entier 1-{effects.LEVEL_MAX}")
            self._send(200, path.read_bytes(), "audio/wav")
        else:
            self._error(404, "Introuvable")

    def do_POST(self) -> None:
        if not self._host_ok():
            return
        if self.headers.get(CSRF_HEADER) != "1":
            return self._error(403, "En-tête manquant")
        url = urlparse(self.path)
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._error(400, "Content-Length invalide")
        if length <= 0 or length > MAX_UPLOAD:
            return self._error(413, "Corps vide ou trop gros (max 300 Mo)")
        body = self.rfile.read(length)
        if url.path == "/api/upload":
            query = parse_qs(url.query)
            return self._upload(query.get("filename", [""])[0], query.get("folder", [library.ROOT_FOLDER])[0], body)
        if url.path == "/api/folders":
            return self._create_folder(body)
        if url.path == "/api/songs/move":
            return self._move_songs(body)
        if url.path == "/api/export":
            return self._export(body)
        if url.path in ("/api/presets/save", "/api/presets/delete"):
            return self._change_presets(url.path.rsplit("/", 1)[1], body)
        if url.path == "/api/record":
            return self._record(body)
        self._error(404, "Introuvable")

    def _upload(self, raw_name: str, folder: str, body: bytes) -> None:
        name = library.safe_filename(raw_name)
        if not name:
            return self._error(400, f"Format non supporté ({', '.join(sorted(CONTENT_TYPES))})")
        try:
            song_id = library.add_song(LIBRARY, folder, name, body)
        except KeyError:
            return self._error(400, "Dossier inconnu")
        except FileExistsError as exc:
            return self._error(409, f"« {exc} » est déjà dans ce dossier")
        except OSError as exc:
            print(f"Ajout échoué : {exc}")
            return self._error(500, "Ajout impossible (voir le terminal)")
        self._ok({"id": song_id})

    def _create_folder(self, body: bytes) -> None:
        try:
            name = library.create_folder(LIBRARY, json.loads(body)["name"])
        except (ValueError, KeyError, TypeError) as exc:
            return self._error(400, str(exc))
        except OSError as exc:
            print(f"Création du dossier échouée : {exc}")
            return self._error(500, "Création impossible (voir le terminal)")
        self._ok({"name": name})

    def _move_songs(self, body: bytes) -> None:
        try:
            req = json.loads(body)
            moved, skipped = library.move_songs(LIBRARY, [str(song_id) for song_id in req["ids"]], req["folder"])
        except (ValueError, KeyError, TypeError) as exc:
            return self._error(400, f"son ou dossier inconnu : {exc}")
        except OSError as exc:
            print(f"Déplacement échoué : {exc}")
            return self._error(500, "Déplacement impossible (voir le terminal)")
        self._ok({"moved": moved, "skipped": skipped})

    def _change_presets(self, action: str, body: bytes) -> None:
        try:
            req = json.loads(body)
            if action == "save":
                changed = presets.save(PRESETS, req["name"], presets.parse(req))
            else:
                changed = presets.delete(PRESETS, req["name"])
        except KeyError as exc:
            return self._error(404 if action == "delete" else 400, f"Introuvable : {exc}")
        except (ValueError, TypeError, OverflowError) as exc:
            return self._error(400, str(exc))
        except OSError as exc:
            print(f"Écriture des presets échouée : {exc}")
            return self._error(500, "Écriture impossible (voir le terminal)")
        self._ok(presets.as_list(changed))

    def _export(self, body: bytes) -> None:
        try:
            req = json.loads(body)
            song = library.list_songs(LIBRARY).get(str(req["id"]))
            settings = presets.parse(req)
        except (ValueError, KeyError, TypeError) as exc:
            return self._error(400, f"Requête invalide : {exc}")
        if not song:
            return self._error(404, "Son inconnu")
        try:
            out = render.render(song["path"], settings)
        except subprocess.CalledProcessError as exc:
            print(f"Export échoué : {exc.stderr}")
            return self._error(500, "Export échoué (voir le terminal)")
        self._ok({"file": str(out.relative_to(ROOT))})

    def _record(self, body: bytes) -> None:
        if body[:4] != b"RIFF" or body[8:12] != b"WAVE":
            return self._error(400, "WAV attendu")
        try:
            out = render.encode_recording(body)
        except subprocess.CalledProcessError as exc:
            print(f"Export du mix échoué : {exc.stderr.decode(errors='replace')}")
            return self._error(500, "Export échoué (voir le terminal)")
        self._ok({"file": str(out.relative_to(ROOT))})

    def log_message(self, fmt: str, *args: object) -> None:
        if args and ("/api/export" in str(args[0]) or "/api/record" in str(args[0])):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    print(f"Ouvre http://{HOST}:{PORT}  (Ctrl+C pour arrêter)")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
