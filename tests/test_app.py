import subprocess
import sys
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import app


def message(exc):
    assert isinstance(exc, app.EXPORT_ERRORS)
    with redirect_stdout(StringIO()):
        return app.export_failure(exc)


class ExportFailureTest(unittest.TestCase):
    def test_missing_tool_says_how_to_install_it(self):
        for tool in ("ffmpeg", "ffprobe"):
            self.assertEqual(message(FileNotFoundError(2, "absent", tool)), f"{tool} introuvable : brew install ffmpeg")

    def test_other_failures_point_to_the_terminal(self):
        failures = [subprocess.CalledProcessError(1, "ffmpeg", stderr="texte"),
                    subprocess.CalledProcessError(1, "ffmpeg", stderr=b"octets \xff"),
                    ValueError("illisible"), FileNotFoundError(Path("absent.mp3")), PermissionError(13, "refus")]
        for exc in failures:
            self.assertEqual(message(exc), "Export échoué (voir le terminal)")


if __name__ == "__main__":
    unittest.main()
