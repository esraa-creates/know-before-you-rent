// Turns one building's data into what its report card says. No page code, so it can be tested alone.
import { GENERAL_QUESTIONS, TOPICS } from "./words.js";

export const MOST_LOOK_OUTS = 4;
export const MOST_DOING_WELL = 3;
const INCOMPLETE = 5; // this many unchecked items means the inspection was not complete
const RISK = { high: 0, moderate: 1, cosmetic: 2 };

/** The City's sign colours and labels. */
export function signFor(score) {
  if (score >= 85) return { colour: "green", label: "Satisfactory" };
  if (score >= 70) return { colour: "yellow", label: "Needs improvement" };
  return { colour: "red", label: "Needs significant improvement" };
}

/** higher and lower are the share of scored buildings (0 to 100) on each side of this one. */
export function compare(higher, lower) {
  if (higher >= 95) return "One of the lowest scores among Toronto rental buildings";
  if (lower >= 95) return "One of the best scores among Toronto rental buildings";
  if (higher >= 55) return `About ${Math.round(higher / 10)} out of 10 rental buildings scored better`;
  if (lower >= 55) return `Scored better than about ${Math.round(lower / 10)} out of 10 rental buildings`;
  return "A middle score for Toronto rental buildings";
}

const sentence = (words) => words.charAt(0).toUpperCase() + words.slice(1);

/** "Lowest mark: windows. Middle mark: doors, intercom." */
function explain(low) {
  return [["1", "Lowest mark"], ["2", "Middle mark"]].flatMap(([mark, label]) => {
    const names = low.filter((item) => item.mark === mark).map((item) => item.words);
    return names.length ? [`${label}: ${names.join(", ")}.`] : [];
  }).join(" ");
}

function goodToKnow(d) {
  if (!d) return null;
  const known = (value, yes, no) => (value === null ? "Not reported" : value ? yes : no);
  const pets = known(d.pets, "Allowed", "Not allowed");
  const visitors = d.visitorParking && d.visitorParking !== "none" ? `, ${d.visitorParking} visitor parking` : "";
  return [
    ["Pets", pets, d.petNote && `Owner’s note: “${d.petNote}”`],
    ["Laundry room", known(d.laundry, d.machines ? `Yes, ${d.machines} machines` : "Yes", "No")],
    ["Air conditioning", { none: "None", central: "Central", "individual units": "In individual units" }[d.air] ?? "Not reported"],
    ["Heating", d.heat ? sentence(d.heat) : "Not reported"],
    ["Elevators", d.elevators === null ? "Not reported" : d.elevators || "None"],
    ["Parking", (d.parking.length ? sentence(d.parking.join(" and ")) : "None listed") + visitors],
    ["Storage or lockers", known(d.storage, "Yes", "No")],
    ["Balconies", known(d.balconies, "Yes", "No")],
    ["Step-free entrance", known(d.stepFreeEntrance, "Yes", "No")],
    ["Separate electricity meter", known(d.ownHydroMeter, "Yes", "No"),
      d.ownHydroMeter && "Ask if you would pay for electricity yourself."],
  ].map(([name, value, note]) => ({ name, value: String(value), note: note || null }));
}

export function buildCard(building, items) {
  const found = new Map(items.map((item, i) => [item.name, { mark: building.marks[i], risk: RISK[item.risk] }]));
  const topics = TOPICS.map((topic, order) => {
    const parts = Object.entries(topic.items).map(([name, words]) => ({ words, ...found.get(name) }));
    const low = parts.filter((part) => part.mark === "1" || part.mark === "2");
    // Marks of 1 first, then the City's risk level. Paperwork always goes last.
    const urgency = Math.min(...low.map((part) => Number(part.mark) * 10 + part.risk)) + (topic.paperwork ? 100 : 0);
    return { ...topic, order, parts, low, urgency };
  });
  const low = topics.filter((topic) => topic.low.length)
    .sort((a, b) => a.urgency - b.urgency || a.order - b.order)
    .map((topic) => ({
      name: topic.name, ask: topic.ask, text: explain(topic.low),
      mark: Number(topic.low.reduce((worst, part) => (part.mark < worst ? part.mark : worst), "3")),
    }));
  const count = (mark) => [...building.marks].filter((m) => m === mark).length;
  const unchecked = topics.flatMap((topic) => topic.parts.filter((part) => part.mark === "0").map((part) => part.words));
  const lookOut = low.slice(0, MOST_LOOK_OUTS);
  return {
    sign: signFor(building.score),
    comparison: compare(building.higher, building.lower),
    deducted: building.deducted,
    incomplete: unchecked.length >= INCOMPLETE,
    counts: {
      marked: count("1") + count("2") + count("3"), lowest: count("1"), middle: count("2"),
      lowestRecords: topics.filter((t) => t.paperwork).flatMap((t) => t.low).filter((part) => part.mark === "1").length,
    },
    lookOut,
    more: low.slice(MOST_LOOK_OUTS),
    unchecked,
    doingWell: topics
      .filter((t) => !t.paperwork && t.parts.some((p) => p.mark === "3") && t.parts.every((p) => "3-".includes(p.mark)))
      .slice(0, MOST_DOING_WELL).map((topic) => topic.name),
    details: goodToKnow(building.details),
    questions: lookOut.length ? lookOut.map((topic) => topic.ask) : GENERAL_QUESTIONS.slice(0, 3),
  };
}

/** How many buildings got each score, with everything under `from` counted together. */
export function spread(buildings, from = 60) {
  const bars = Array.from({ length: 101 - from + 1 }, (_, i) => ({ score: i ? from + i - 1 : null, count: 0 }));
  const barFor = (score) => (score < from ? 0 : Math.floor(score) - from + 1);
  for (const b of buildings) bars[barFor(b.score)].count++;
  return { bars, barFor };
}
