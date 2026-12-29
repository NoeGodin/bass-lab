import sys
import tempfile
import unicodedata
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

    def test_added_date_survives_a_move(self):
        added = library.list_songs(self.root)["A.mp3"]["added"]
        self.assertGreater(added, 0)
        library.move_songs(self.root, ["A.mp3"], "Rap")
        self.assertEqual(library.list_songs(self.root)["Rap/A.mp3"]["added"], added)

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
        self.assertEqual(library.move_songs(self.root, ["A.mp3"], "Rap"), ({"A.mp3": "Rap/A.mp3"}, []))
        self.assertEqual((self.root / "Rap/A.mp3").read_text(), "A.mp3")
        self.assertEqual(library.move_songs(self.root, ["Rap/A.mp3"], ""), ({"Rap/A.mp3": "A.mp3"}, []))

    def test_move_leaves_duplicates_in_place_and_moves_the_rest(self):
        self.assertEqual(library.move_songs(self.root, ["A.mp3", "b.wav"], "Rap"), ({"A.mp3": "Rap/A.mp3"}, ["b"]))
        self.assertEqual((self.root / "b.wav").read_text(), "b.wav")
        self.assertEqual((self.root / "Rap/b.wav").read_text(), "Rap/b.wav")

    def test_move_same_title_from_two_folders_keeps_only_the_first(self):
        library.create_folder(self.root, "Mix")
        moved, skipped = library.move_songs(self.root, ["b.wav", "Rap/b.wav"], "Mix")
        self.assertEqual((moved, skipped), ({"b.wav": "Mix/b.wav"}, ["b"]))
        self.assertTrue((self.root / "Rap/b.wav").is_file())

    def test_same_title_is_a_duplicate_whatever_the_format_case_or_accents(self):
        (self.root / "Rap/a.WAV").write_text("autre format")
        self.assertEqual(library.move_songs(self.root, ["A.mp3"], "Rap"), ({}, ["A"]))
        library.add_song(self.root, "", "\u00c9t\u00e9.mp3", b"x")
        with self.assertRaises(FileExistsError):
            library.add_song(self.root, "", "e\u0301te\u0301.wav", b"y")

    def test_move_within_its_own_folder_changes_nothing(self):
        self.assertEqual(library.move_songs(self.root, ["A.mp3"], ""), ({}, []))

    def test_add_song_never_overwrites(self):
        self.assertEqual(library.add_song(self.root, "Rap", "new.mp3", b"son"), "Rap/new.mp3")
        with self.assertRaises(FileExistsError):
            library.add_song(self.root, "Rap", "new.mp3", b"autre")
        self.assertEqual((self.root / "Rap/new.mp3").read_bytes(), b"son")
        with self.assertRaises(KeyError):
            library.add_song(self.root, "../", "new.mp3", b"son")

    def test_move_rejects_unknown_song_or_folder(self):
        for ids, folder in ((["../secret.wav"], "Rap"), (["A.mp3"], "../"), (["A.mp3"], ".cache"), (["A.mp3"], None)):
            with self.assertRaises(KeyError):
                library.move_songs(self.root, ids, folder)

    def test_safe_filename(self):
        self.assertEqual(library.safe_filename("../../Mon son?.WAV"), "Mon son_.wav")
        self.assertIsNone(library.safe_filename("x.exe"))

    def test_safe_filename_keeps_accents_and_punctuation(self):
        decomposed = unicodedata.normalize("NFD", "Céline, c'est l'été !.mp3")
        self.assertEqual(library.safe_filename(decomposed), "Céline, c'est l'été !.mp3")


if __name__ == "__main__":
    unittest.main()
