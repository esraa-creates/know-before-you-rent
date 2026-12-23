// Run:  node --test tests/card.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCard, compare, signFor, spread } from "../site/js/card.js";
import { TOPICS } from "../site/js/words.js";

const data = JSON.parse(readFileSync(new URL("../site/data/buildings.json", import.meta.url)));
const { items, buildings } = data;
/** A building with every mark at 3, except the ones given. */
const building = (marks = {}, more = {}) => ({
  marks: items.map((item) => marks[item.name] ?? "3").join(""), score: 90, higher: 50, lower: 40, deducted: 0, details: null, ...more,
});
const lookOut = (marks) => buildCard(building(marks), items).lookOut.map((topic) => topic.name);

test("every inspection item belongs to exactly one topic", () => {
  const used = TOPICS.flatMap((topic) => Object.keys(topic.items));
  assert.deepEqual([...used].sort(), items.map((item) => item.name).sort());
  assert.ok(TOPICS.every((topic) => topic.name && topic.ask.endsWith("?")));
});

test("the City's sign colours", () => {
  assert.deepEqual([100, 85, 84, 70, 69, 11].map((s) => signFor(s).colour), ["green", "green", "yellow", "yellow", "red", "red"]);
});

test("the comparison never contradicts the numbers", () => {
  assert.equal(compare(89, 10), "About 9 out of 10 rental buildings scored better");
  assert.equal(compare(3, 88), "Scored better than about 9 out of 10 rental buildings");
  assert.equal(compare(48, 44), "A middle score for Toronto rental buildings");
  assert.equal(compare(100, 0), "One of the lowest scores among Toronto rental buildings");
  for (const b of buildings) {
    const text = compare(b.higher, b.lower);
    if (/scored better$|lowest/.test(text)) assert.ok(b.higher > b.lower, b.address);
    if (/^Scored better|best/.test(text)) assert.ok(b.lower > b.higher, b.address);
  }
});

test("lowest marks first, then the City's risk level, paperwork last", () => {
  assert.deepEqual(lookOut({ "WINDOWS": "2", "FENCING": "1", "PARKING AREAS": "1", "RETAINING WALLS": "1", "CLEANING LOG": "1" }),
    ["Outside of the building", "Parking areas", "Walkways and grounds", "Windows"]);
  assert.deepEqual(lookOut({ "CLEANING LOG": "1", "GRAFFITI": "2" }), ["Cleanliness", "Building plans and records"]);
});

test("related items are one entry, in plain words", () => {
  const card = buildCard(building({ "STAIRWELL LIGHTING": "2", "STAIRWELL - LANDING AND STEPS": "1", "INT. HANDRAIL / GUARD - MAINT.": "2" }), items);
  assert.equal(card.lookOut.length, 1);
  assert.equal(card.lookOut[0].text, "Lowest mark: steps and landings. Middle mark: stairwell lighting, handrail upkeep.");
  assert.equal(card.lookOut[0].mark, 1);
});

test("counts low marks for records separately", () => {
  const { counts } = buildCard(building({ "CLEANING LOG": "1", "PEST CONTROL LOG": "1", "WINDOWS": "1", "FENCING": "2" }), items);
  assert.deepEqual(counts, { marked: 50, lowest: 3, middle: 1, lowestRecords: 2 });
});

test("nothing low, not applicable and couldn't check", () => {
  const clean = buildCard(building({ "POOLS": "-" }), items);
  assert.deepEqual([clean.lookOut.length, clean.questions.length, clean.doingWell.length], [0, 3, 3]);
  const partial = buildCard(building({ "COMMON AREA PESTS": "0", "ELEVATOR MAINTENANCE": "-", "ELEVATOR COSMETICS": "-" }), items);
  assert.deepEqual(partial.unchecked, ["pests"]);
  assert.equal(partial.incomplete, false);
  assert.ok(!partial.doingWell.includes("Pest control in shared areas") && !partial.doingWell.includes("Elevators"));
});

test("every real building makes a sensible card", () => {
  for (const b of buildings) {
    const card = buildCard(b, items);
    const { lowest, middle } = card.counts;
    assert.equal(card.lookOut.length === 0, lowest + middle === 0, b.address);
    assert.ok(card.questions.length >= 1 && card.questions.length <= 4);
    assert.ok(!/undefined|null|NaN/.test(JSON.stringify([card.lookOut, card.more, card.doingWell, card.questions, (card.details ?? []).map((d) => d.value)])), b.address);
    const names = [...card.lookOut, ...card.more].map((topic) => topic.name);
    assert.ok(card.doingWell.every((name) => !names.includes(name)), b.address);
    if (lowest) assert.ok(card.lookOut[0].mark === 1 || [...card.lookOut, ...card.more].at(-1).mark === 1, b.address);
  }
});

test("the chart counts every building once", () => {
  const { bars, barFor } = spread(buildings);
  assert.equal(bars.reduce((sum, bar) => sum + bar.count, 0), buildings.length);
  assert.deepEqual([barFor(11), barFor(59.9), barFor(60), barFor(100), bars.length], [0, 0, 1, 41, 42]);
});
