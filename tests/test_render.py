import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import render
from effects import Settings

HAS_FFMPEG = shutil.which("ffmpeg") and shutil.which("ffprobe")


@unittest.skipUnless(HAS_FFMPEG, "ffmpeg requis")
class RenderTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.source = self.tmp / "tone.wav"
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=110:d=4:sample_rate=48000",
             "-ac", "2", str(self.source)],
            check=True,
        )

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_all_effects_render_with_expected_duration(self):
        settings = Settings(speed=1.25, bass=6, reverb=5, muffle=4)
        out = render.render(self.source, settings, self.tmp / "out.mp3")
        _, duration = render.probe(out)
        self.assertAlmostEqual(duration, 4 / 1.25, delta=0.1)

    def test_recording_encodes_to_mp3_with_same_duration(self):
        out = render.encode_recording(self.source.read_bytes(), self.tmp / "mix.mp3")
        _, duration = render.probe(out)
        self.assertAlmostEqual(duration, 4, delta=0.1)

    def test_recording_rejects_non_wav(self):
        with self.assertRaises(subprocess.CalledProcessError):
            render.encode_recording(b"not audio", self.tmp / "bad.mp3")

    def test_recording_output_is_timestamped(self):
        out = render.recording_output(datetime(2026, 12, 17, 9, 5, 3))
        self.assertEqual(out.name, "mix_20261217-090503.mp3")

    def test_neutral_settings_render(self):
        out = render.render(self.source, Settings(), self.tmp / "neutral.mp3")
        self.assertTrue(out.is_file())

    def test_default_output_name_lists_settings(self):
        name = render.default_output(Path("x/Mon son.wav"), Settings(speed=1.3, bass=2, reverb=3, muffle=4)).name
        self.assertEqual(name, "Mon son_x1.3_b2_r3_m4.mp3")

    def test_same_title_in_two_folders_gives_two_exports(self):
        names = {render.default_output(Path("x/Mon son.wav"), Settings(), folder).name for folder in ("", "bass", "baka")}
        self.assertEqual(len(names), 3)

    def test_missing_source_raises(self):
        with self.assertRaises(FileNotFoundError):
            render.render(self.tmp / "absent.wav", Settings())

    def test_cli_rejects_invalid_level(self):
        self.assertEqual(render.main([str(self.source), "--bass", "21"]), 1)


if __name__ == "__main__":
    unittest.main()
