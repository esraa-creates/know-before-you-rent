"""Download Toronto's apartment building data and save the small file the website uses.

Run:  python3 scripts/build_data.py

What it does, in order:
  1. Download the evaluations (scores) and registrations (building details).
  2. Keep each building's most recent evaluation.
  3. Tidy addresses and details, and join the two on the building ID (RSN).
  4. Work out how each score compares with every other building.
  5. Check the result looks right. If it doesn't, stop and keep the old file.

Uses only Python's standard library, so there is nothing to install.
"""
import json
import os
import re
import statistics
import sys
import time
import urllib.parse
import urllib.request
from bisect import bisect_left, bisect_right
from datetime import date
from pathlib import Path

API = "https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/"
EVALUATIONS = ("apartment-building-evaluation", "Apartment Building Evaluations 2023 - current")
REGISTRATIONS = ("apartment-building-registration", "Apartment Building Registration Data")
OUTPUT = Path(__file__).resolve().parent.parent / "site" / "data" / "buildings.json"

# The 50 things inspectors score, grouped by the City's own risk levels.
ITEMS = {
    "high": [
        "BALCONY GUARDS", "BUILDING EXTERIOR", "CATCH BASINS / STORM DRAINAGE", "COMMON AREA PESTS",
        "COMMON AREA VENTILATION", "ELECTRICAL SERVICES / OUTLETS", "ELEVATOR MAINTENANCE",
        "EMERGENCY CONTACT SIGN", "EXTERIOR DOORS", "EXTERIOR WALKWAYS", "INTERCOM",
        "INT. HANDRAIL / GUARD - SAFETY", "NUMBERING OF PROPERTY", "POOLS", "RETAINING WALLS",
        "STAIRWELL - LANDING AND STEPS", "WINDOWS",
    ],
    "moderate": [
        "ABANDONED EQUIP./DERELICT VEH.", "ACCESSORY BUILDINGS", "CHUTE ROOMS - MAINTENANCE",
        "CLOTHING DROP BOXES", "ELECTRICAL SAFETY PLAN", "ELEVATOR COSMETICS", "EXTERIOR GROUNDS",
        "EXT. RECEPTACLE STORAGE AREA", "GARBAGE/COMPACTOR ROOM", "INTERIOR HALLWAY FLOORS",
        "INT. LOBBY / HALLWAY LIGHTING", "INT. RECEPTACLE STORAGE AREA", "LAUNDRY ROOM", "LOBBY FLOORS",
        "LOBBY - WALLS AND CEILING", "MAIL RECEPTACLES", "OTHER AMENITIES", "PARKING AREAS",
        "STAIRWELL LIGHTING", "STAIRWELL - WALLS AND CEILING", "STORAGE AREAS/LOCKERS MAINT.",
        "TENANT NOTIFICATION BOARD", "VITAL SERVICE PLAN",
    ],
    "cosmetic": [
        "BUILDING CLEANLINESS", "CLEANING LOG", "FENCING", "GRAFFITI", "INT. HALLWAY - WALLS / CEILING",
        "INT. HANDRAIL / GUARD - MAINT.", "MAINTENANCE LOG", "PEST CONTROL LOG",
        "STATE OF GOOD REPAIR PLAN", "TENANT SERVICE REQUEST LOG",
    ],
}
ITEM_ORDER = [(name, risk) for risk, names in ITEMS.items() for name in names]

EVALUATION_COLUMNS = {
    "RSN", "SITE ADDRESS", "YEAR BUILT", "PROPERTY TYPE", "CONFIRMED STOREYS", "CONFIRMED UNITS",
    "EVALUATION COMPLETED ON", "CURRENT BUILDING EVAL SCORE", "CURRENT REACTIVE SCORE",
} | {name for name, _ in ITEM_ORDER}
REGISTRATION_COLUMNS = {
    "RSN", "SITE_ADDRESS", "PETS_ALLOWED", "PET_RESTRICTIONS", "AIR_CONDITIONING_TYPE", "LAUNDRY_ROOM",
    "NO_OF_LAUNDRY_ROOM_MACHINES", "PARKING_TYPE", "VISITOR_PARKING", "HEATING_TYPE", "NO_OF_ELEVATORS",
    "LOCKER_OR_STORAGE_ROOM", "SEPARATE_HYDRO_METER_EACH_UNIT", "BALCONIES", "BARRIER_FREE_ACCESSIBILTY_ENTR",
}

