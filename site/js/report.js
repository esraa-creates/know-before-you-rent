// Draws the report card. What it says is decided in card.js and words.js.
import { buildCard } from "./card.js";
import { draw, make, niceDate, plural } from "./dom.js";

const CITY_REPORT = "https://www.toronto.ca/community-people/housing-shelter/rental-housing-rights-information/housing-property-standards/apartment-building-standards/audits-evaluations/rentsafeto-building-evaluation-report/?id=";
const PER_WINDOW = 10; // buildings per window in the chart

// ---------- The score ----------

function sign(score, { colour, label }) {
  return make("div", { class: `sign ${colour}` },
    make("p", { class: "number" }, String(score)),
    make("p", { class: "out-of" }, "City score out of 100"),
    make("p", { class: "label" }, `${colour[0].toUpperCase()}${colour.slice(1)} sign: ${label.toLowerCase()}`));
}

/** A skyline of scores: one column per score, taller where more buildings got it. */
function chart(building, { bars, barFor }) {
  const step = 14, pane = 4.6, rise = 7;
  const here = barFor(building.score);
  const tallest = Math.max(...bars.map((bar) => Math.ceil(bar.count / PER_WINDOW)));
  const width = bars.length * step, height = tallest * rise + 2;
  const hint = `Each window is about ${PER_WINDOW} buildings. Tap a column, or use the arrow keys, to see its score.`;
  const readout = make("p", {}, hint);
  const name = (bar) => (bar.score === null ? "Under 60" : `Score of ${bar.score}`);

  let picked = null;
  const describe = (i) => `${name(bars[i])}: ${plural(bars[i].count, "building")}${i === here ? ", including this one" : ""}.`;

  const columns = bars.map((bar, i) => {
    const windows = [];
    for (let row = 0; row < Math.ceil(bar.count / PER_WINDOW); row++) {
      for (const side of [0, 1]) {
        windows.push(draw("rect", { class: "pane", x: i * step + 1.6 + side * (pane + 1.6), y: height - (row + 1) * rise, width: pane, height: rise - 2 }));
      }
    }
    const column = draw("g", { class: i === here ? "bar here" : "bar" }, ...windows,
      draw("rect", { class: "hit", x: i * step, y: 0, width: step, height }));
    column.addEventListener("pointerenter", () => pick(i));
    column.addEventListener("pointerdown", () => pick(i));
    return column;
  });
  const top = height - Math.ceil(bars[here].count / PER_WINDOW) * rise;
  const pointer = draw("rect", { class: "pointer", x: (here + .5) * step - .6, y: 0, width: 1.2, height: Math.max(0, top - 4) });
  const picture = draw("svg", { viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" }, pointer, ...columns);

  // Works like a slider, so the arrow keys and screen readers can read each column too.
  const plot = make("div", { class: "plot", tabindex: "0", role: "slider", "aria-label": "Scores across the city",
    "aria-valuemin": "0", "aria-valuemax": String(bars.length - 1) }, picture);
  function pick(i) {
    columns[picked]?.classList.remove("on");
    picked = i;
    columns[picked]?.classList.add("on");
    readout.textContent = i === null ? hint : describe(i);
    plot.setAttribute("aria-valuenow", String(i ?? here));
    plot.setAttribute("aria-valuetext", describe(i ?? here));
  }
  pick(null);
  picture.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") pick(null); });
  plot.addEventListener("blur", () => pick(null));
  plot.addEventListener("keydown", (event) => {
    const now = picked ?? here, last = bars.length - 1;
    const next = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    pick(Math.min(last, Math.max(0, next)));
  });

  // Keep the label on the chart, whichever side the column is on.
  const middle = ((here + .5) / bars.length) * 100;
  const flag = make("span", { style: middle > 50 ? `right:${Math.max(0, 100 - middle - 2)}%` : `left:${Math.max(0, middle - 2)}%` },
    `This building: ${building.score}`);
  const axis = [["Under 60", 0], ...[70, 80, 90].map((score) => [score, ((barFor(score) + .5) / bars.length) * 100]), [100, 100]];
  return make("div", { class: "chart" }, make("div", { class: "flag" }, flag), plot,
    make("div", { class: "axis", "aria-hidden": "true" }, ...axis.map(([text, left]) => make("span", { style: `left:${left}%` }, String(text)))),
    readout);
}

function notes(building, card, today) {
  const age = (new Date(today) - new Date(building.evaluated)) / (365.25 * 24 * 3600 * 1000);
  return make("div", { class: "notes" },
    card.incomplete && make("p", {}, `The inspector couldn’t check ${card.unchecked.length} items, so this score may not tell the whole story.`),
    card.deducted > 0 && make("p", {}, `The score includes a ${card.deducted}-point deduction for recent orders or violation notices from the city.`),
    age > 2 && make("p", {}, "This inspection is more than two years old, so things may have changed."),
    card.sign.colour === "red" && make("p", {}, "The city says a red sign doesn’t mean a building is unsafe or closed. It means the building meets few of the city’s maintenance standards."),
    make("p", {}, `Buildings must post their coloured sign near the main entrance. When you visit, look for a ${card.sign.colour} one.`));
}

// ---------- What to look out for ----------

function lowSummary({ marked, lowest, middle, lowestRecords }) {
  const start = `Inspectors gave ${plural(marked, "item")} a mark from 1 to 3.`;
  if (!lowest) return `${start} None got the lowest mark, and ${middle} got the middle mark.`;
  const records = lowestRecords === 0 ? "" : lowestRecords === lowest
    ? (lowest === 1 ? " The lowest mark was for plans or records, not the building itself." : ` All ${lowest} lowest marks were for plans and records, not the building itself.`)
    : ` ${lowestRecords} of the lowest marks ${lowestRecords === 1 ? "was" : "were"} for plans and records.`;
  return `${start} ${lowest} got the lowest mark${middle ? `, and ${middle} got the middle mark` : ""}.${records}`;
}

function lookOutItem({ name, text, ask, mark }) {
  return make("li", {},
    make("span", { class: "mark", "aria-hidden": "true" }, ...[1, 2, 3].map((n) => make("i", n <= mark ? { class: "on" } : {}))),
    make("div", {}, make("h3", {}, name), make("p", {}, text)),
    make("p", { class: "ask" }, make("b", {}, "Ask the landlord"), ask));
}

function everythingElse({ more, unchecked }) {
  if (!more.length && !unchecked.length) return null;
  const title = more.length ? `${plural(more.length, "more area")} below the top mark` : `${plural(unchecked.length, "item")} the inspector couldn’t check`;
  return make("details", {}, make("summary", {}, title),
    make("ul", {}, ...more.map((topic) => make("li", {}, make("b", {}, `${topic.name}. `), topic.text)),
      unchecked.length > 0 && make("li", {}, make("b", {}, "Couldn’t be checked. "), `${unchecked.join(", ")}.`)));
}

// ---------- Buttons ----------

function actions(building, questions) {
  const said = make("span", { role: "status" });
  const copy = async (text, done) => {
    try {
      await navigator.clipboard.writeText(text);
      said.textContent = done;
    } catch {
      said.textContent = "Your browser didn’t allow copying. Select the text and copy it instead.";
    }
  };
  const list = questions.map((question, i) => `${i + 1}. ${question}`).join("\n");
  const copyButton = make("button", { type: "button" }, "Copy the questions");
  copyButton.addEventListener("click", () => copy(`Questions about ${building.address}\n\n${list}\n\n${location.href}`, "Questions copied."));
  const shareButton = make("button", { type: "button" }, "Copy the link");
  shareButton.addEventListener("click", () => copy(location.href, "Link copied."));
  return make("div", { class: "actions" }, copyButton, shareButton, said);
}

// ---------- The whole card ----------

export function renderReport(building, data, scores) {
  const card = buildCard(building, data.items);
  const size = [building.storeys && plural(building.storeys, "storey"), building.units && plural(building.units, "unit")];
  const facts = [building.built && `Built in ${building.built}`, ...size].filter(Boolean).join(", ");
  return [
    make("p", { class: "facts" }, `${facts}${facts ? ". " : ""}Inspected ${niceDate(building.evaluated)}.`),
    make("section", { class: "score" },
      sign(building.score, card.sign),
      make("div", {}, make("h2", {}, card.comparison), chart(building, scores)),
      notes(building, card, data.built)),

    make("h2", {}, card.lookOut.length ? "Look out for" : "Nothing scored low"),
    card.lookOut.length ? make("p", {}, lowSummary(card.counts))
      : make("p", {}, "Every item the inspectors marked got the top mark. These are still worth asking."),
    card.lookOut.length ? make("ul", { class: "look-out" }, ...card.lookOut.map(lookOutItem))
      : make("ul", { class: "questions" }, ...card.questions.map((question) => make("li", {}, question))),
    everythingElse(card),
    make("p", {}, "Owners must share the score and its details with anyone thinking of renting, so it’s fair to ask."),
    actions(building, card.questions),

    card.doingWell.length > 0 && make("h2", {}, "Doing well"),
    card.doingWell.length > 0 && make("p", {}, `Top marks for ${card.doingWell.map((name) => name.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1")}.`),

    make("h2", {}, "Good to know"),
    card.details ? make("p", {}, "Reported by the owner, not checked by inspectors. Confirm anything that matters to you.")
      : make("p", {}, "The city’s data doesn’t include the owner’s details for this building, such as pets, laundry and parking."),
    card.details && make("dl", { class: "known" }, ...card.details.map(({ name, value, note }) =>
      make("div", {}, make("dt", {}, name), make("dd", {}, value), note && make("small", {}, note)))),

    make("p", {}, "For all 50 items, past scores and closed violations, see ",
      make("a", { href: CITY_REPORT + building.id }, "the city’s full report on this building"), "."),
  ].filter(Boolean);
}
