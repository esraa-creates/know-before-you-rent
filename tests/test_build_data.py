"""Run:  python3 -m unittest discover tests"""
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build_data as bd


def evaluation(rsn="1", score="90", day="2026-01-01", address="10 MAIN ST", **changes):
    row = {name: "3" for name, _ in bd.ITEM_ORDER}
    row.update({"RSN": rsn, "SITE ADDRESS": address, "YEAR BUILT": 1960, "PROPERTY TYPE": "PRIVATE",
                "CONFIRMED STOREYS": "5", "CONFIRMED UNITS": "40", "EVALUATION COMPLETED ON": day,
                "CURRENT BUILDING EVAL SCORE": score, "CURRENT REACTIVE SCORE": "0"})
    return {**row, **changes}


def registration(rsn="1", **changes):
    row = {name: None for name in bd.REGISTRATION_COLUMNS}
    row.update({"RSN": rsn, "SITE_ADDRESS": "10 MAIN ST"})
    return {**row, **changes}


def run(evaluations, registrations=None):
    return bd.build(evaluations, registrations or [registration()], today=date(2026, 12, 22))


class Items(unittest.TestCase):
    def test_fifty_items_in_the_citys_groups(self):
        self.assertEqual([len(bd.ITEMS[r]) for r in ("high", "moderate", "cosmetic")], [17, 23, 10])
        self.assertEqual(len({name for name, _ in bd.ITEM_ORDER}), 50)


class Tidying(unittest.TestCase):
    def test_addresses(self):
        for raw, expected in {
            "495 WILSON AVE": "495 Wilson Ave", "923-925 WILSON AVE": "923-925 Wilson Ave",
            "22 MC CAUL ST": "22 McCaul St", "370 MCCOWAN RD": "370 McCowan Rd",
            "7 O'HARA AVE": "7 O'Hara Ave", "18 TRETTI WAY - WARD 06": "18 Tretti Way",
            "40 LOWER RIVER ST.": "40 Lower River St", "33 FLAMBOROUGH DR - BLDG A": "33 Flamborough Dr - Bldg A",
            "551 EGLINTON AVE E": "551 Eglinton Ave E", "10 MACEY AVE": "10 Macey Ave",
        }.items():
            self.assertEqual(bd.tidy_address(raw), expected)

    def test_marks_allow_stray_spaces_but_not_surprises(self):
        self.assertEqual([bd.mark(v) for v in (" 3", "1", 0, "N/A", " N/A", None)], ["3", "1", "0", "-", "-", "-"])
        with self.assertRaises(bd.DataProblem):
            bd.mark("7")

    def test_no_air_conditioning_differs_from_not_reported(self):
        self.assertEqual(bd.details(registration(AIR_CONDITIONING_TYPE="NONE"))["air"], "none")
        self.assertIsNone(bd.details(registration())["air"])

    def test_unbelievable_elevator_counts_are_dropped(self):
        cases = [(32, "3", None), (0, "3", None), (0, "-", 0), (0, "0", 0), (2, "3", 2), (None, "-", None)]
        self.assertEqual([bd.believable_elevators(c, m) for c, m, _ in cases], [want for *_, want in cases])

    def test_parking(self):
        kinds = "Underground Garage , Garage accessible thru buildg , Surface Parking"
        self.assertEqual(bd.details(registration(PARKING_TYPE=kinds))["parking"], ["indoor", "outdoor"])
        self.assertEqual(bd.details(registration(PARKING_TYPE="Carport"))["parking"], ["outdoor"])
        self.assertEqual(bd.details(registration())["parking"], [])

    def test_pet_notes(self):
        self.assertEqual(bd.pet_note("NO EXOTIC PETS"), "No exotic pets")
        for useless in ("NONE", "N/A", "NO RESTRICTIONS", "0", None, "CALL 416-555-0100", "A@B.CA",
                        "Call (416) 555-0100", "416 - 555 - 0100", "4165550100", "555-0100"):
            self.assertIsNone(bd.pet_note(useless))


class Building(unittest.TestCase):
    def test_keeps_the_latest_evaluation(self):
        data, _ = run([evaluation(score="95", day="2026-05-01"), evaluation(score="60", day="2024-05-01")])
        self.assertEqual([b["score"] for b in data["buildings"]], [95])

    def test_comparison_ignores_ties(self):
        rows = [evaluation(rsn=str(i), score=s) for i, s in enumerate(["80", "90", "90", "100"], 1)]
        data, _ = run(rows)
        self.assertEqual([(b["higher"], b["lower"]) for b in data["buildings"]], [(75, 0), (25, 25), (25, 25), (0, 75)])

    def test_missing_details_closed_and_unscored(self):
        data, skipped = run([evaluation(rsn="2"), evaluation(rsn="3", address="70 OLD RD--CLOSED")])
        self.assertIsNone(data["buildings"][0]["details"])
        self.assertEqual(skipped, ["70 OLD RD--CLOSED"])
        self.assertEqual([b["id"] for b in data["unscored"]], ["1"])

    def test_an_address_without_a_number_is_skipped(self):
        data, skipped = run([evaluation(rsn="2"), evaluation(rsn="1", address="OLD RD")])
        self.assertEqual([b["id"] for b in data["buildings"]], ["2"])
        self.assertEqual((skipped, data["unscored"]), (["OLD RD"], []))

    def test_a_closed_building_never_comes_back_as_unscored(self):
        data, _ = run([evaluation(rsn="1", address="70 OLD RD--CLOSED")])
        self.assertEqual((data["buildings"], data["unscored"]), ([], []))

    def test_decimal_score_and_deduction(self):
        data, _ = run([evaluation(score="81.1", **{"CURRENT REACTIVE SCORE": "-2"})])
        self.assertEqual((data["buildings"][0]["score"], data["buildings"][0]["deducted"]), (81.1, 2))


class SafetyChecks(unittest.TestCase):
    def good(self, count=3300):
        return run([evaluation(rsn=str(i)) for i in range(1, count + 1)],
                   [registration(rsn=str(i)) for i in range(1, count + 1)])[0]

    def stops(self, data, last=None):
        with self.assertRaises(bd.DataProblem):
            bd.check_result(data, last)

    def test_good_data_passes(self):
        bd.check_result(self.good(), self.good())

    def test_stops_on_bad_data(self):
        self.stops(self.good(100))
        self.stops(self.good(3300), last=self.good(3600))
        for field, value in (("score", 140), ("evaluated", "2031-01-01"), ("address", "")):
            data = self.good()
            data["buildings"][5][field] = value
            self.stops(data)
        data = self.good()
        for b in data["buildings"][:400]:
            b["details"] = None
        self.stops(data)

    def test_stops_on_missing_column(self):
        row = evaluation()
        del row["WINDOWS"]
        with self.assertRaises(bd.DataProblem):
            run([row])

    def test_failed_run_leaves_the_old_file_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            path, real_path, real_download = Path(folder) / "b.json", bd.OUTPUT, bd.download
            path.write_text('{"buildings": []}')
            bd.OUTPUT, bd.download = path, lambda *_: ([], "")
            try:
                with self.assertRaises(SystemExit) as stop:
                    bd.main()
            finally:
                bd.OUTPUT, bd.download = real_path, real_download
            self.assertIn("STOPPED", str(stop.exception.code))
            self.assertEqual(path.read_text(), '{"buildings": []}')


if __name__ == "__main__":
    unittest.main()