# If the City's data ever fails these, the website keeps its last good file.
MIN_BUILDINGS = 3200
MIN_SHARE_OF_LAST_RUN = 0.95
MIN_SHARE_WITH_DETAILS = 0.95


class DataProblem(Exception):
    """The downloaded data doesn't look right, so nothing should be published."""


# ---------- Download ----------

def call_api(action, **params):
    url = f"{API}{action}?{urllib.parse.urlencode(params)}"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as reply:
                return json.load(reply)["result"]
        except (OSError, ValueError, KeyError) as error:
            if attempt == 2:
                raise DataProblem(f"Could not download {action}: {error}")
            time.sleep(3 * (attempt + 1))


def download(dataset, file_name):
    """Return every row of one file, and the date the City last refreshed it."""
    package = call_api("package_show", id=dataset)
    match = next((r for r in package["resources"] if r["name"] == file_name and r.get("datastore_active")), None)
    if match is None:
        raise DataProblem(f"'{file_name}' is no longer listed on the City's site")
    rows, total = [], None
    while total is None or len(rows) < total:
        page = call_api("datastore_search", resource_id=match["id"], limit=5000, offset=len(rows), sort="_id")
        total = page["total"]
        if not page["records"]:
            break
        rows += page["records"]
    if len(rows) != total:
        raise DataProblem(f"'{file_name}' has {total} rows but only {len(rows)} arrived")
    return rows, (package.get("last_refreshed") or "")[:10]


# ---------- Tidy ----------

def text(value):
    """Clean text, or None when the field is effectively empty."""
    value = re.sub(r"\s+", " ", str(value if value is not None else "")).strip()
    return None if value.upper() in {"", "NONE", "N/A", "NA", "TBD", "NULL"} else value


def whole_number(value):
    value = text(value)
    try:
        return int(float(value)) if value else None
    except ValueError:
        return None


def score_number(value):
    value = text(value)
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise DataProblem(f"Score is not a number: {value!r}")
    return int(number) if number == int(number) else number


def yes_no(value):
    return {"YES": True, "NO": False}.get((text(value) or "").upper())


def tidy_address(raw):
    """'22 MC CAUL ST' -> '22 McCaul St'."""
    address = re.sub(r"\s*-\s*WARD \d+$", "", text(raw) or "", flags=re.I).rstrip(".")
    address = re.sub(r"\bMC (?=[A-Z]{3})", "MC", address)
    words = []
    for word in address.split(" "):
        if re.fullmatch(r"(MC)[A-Z]{3,}", word):
            word = "Mc" + word[2:].capitalize()
        elif re.fullmatch(r"[A-Z]'[A-Z]+", word):
            word = word[:2] + word[2:].capitalize()
        elif re.search(r"\d", word) and not re.fullmatch(r"\d+(ST|ND|RD|TH)", word):
            pass  # house numbers such as 12A or 923-925 stay as they are
        else:
            word = word.capitalize()
        words.append(word)
    return " ".join(words)


def is_closed(raw_address):
    return bool(re.search(r"-\s*CLOSED\s*$", raw_address or "", re.I))


def mark(value):
    """One inspection mark: 1 (lowest) to 3 (highest), 0 = couldn't be checked, - = doesn't apply."""
    value = (text(value) or "-").upper()
    if value not in {"0", "1", "2", "3", "-"}:
        raise DataProblem(f"Unexpected inspection mark: {value!r}")
    return value


