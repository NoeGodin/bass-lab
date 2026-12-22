import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import library


class LibraryTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        for name in ("b.wav", "A.mp3", "notes.txt", "Rap/c.wav", "Rap/b.wav", ".cache/x.wav"):
            path = self.root / name
            path.parent.mkdir(exist_ok=True)
            path.write_text(name)

    def test_lists_root_then_folders(self):
        songs = library.list_songs(self.root)
        self.assertEqual(list(songs), ["A.mp3", "b.wav", "Rap/b.wav", "Rap/c.wav"])
        self.assertEqual([songs["b.wav"]["folder"], songs["Rap/c.wav"]["folder"]], ["", "Rap"])

    def test_missing_library_is_empty(self):
        self.assertEqual(library.list_songs(self.root / "absent"), {})
        self.assertEqual(library.list_folders(self.root / "absent"), [])

    def test_create_folder_lists_even_when_empty(self):
        self.assertEqual(library.create_folder(self.root, "  Été   2026 "), "Été 2026")
        self.assertEqual(library.list_folders(self.root), ["Rap", "Été 2026"])

    def test_create_rejects_unsafe_or_taken_names(self):
        for bad in ("", " ", "..", ".cache", "a/b", "../x", "a\\b", "a:b", "x" * 61, None, "Rap"):
            with self.assertRaises(ValueError, msg=repr(bad)):
                library.create_folder(self.root, bad)

    def test_move_to_folder_and_back(self):
        self.assertEqual(library.move_songs(self.root, ["A.mp3"], "Rap"), {"A.mp3": "Rap/A.mp3"})
        self.assertEqual((self.root / "Rap/A.mp3").read_text(), "A.mp3")
        self.assertEqual(library.move_songs(self.root, ["Rap/A.mp3"], ""), {"Rap/A.mp3": "A.mp3"})

    def test_move_never_overwrites_and_is_all_or_nothing(self):
        with self.assertRaises(FileExistsError):
            library.move_songs(self.root, ["A.mp3", "b.wav"], "Rap")
        self.assertTrue((self.root / "A.mp3").is_file())
        self.assertEqual((self.root / "Rap/b.wav").read_text(), "Rap/b.wav")

    def test_move_same_name_from_two_folders_is_refused(self):
        library.create_folder(self.root, "Mix")
        with self.assertRaises(FileExistsError):
            library.move_songs(self.root, ["b.wav", "Rap/b.wav"], "Mix")

    def test_move_rejects_unknown_song_or_folder(self):
        for ids, folder in ((["../secret.wav"], "Rap"), (["A.mp3"], "../"), (["A.mp3"], ".cache"), (["A.mp3"], None)):
            with self.assertRaises(KeyError):
                library.move_songs(self.root, ids, folder)

    def test_safe_filename(self):
        self.assertEqual(library.safe_filename("../../Mon son?.WAV"), "Mon son_.wav")
        self.assertIsNone(library.safe_filename("x.exe"))


if __name__ == "__main__":
    unittest.main()
