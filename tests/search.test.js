// Run:  node --test tests/search.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIndex, readQuery, search, slips } from "../site/js/search.js";

const data = JSON.parse(readFileSync(new URL("../site/data/buildings.json", import.meta.url)));
const index = buildIndex(data);
const LONG = { Ave: "Avenue", Rd: "Road", St: "Street", Dr: "Drive", Blvd: "Boulevard", Crt: "Court",
  Cres: "Crescent", Pl: "Place", Pkwy: "Parkway", Hts: "Heights", Gdns: "Gardens", E: "East", W: "West", N: "North" };

// A tiny made-up city, so these tests don't break when the real list changes.
const small = buildIndex({
  buildings: ["80 St Clair Ave E", "80 St Clair Ave W", "100 Main St", "923-925 Wilson Ave", "22 McCaul St",
    "7 O'Hara Ave", "100 Twenty Fifth St", "1 A Elm Grove Ave", "3015 A Queen St E", "3015 D Queen St E",
    "1911 Bayview Ave", "191 Bayview Ave", "103 West Lodge Ave", "10 The East Mall", "95-115 Generation Blvd",
    "15 York St", "1 Elm Grove Ave", "115 Generation Blvd", "100 King St W", "50 King St E"].map((address, i) => ({ id: String(i), address })),
  unscored: [{ id: "99", address: "300 Dufferin St" }],
});
const opens = (text) => search(small, text).open?.address ?? null;
const suggests = (text) => search(small, text).matches.map((m) => m.place.address);

test("opens the building however the address is written", () => {
  for (const [typed, address] of Object.entries({
    "1911 bayview ave": "1911 Bayview Ave", "1911 BAYVIEW AVENUE, Toronto, ON M4G 3E4": "1911 Bayview Ave",
    "1911 bayview": "1911 Bayview Ave", "Unit 1203, 100 Main Street": "100 Main St",
    "1203-100 Main St": "100 Main St", "#5 - 100 main st toronto": "100 Main St", "100 main st apt 4b": "100 Main St",
    "923 wilson ave": "923-925 Wilson Ave", "925 wilson ave": "923-925 Wilson Ave", "923-925 Wilson Ave": "923-925 Wilson Ave",
    "22 mc caul st": "22 McCaul St", "7 ohara ave": "7 O'Hara Ave", "7 O’Hara Ave.": "7 O'Hara Ave",
    "100 25th street": "100 Twenty Fifth St", "1a elm grove ave": "1 A Elm Grove Ave", "1 A Elm Grove": "1 A Elm Grove Ave",
    "80 saint clair avenue west": "80 St Clair Ave W", "103 w lodge ave": "103 West Lodge Ave",
    "1 elm grove ave": "1 Elm Grove Ave", "95-115 generation blvd": "95-115 Generation Blvd",
    "115 generation blvd": "115 Generation Blvd", "10 east mall": "10 The East Mall", "15 york st, north york": "15 York St", "300 dufferin st": "300 Dufferin St",
  })) assert.equal(opens(typed), address, typed);
});

test("asks instead of guessing", () => {
  assert.equal(opens("80 st clair ave"), null);
  assert.deepEqual(suggests("80 st clair ave").slice(0, 2), ["80 St Clair Ave E", "80 St Clair Ave W"]);
  assert.equal(opens("3015 queen st e"), null);
  assert.equal(suggests("3015 queen st e").length, 2);
  for (const [typed, address] of [["100 main ave", "100 Main St"], ["1911 bayveiw ave", "1911 Bayview Ave"],
    ["1911 bay view ave", "1911 Bayview Ave"], ["101 generation blvd", "95-115 Generation Blvd"], ["100 king st e", "100 King St W"]]) {
    assert.equal(opens(typed), null, typed);
    assert.equal(suggests(typed)[0], address, typed);
  }
});

test("an uncovered number never turns into its neighbour", () => {
  const result = search(small, "1913 bayview ave");
  assert.deepEqual([result.open, result.matches.length, result.nearby[0].address], [null, 0, "1911 Bayview Ave"]);
  assert.deepEqual(suggests("924 wilson ave"), []); // the even side of the street
  assert.equal(opens("19 bayview ave"), null);
  assert.deepEqual(search(small, "12 nowhere lane").nearby, []);
});

test("copes with empty, odd and very long input", () => {
  for (const text of ["", "   ", ",,,", "---", "<b>", "m4g", "toronto", "(((", "9".repeat(500), "a ".repeat(500), "شارع"]) {
    assert.doesNotThrow(() => search(small, text), text);
    assert.equal(opens(text), null);
  }
  assert.equal(readQuery("1203-100 Main St").to, 100);
  assert.deepEqual([slips("bayview", "bayveiw"), slips("wilson", "wilsn"), slips("abc", "abc")], [1, 1, 0]);
});

test("every real address opens its own building", () => {
  const all = [...data.buildings, ...data.unscored];
  const wrong = [];
  for (const { address } of all) {
    const long = address.replace(/ (\w+)(?= |$)/g, (m, word, at) => (at > address.indexOf(" ") && LONG[word] ? ` ${LONG[word]}` : m));
    for (const typed of [address, address.toLowerCase(), long, `${address}, Toronto, ON M5V 2T6`, `Unit 7, ${address}`]) {
      const opened = search(index, typed).open?.address;
      if (opened !== address) wrong.push(`${typed} -> ${opened}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${all.length * 5}`);
});

test("one slip in a street name still finds the building", () => {
  let tried = 0, found = 0, wronglyOpened = [];
  for (const { address } of data.buildings) {
    const parts = address.split(" ");
    const at = parts.findIndex((part, i) => i > 0 && part.length >= 5);
    if (at < 0) continue;
    parts[at] = parts[at].slice(0, 2) + parts[at].slice(3); // drop the third letter
    const typed = parts.join(" ");
    const result = search(index, typed);
    tried++;
    if (result.matches.slice(0, 8).some((m) => m.place.address === address)) found++;
    if (result.open && result.open.address !== address) wronglyOpened.push(`${typed} -> ${result.open.address}`);
  }
  console.log(`typos: found ${found} of ${tried}`);
  assert.deepEqual(wronglyOpened, []);
  assert.ok(found / tried > 0.97);
});

test("a wrong direction is a suggestion, and the right street still shows", () => {
  const result = search(small, "100 king st e");
  assert.deepEqual([result.matches[0].close, result.nearby[0].address], [true, "50 King St E"]);
});

test("fast enough to run on every key press", () => {
  const start = performance.now();
  for (const text of ["1", "19", "bay", "1911 bayview", "1911 bayveiw av", "lawrnce", "zzzzzzzz yyyyyyy"]) search(index, text);
  assert.ok((performance.now() - start) / 7 < 50);
});

test("one odd address never stops the search", () => {
  const odd = buildIndex({ buildings: [{ id: "1", address: "Old Rd" }, { id: "2", address: null }, { id: "3", address: "5 New Rd" }], unscored: [] });
  assert.equal(search(odd, "5 new rd").open.id, "3");
});
