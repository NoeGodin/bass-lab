import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import effects
from effects import Settings


class SettingsTest(unittest.TestCase):
    def test_defaults_are_neutral(self):
        s = Settings()
        self.assertEqual((s.speed, s.bass, s.reverb, s.muffle), (1.0, 0, 0, 0))

    def test_parse_keeps_known_settings_and_validates(self):
        self.assertEqual(effects.parse_settings({"id": "x", "speed": 1.5, "bass": 3}), Settings(speed=1.5, bass=3))
        with self.assertRaises(ValueError):
            effects.parse_settings({"bass": 21})

    def test_rejects_out_of_range_speed(self):
        for speed in (0.24, 3.01):
            with self.assertRaises(ValueError):
                Settings(speed=speed)

    def test_rejects_out_of_range_or_non_int_levels(self):
        for bad in (-1, 21, 2.5, True):
            for name in ("bass", "reverb", "muffle"):
                with self.assertRaises(ValueError, msg=f"{name}={bad!r}"):
                    Settings(**{name: bad})


class LevelTableTest(unittest.TestCase):
    def setUp(self):
        self.table = effects.level_table()

    def test_has_twenty_one_levels_per_effect(self):
        for name in ("bass", "reverb", "muffle"):
            self.assertEqual(len(self.table[name]), 21)

    def test_level_zero_is_neutral(self):
        self.assertEqual(self.table["bass"][0], {"boost_db": 0.0, "drive_db": 0.0})
        self.assertIsNone(self.table["reverb"][0]["wet_db"])
        self.assertEqual(self.table["muffle"][0]["shelf_db"], 0.0)
        self.assertEqual(self.table["muffle"][0]["cutoff_hz"], 20000.0)

    def test_effects_grow_with_level(self):
        boost = [p["boost_db"] for p in self.table["bass"][1:]]
        wet = [p["wet_db"] for p in self.table["reverb"][1:]]
        decay = [p["decay_s"] for p in self.table["reverb"][1:]]
        cutoff = [p["cutoff_hz"] for p in self.table["muffle"]]
        self.assertEqual(boost, sorted(boost))
        self.assertEqual(wet, sorted(wet))
        self.assertEqual(decay, sorted(decay))
        self.assertEqual(cutoff, sorted(cutoff, reverse=True))

    def test_max_levels(self):
        self.assertEqual(self.table["bass"][10]["boost_db"], 18.0)
        self.assertEqual(self.table["reverb"][10]["decay_s"], 6.4)
        self.assertEqual(self.table["muffle"][10]["cutoff_hz"], 250.0)

    def test_extended_levels(self):
        self.assertEqual(self.table["bass"][20], {"boost_db": 38.0, "drive_db": 29.5})
        self.assertEqual(self.table["reverb"][20], {"decay_s": 11.3, "wet_db": 2.0, "dry_db": -10.0})
        self.assertEqual(self.table["muffle"][20]["cutoff_hz"], 60.0)

    def test_standard_and_max_ranges_exposed(self):
        c = self.table["constants"]
        self.assertEqual((c["level_standard_max"], c["level_max"]), (10, 20))
        self.assertEqual((c["speed_standard_min"], c["speed_standard_max"]), (0.5, 2.0))
        self.assertEqual((c["speed_min"], c["speed_max"]), (0.25, 3.0))


class FilterGraphTest(unittest.TestCase):
    def test_no_reverb_has_no_convolution(self):
        graph = effects.filter_graph(Settings(speed=1.2, bass=5), 48000, 100.0)
        self.assertIn("asetrate=48000*1.2", graph)
        self.assertNotIn("afir", graph)
        self.assertTrue(graph.endswith("[out]"))

    def test_reverb_uses_ir_input_and_send_filter(self):
        graph = effects.filter_graph(Settings(reverb=4), 44100, 100.0)
        self.assertIn("[1:a]afir=gtype=none:irnorm=-1", graph)
        self.assertIn(f"highpass=f={effects.REVERB_SEND_LOW_CUT_HZ}", graph)

    def test_fade_starts_before_end(self):
        graph = effects.filter_graph(Settings(), 44100, 10.0)
        self.assertIn("afade=t=out:st=8.000", graph)


class ImpulseResponseTest(unittest.TestCase):
    def test_level_zero_has_no_ir(self):
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
            effects.impulse_response(0, Path(tmp))

    def test_ir_is_stereo_cached_and_deterministic(self):
        with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
            p1 = effects.impulse_response(1, Path(a))
            p2 = effects.impulse_response(1, Path(b))
            self.assertEqual(p1.read_bytes(), p2.read_bytes())
            self.assertEqual(effects.impulse_response(1, Path(a)), p1)
            with wave.open(str(p1)) as w:
                self.assertEqual((w.getnchannels(), w.getsampwidth(), w.getframerate()), (2, 4, 44100))
                expected = int((effects.reverb_params(1)["decay_s"] * 1.1 + effects.REVERB_PREDELAY_S) * 44100)
                self.assertEqual(w.getnframes(), expected)


if __name__ == "__main__":
    unittest.main()