AIR = {"NONE": "none", "INDIVIDUAL UNITS": "individual units", "CENTRAL AIR": "central"}
HEAT = {"HOT WATER": "hot water", "FORCED AIR GAS": "forced air", "ELECTRIC": "electric"}
VISITOR = {"UNAVAILABLE": "none", "FREE": "free", "PAID": "paid", "BOTH": "free and paid"}
# Pet notes that add nothing, or just repeat the yes/no answer.
EMPTY_PET_NOTES = {"NO", "YES", "0", "1", "NONE ALLOWED", "NO RESTRICTIONS", "NO RESTRICTION", "NO PETS",
                   "NO PETS ALLOWED", "PETS ALLOWED", "DOGS", "CATS"}


def pet_note(value):
    note = text(value)
    if not note or note.upper() in EMPTY_PET_NOTES or len(note) > 90:
        return None
    if "@" in note or len(re.sub(r"\D", "", note)) >= 7:  # never republish contact details, however they are written
        return None
    return note.capitalize()


def choice(value, options):
    """Look up a fixed list of answers. Here 'NONE' is a real answer, and a blank is not."""
    return None if value is None else options.get(str(value).strip().upper())


def details(row):
    """Building details, as reported by the owner. None means 'not reported'."""
    parking = text(row["PARKING_TYPE"])
    kinds = [k.strip() for k in parking.split(",")] if parking else []
    return {
        "pets": yes_no(row["PETS_ALLOWED"]),
        "petNote": pet_note(row["PET_RESTRICTIONS"]),
        "air": choice(row["AIR_CONDITIONING_TYPE"], AIR),
        "heat": choice(row["HEATING_TYPE"], HEAT),
        "laundry": yes_no(row["LAUNDRY_ROOM"]),
        "machines": whole_number(row["NO_OF_LAUNDRY_ROOM_MACHINES"]) or None,
        "parking": sorted({
            "indoor" if "garage" in k.lower() and "thru" not in k.lower() else "outdoor"
            for k in kinds if "thru" not in k.lower()
        }),
        "visitorParking": choice(row["VISITOR_PARKING"], VISITOR),
        "elevators": whole_number(row["NO_OF_ELEVATORS"]),
        "storage": yes_no(row["LOCKER_OR_STORAGE_ROOM"]),
        "ownHydroMeter": yes_no(row["SEPARATE_HYDRO_METER_EACH_UNIT"]),
        "balconies": yes_no(row["BALCONIES"]),
        "stepFreeEntrance": yes_no(row["BARRIER_FREE_ACCESSIBILTY_ENTR"]),
    }


def believable_elevators(count, elevator_mark):
    """Drop owner-reported counts that can't be right, such as 32, or 0 where one was inspected."""
    if count is None or count > 20 or (count == 0 and elevator_mark in "123"):
        return None
    return count


# ---------- Build ----------

def check_columns(rows, wanted, label):
    if not rows:
        raise DataProblem(f"The {label} file is empty")
    missing = wanted - rows[0].keys()
    if missing:
        raise DataProblem(f"The {label} file is missing: {', '.join(sorted(missing))}")


def is_searchable(address):
    """The website's search needs a number, then a street name. Keep in step with buildIndex in search.js."""
    return bool(re.fullmatch(r"[0-9]+(-[0-9]+)?( [A-Z])? .+", address or ""))


def latest_evaluations(rows):
    latest = {}
    for row in rows:
        key = str(row["RSN"])
        if key not in latest or row["EVALUATION COMPLETED ON"] > latest[key]["EVALUATION COMPLETED ON"]:
            latest[key] = row
    return latest


