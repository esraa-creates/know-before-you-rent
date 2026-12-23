// Finds buildings from whatever a renter types. No page code in here, so it can be tested alone.
//
// The main rule: never quietly swap in a different building. A typo, a wrong street type or a
// wrong direction can be suggested, but only an exact match opens by itself.

// Every way people write the short words in an address.
const SAME_WORDS = [
  ["ave", "avenue", "av"], ["rd", "road"], ["st", "street", "str", "saint"], ["dr", "drive"],
  ["blvd", "boulevard", "boul"], ["crt", "court", "ct"], ["cres", "crescent", "cr"], ["pl", "place"],
  ["pkwy", "parkway"], ["hts", "heights"], ["gdns", "gardens"], ["crct", "circuit"],
  ["ter", "terrace", "terr"], ["lane", "ln"], ["crcl", "circle", "cir"], ["grv", "grove"],
  ["gt", "gate"], ["way", "wy"], ["sq", "square"], ["trl", "trail"], ["mount", "mt"],
  ["bldg", "building"],
  ["n", "north"], ["s", "south"], ["e", "east"], ["w", "west"],
];
const FORMS = new Map(SAME_WORDS.flatMap((group) => group.map((word) => [word, group])));
const NOT_TYPES = new Set(["mount", "mt", "bldg", "building"]);
const isTypeOrDirection = (word) => FORMS.has(word) && !NOT_TYPES.has(word);

const ONES = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth",
  "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
  "eighteenth", "nineteenth"];
const TENS = { 2: ["twenty", "twentieth"], 3: ["thirty", "thirtieth"], 4: ["forty", "fortieth"] };

/** "25" -> ["twenty", "fifth"], because the City writes "Twenty Fifth St". */
function ordinalWords(number) {
  if (number < 20) return ONES[number] ? [ONES[number]] : null;
  const [tens, exact] = TENS[Math.floor(number / 10)] ?? [];
  if (!tens) return null;
  return number % 10 ? [tens, ONES[number % 10]] : [exact];
}

function words(text) {
  const plain = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['’‘`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const result = [];
  for (const word of plain ? plain.split(" ") : []) {
    const ordinal = word.match(/^(\d{1,2})(st|nd|rd|th)$/);
    const previous = result.at(-1);
    if (ordinal && ordinalWords(+ordinal[1])) result.push(...ordinalWords(+ordinal[1]));
    else if (["mc", "mac", "o", "d"].includes(previous) && /^[a-z]{3,}$/.test(word)) result.push(result.pop() + word);
    else if (word !== "the") result.push(word);
  }
  return result;
}

// ---------- Reading what was typed ----------

const POSTAL = /\b[a-z]\d[a-z]\s*\d[a-z]\d\b|\bm\d[a-z]$/gi;
const UNIT = /(?:^|[\s,])(?:(?:apartment|apt|unit|suite|ste)\b\.?\s*#?\s*|#\s*)[a-z]?\d+[a-z]?\b\s*(?:-\s*)?/gi;
const PLACE = /[\s,]+(?:toronto|scarborough|etobicoke|north york|east york|york|ontario|on|ont|canada)\.?\s*$/i;

/** Split a typed address into its building number and street words. */
export function readQuery(text) {
  let rest = ` ${text.slice(0, 120)}`.replace(/[–—]/g, "-").replace(POSTAL, " ").replace(UNIT, " ");
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(/[\s,]+$/, "").replace(PLACE, "");
  }
  rest = rest.replace(/^[\s,-]+/, "");
  const range = rest.match(/^(\d+)\s*-\s*(\d+)(?=[\s,]|$)/);
  if (range) {
    // "923-925 Wilson" is a range, but "1203-100 Main" is unit 1203 at number 100.
    return { from: +range[1], to: +range[2], letter: "", street: words(rest.slice(range[0].length)) };
  }
  const single = rest.match(/^(\d+)(?:\s?([a-z])(?=[\s,]|$))?(?=[\s,]|$)/i);
  if (!single) return { from: null, to: null, letter: "", street: words(rest) };
  const street = words(rest.slice(single[0].length));
  let letter = (single[2] ?? "").toLowerCase();
  // In "10 E" or "80 W Lodge" the letter is a direction, unless it touches the number.
  if (letter && /\s/.test(single[0]) && "nsew".includes(letter)) {
    street.unshift(letter);
    letter = "";
  }
  return { from: +single[1], to: null, letter, street };
}

// ---------- Comparing words ----------

/** How many single-letter slips separate two words. Swapped neighbours count as one. */
export function slips(a, b) {
  let older = [], old = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(old[j] + 1, row[j - 1] + 1, old[j - 1] + change);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    [older, old] = [old, row];
  }
  return old[b.length];
}

/** 0 = same word, 1 = unfinished word, 5+ = probably a typo, null = different. */
function compareWord(typed, forms, allowTypos) {
  if (forms.includes(typed)) return 0;
  if (forms.some((form) => form.startsWith(typed))) return 1;
  if (!allowTypos || typed.length < 4 || forms.length > 1) return null;
  const count = slips(typed, forms[0]);
  return count <= (typed.length >= 8 ? 2 : 1) ? 5 * count : null;
}

