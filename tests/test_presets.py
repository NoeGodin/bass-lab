import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import presets
from effects import Settings


class PresetsTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.path = Path(self._tmp.name) / "effect_presets.json"

    def test_empty_until_first_save(self):
        self.assertEqual(presets.load(self.path), {})
        self.assertFalse(self.path.exists())

    def test_save_cleans_name_and_persists(self):
        mine = Settings(speed=0.8, bass=3, reverb=12, muffle=1)
        presets.save(self.path, "  Mon   mix ", mine)
        self.assertEqual(presets.load(self.path), {"Mon mix": mine})

    def test_save_same_name_replaces(self):
        presets.save(self.path, "Rapide", Settings(speed=1.2))
        presets.save(self.path, "Rapide", Settings(speed=1.4))
        self.assertEqual(presets.load(self.path), {"Rapide": Settings(speed=1.4)})

    def test_delete_removes_only_that_preset(self):
        presets.save(self.path, "a", Settings(bass=1))
        presets.save(self.path, "b", Settings(bass=2))
        presets.delete(self.path, "a")
        self.assertEqual(presets.load(self.path), {"b": Settings(bass=2)})

    def test_delete_unknown_raises(self):
        with self.assertRaises(KeyError):
            presets.delete(self.path, "absent")

    def test_unknown_settings_in_file_are_ignored(self):
        self.path.write_text('{"vieux": {"speed": 0.8, "bass": 2, "reverb": 0, "muffle": 0, "vinyl": 5}}')
        self.assertEqual(presets.load(self.path), {"vieux": Settings(speed=0.8, bass=2)})

    def test_rejects_bad_names(self):
        for bad in ("", "   ", "x" * (presets.NAME_MAX + 1), "a\x00b", None, 3):
            with self.assertRaises(ValueError, msg=repr(bad)):
                presets.save(self.path, bad, Settings())

    def test_corrupt_file_is_never_overwritten(self):
        self.path.write_text("{pas du json")
        with self.assertRaises(ValueError):
            presets.save(self.path, "x", Settings())
        self.assertEqual(self.path.read_text(), "{pas du json")


if __name__ == "__main__":
    unittest.main()