def build(evaluations, registrations, evaluations_date="", registrations_date="", today=None):
    check_columns(evaluations, EVALUATION_COLUMNS, "evaluation")
    check_columns(registrations, REGISTRATION_COLUMNS, "registration")
    registered = {str(r["RSN"]): r for r in registrations}
    scored, skipped, closed = [], [], set()
    for rsn, row in latest_evaluations(evaluations).items():
        if is_closed(row["SITE ADDRESS"]) or not is_searchable(tidy_address(row["SITE ADDRESS"])):
            skipped.append(row["SITE ADDRESS"])
            closed.add(rsn)
            continue
        scored.append({
            "id": rsn,
            "address": tidy_address(row["SITE ADDRESS"]),
            "type": (text(row["PROPERTY TYPE"]) or "").lower() or None,
            "built": whole_number(row["YEAR BUILT"]),
            "storeys": whole_number(row["CONFIRMED STOREYS"]),
            "units": whole_number(row["CONFIRMED UNITS"]),
            "score": score_number(row["CURRENT BUILDING EVAL SCORE"]),
            "deducted": abs(score_number(row["CURRENT REACTIVE SCORE"])),
            "evaluated": str(row["EVALUATION COMPLETED ON"])[:10],
            "marks": "".join(mark(row[name]) for name, _ in ITEM_ORDER),
            "details": details(registered[rsn]) if rsn in registered else None,
        })
    elevator = [name for name, _ in ITEM_ORDER].index("ELEVATOR MAINTENANCE")
    for b in scored:
        if b["details"]:
            b["details"]["elevators"] = believable_elevators(b["details"]["elevators"], b["marks"][elevator])
    scored.sort(key=lambda b: int(b["id"]))
    scores = sorted(b["score"] for b in scored)
    for building in scored:
        building["higher"] = round(100 * (len(scores) - bisect_right(scores, building["score"])) / len(scores))
        building["lower"] = round(100 * bisect_left(scores, building["score"]) / len(scores))
    known = {b["id"] for b in scored} | closed
    unscored = [
        {"id": rsn, "address": tidy_address(r["SITE_ADDRESS"])}
        for rsn, r in sorted(registered.items(), key=lambda pair: int(pair[0]))
        if rsn not in known and not is_closed(r["SITE_ADDRESS"]) and is_searchable(tidy_address(r["SITE_ADDRESS"]))
    ]
    return {
        "built": (today or date.today()).isoformat(),
        "evaluationsUpdated": evaluations_date,
        "registrationsUpdated": registrations_date,
        "medianScore": statistics.median(scores) if scores else None,
        "items": [{"name": name, "risk": risk} for name, risk in ITEM_ORDER],
        "buildings": scored,
        "unscored": unscored,
    }, skipped


# ---------- Check and save ----------

def check_result(data, last=None):
    buildings = data["buildings"]
    if len(buildings) < MIN_BUILDINGS:
        raise DataProblem(f"Only {len(buildings)} scored buildings; expected at least {MIN_BUILDINGS}")
    if last and len(buildings) < MIN_SHARE_OF_LAST_RUN * len(last["buildings"]):
        raise DataProblem(f"Buildings fell from {len(last['buildings'])} to {len(buildings)}")
    with_details = sum(b["details"] is not None for b in buildings) / len(buildings)
    if with_details < MIN_SHARE_WITH_DETAILS:
        raise DataProblem(f"Only {with_details:.0%} of buildings matched their details")
    for b in buildings:
        if not b["address"]:
            raise DataProblem(f"Building {b['id']} has no address")
        if not 0 <= b["score"] <= 100:
            raise DataProblem(f"{b['address']} has an impossible score: {b['score']}")
        if not re.fullmatch(r"20\d\d-\d\d-\d\d", b["evaluated"]) or b["evaluated"] > data["built"]:
            raise DataProblem(f"{b['address']} has an odd evaluation date: {b['evaluated']}")


def save(data, path):
    """Write to a temporary file first, so a crash can never leave half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(temporary, path)


def main():
    try:
        evaluations, evaluations_date = download(*EVALUATIONS)
        registrations, registrations_date = download(*REGISTRATIONS)
        data, skipped = build(evaluations, registrations, evaluations_date, registrations_date)
        last = json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() else None
        check_result(data, last)
    except DataProblem as problem:
        sys.exit(f"STOPPED, nothing was changed. {problem}")
    save(data, OUTPUT)
    print(f"Saved {len(data['buildings'])} scored buildings and {len(data['unscored'])} without a score")
    print(f"Without details: {sum(b['details'] is None for b in data['buildings'])}")
    print(f"Skipped, closed or no readable address: {', '.join(skipped) or 'none'}")
    print(f"Middle score: {data['medianScore']}. File size: {OUTPUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