/** Best way to line typed words up with a street name, lowest cost first. Null = not this street. */
function compareStreet(typed, street, allowClose) {
  const best = (i, j) => {
    if (i === typed.length) return { cost: 0, exact: true, close: false };
    let result = null;
    const consider = (next, cost, exact, close) => {
      if (next && (!result || cost + next.cost < result.cost)) {
        result = { cost: cost + next.cost, exact: exact && next.exact, close: close || next.close };
      }
    };
    for (let k = j; k < street.length; k++) {
      const cost = compareWord(typed[i], street[k], allowClose);
      if (cost !== null) consider(best(i + 1, k + 1), cost + (k - j) * (i === 0 ? 3 : 1), cost === 0, cost >= 5);
    }
    // "Main Ave" when it is really Main St: worth suggesting, never worth assuming.
    if (allowClose && i > 0 && isTypeOrDirection(typed[i])) consider(best(i + 1, j), 8, false, true);
    return result;
  };
  return best(0, 0);
}

// ---------- Searching ----------

export function buildIndex(data) {
  const streets = new Map();
  const add = (building, scored) => {
    const parts = building.address?.match(/^(\d+)(?:-(\d+))?(?: ([A-Z]))? (.+)$/);
    if (!parts) return; // one odd address must never stop the whole search
    const [, from, to, letter, name] = parts;
    if (!streets.has(name)) {
      streets.set(name, { name, words: words(name).map((word) => FORMS.get(word) ?? [word]), places: [] });
    }
    streets.get(name).places.push({
      id: building.id, address: building.address, scored,
      from: +from, to: +(to ?? from), letter: (letter ?? "").toLowerCase(),
    });
  };
  const seen = new Set();
  for (const b of data.buildings) { add(b, true); seen.add(b.address); }
  for (const b of data.unscored) {
    if (!seen.has(b.address)) add(b, false);
    seen.add(b.address);
  }
  for (const street of streets.values()) {
    street.places.sort((a, b) => a.from - b.from || a.letter.localeCompare(b.letter));
  }
  return [...streets.values()];
}

/**
 * 0 = exactly this number, 1 = this number with something left out (3015 for "3015 A", 923 for
 * "923-925"), 2 = inside this building's range, 4 = number not finished yet, null = no.
 */
function compareNumber(query, place) {
  const { from, to, letter } = query;
  if (to !== null) {
    if (place.from === from && place.to === to) return 0;
    return to === place.from || to === place.to ? 1 : null; // unit 1203 at number 100
  }
  if (letter && place.letter !== letter) return null;
  if (from === place.from || from === place.to) return place.letter === letter && place.from === place.to ? 0 : 1;
  if (from > place.from && from < place.to && (from - place.from) % 2 === 0) return 2;
  return !letter && String(place.from).startsWith(String(from)) ? 4 : null;
}

/**
 * matches: buildings worth suggesting, best first. "close" marks a guess about the street.
 * open:    the one building to open straight away, or null when the renter should choose.
 * nearby:  covered buildings on the same street, when the number itself isn't covered.
 */
export function search(index, text) {
  const query = readQuery(text);
  const nothing = { matches: [], open: null, nearby: [], street: null };
  if (query.from === null && !query.street.join("").length) return nothing;

  const lookUp = (street, allowClose) => index.flatMap((entry) => {
    const found = compareStreet(street, entry.words, allowClose);
    return found ? [{ entry, ...found }] : [];
  });
  const withNumber = (streets) => streets.flatMap(({ entry, cost, exact, close }) => entry.places.flatMap((place) => {
    const number = query.from === null ? 0 : compareNumber(query, place);
    return number === null ? [] : [{ place, number, cost, exact, close }];
  }));

  let found = lookUp(query.street, false);
  let matches = withNumber(found);
  if (!matches.length) {
    // Nothing fits as typed, so look for typos, the wrong street type, and "Bay View" for "Bayview".
    const similar = lookUp(query.street, true).filter((street) => street.close);
    for (let i = 0; !similar.length && i < query.street.length - 1; i++) {
      const joined = [...query.street];
      joined.splice(i, 2, joined[i] + joined[i + 1]);
      similar.push(...lookUp(joined, false).map((street) => ({ ...street, exact: false, close: true })));
    }
    matches = withNumber(similar).filter((match) => match.number <= 2);
    if (!found.length) found = similar;
  }
  if (!found.length) return nothing;

  matches.sort((a, b) => a.number - b.number || a.cost - b.cost || a.place.from - b.place.from
    || a.place.address.localeCompare(b.place.address));

  // Open a building only if every word typed is in its address and no other building fits as well.
  const sure = matches.filter((match) => match.number <= 1 && match.exact);
  const best = sure.filter((match) => match.number === sure[0].number);
  const open = query.from !== null && query.street.length && best.length === 1 ? best[0].place : null;

  // Streets the renter most likely meant, for "not covered, but these are close by".
  const lowest = Math.min(...found.map((f) => f.cost));
  const likely = found.filter((f) => f.cost === lowest);
  const wanted = query.to ?? query.from;
  const nearby = query.from === null || !query.street.length ? [] : likely
    .flatMap((f) => f.entry.places)
    .sort((a, b) => Math.abs(a.from - wanted) - Math.abs(b.from - wanted))
    .slice(0, 5);
  return { matches, open, nearby, street: likely.length === 1 ? likely[0].entry.name : null };
}
