import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_library


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg requis")
class CheckLibraryTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)

    def tone(self, name: str) -> Path:
        path = self.root / name
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "sine=f=220:d=10", str(path)], check=True)
        return path

    def test_healthy_files_pass(self):
        for name in ("a.wav", "a.mp3", "a.m4a", "a.flac"):
            self.assertIsNone(check_library.find_problem(self.tone(name)), name)

    def test_truncated_files_are_reported(self):
        for name in ("b.wav", "b.mp3", "b.m4a", "b.flac"):
            path = self.tone(name)
            data = path.read_bytes()
            path.write_bytes(data[:len(data) // 2])
            self.assertIsNotNone(check_library.find_problem(path), name)

    def test_empty_and_fake_files_are_reported(self):
        for content in (b"", b"<html>erreur</html>" * 50):
            path = self.root / "c.mp3"
            path.write_bytes(content)
            self.assertIsNotNone(check_library.find_problem(path))


if __name__ == "__main__":
    unittest.main()
