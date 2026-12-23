import { buildIndex, search } from "./search.js";
import { make, niceDate, plural } from "./dom.js";
import { spread } from "./card.js";
import { renderReport } from "./report.js";
import { GENERAL_QUESTIONS } from "./words.js";

const MOST_SUGGESTIONS = 7;
const HINT = "Try a number and street, like 1911 Bayview Ave.";
const $ = (selector) => document.querySelector(selector);
const form = $("#search"), input = $("#address"), list = $("#suggestions"), status = $("#status");
const home = $("#home"), result = $("#result");

let index = null, buildings = new Map(), unscored = new Map();
let data = null, scores = null;
let shown = [], active = -1, waiting = false, failed = false;

function summary(id) {
  const b = buildings.get(id);
  if (!b) return "No score yet";
  return [b.storeys && plural(b.storeys, "storey"), b.units && plural(b.units, "unit")].filter(Boolean).join(", ");
}

// ---------- Suggestions ----------

function closeList() {
  list.hidden = true;
  active = -1;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function choose(position) {
  active = position;
  [...list.children].forEach((item, i) => item.setAttribute("aria-selected", String(i === active)));
  if (active < 0) return input.removeAttribute("aria-activedescendant");
  input.setAttribute("aria-activedescendant", list.children[active].id);
  list.children[active].scrollIntoView({ block: "nearest" });
}

function suggest() {
  if (failed) return;
  const text = input.value.trim();
  if (!index || !text) {
    closeList();
    status.textContent = index || !text ? HINT : "Loading the building list…";
    return;
  }
  const { matches, nearby } = search(index, text);
  shown = matches.slice(0, MOST_SUGGESTIONS).map((match) => match.place);
  list.replaceChildren(...shown.map((place, i) => make("li", { id: `option-${i}`, role: "option", "aria-selected": "false" },
    make("span", {}, place.address), make("small", {}, summary(place.id)))));
  closeList();
  list.hidden = !shown.length;
  input.setAttribute("aria-expanded", String(shown.length > 0));

  if (!matches.length) {
    status.textContent = nearby.length ? "That number isn’t in the data. Press Check building to see others on this street."
      : "No match yet. Check the spelling, or keep typing.";
  } else if (matches[0].close) status.textContent = "No exact match. Did you mean one of these?";
  else if (matches.length > shown.length) status.textContent = `${plural(matches.length, "building")} match. Keep typing to narrow it down.`;
  else status.textContent = `${plural(matches.length, "building")} match${matches.length === 1 ? "es" : ""}.`;
}

// ---------- Screens ----------

// Each step in the browser's history remembers how many steps deep it is, how far down the page
// the renter was, and what they searched for. That is what makes Back behave.
const here = () => history.state ?? { depth: 0 };

/** Open a screen as a new step, so Back returns to this one. */
function goTo(hash, search) {
  if (hash === location.hash && search === here().search) return route();
  history.replaceState({ ...here(), scroll: scrollY }, "");
  const atHome = !location.hash || location.hash === "#/";
  const { depth, homeAt } = here();
  history.pushState({ depth: depth + 1, homeAt: atHome ? depth : homeAt, from: location.hash || "#/", search }, "", hash);
  route();
}

/** Return to the search page by going back to it, so it isn't added to the history again. */
function goHome() {
  const { depth, homeAt } = here();
  if (homeAt !== undefined && homeAt < depth) return history.go(homeAt - depth);
  history.replaceState({ depth, homeAt: depth }, "", "#/");
  input.value = "";
  route();
}
const openBuilding = (id) => goTo(`#/building/${id}`);

function placeList(places) {
  return make("ul", { class: "places" }, ...places.map((place) => make("li", {},
    make("a", { href: `#/building/${place.id}` }, place.address, make("small", {}, summary(place.id))))));
}

function show(title, ...children) {
  const heading = make("h1", { tabindex: "-1" }, title);
  const fromList = here().from === "#/search";
  const back = make("button", { type: "button", class: "back" }, fromList ? "Back to the list" : "New search");
  back.addEventListener("click", () => (fromList ? history.back() : goHome()));
  result.replaceChildren(back, heading, ...children.filter(Boolean));
  result.hidden = false;
  home.hidden = true;
  $("label").textContent = "Check another address";
  $("#skyline").hidden = true;
  document.title = `${title} | Know Before You Rent`;
  input.value = "";
  status.textContent = "";
  closeList();
  heading.focus({ preventScroll: true });
  scrollTo(0, here().scroll ?? 0);
}

function showHome() {
  result.hidden = true;
  home.hidden = false;
  $("label").textContent = "Building address";
  $("#skyline").hidden = false;
  scrollTo(0, 0);
  document.title = "Know Before You Rent, Toronto";
  suggest();
}

function showBuilding(id) {
  const b = buildings.get(id), waitingForScore = unscored.get(id);
  if (waitingForScore) {
    return show(waitingForScore.address,
      make("p", {}, "This building is registered with the city, but the city’s data doesn’t have a score for it yet."),
      make("p", {}, "You can call 311 and ask when it was last inspected."));
  }
  if (!b) return show("We couldn’t find that building", make("p", {}, "The link may be old. Search for the address below."));
  show(b.address, ...renderReport(b, data, scores));
}

function showNotFound(typed) {
  const { matches, nearby, street } = search(index, typed);
  if (matches.length && !matches[0].close) {
    const some = matches.slice(0, 12);
    return show("Which building do you mean?",
      make("p", {}, matches.length > some.length
        ? `${plural(matches.length, "building")} match “${typed}”. Here are the first ${some.length}. Add the full number and street to narrow it down.`
        : `${plural(matches.length, "building")} match${matches.length === 1 ? "es" : ""} “${typed}”.`),
      placeList(some.map((match) => match.place)));
  }
  const guesses = matches.slice(0, 5).map((match) => match.place);
  const others = nearby.filter((place) => !guesses.includes(place));
  show(`We couldn’t find ${typed}`,
    guesses.length ? make("h2", {}, "Did you mean") : null, guesses.length ? placeList(guesses) : null,
    make("p", {}, "Check the number and spelling first. A corner building may be listed under its other street."),
    make("h2", {}, "Why it might be missing"),
    make("p", {}, "The city’s scores cover rental buildings with at least 3 storeys and 10 units. Condos, townhouses, basement apartments and units in houses aren’t included."),
    make("p", {}, "Being missing isn’t a good or a bad sign. It only means there’s no score to show you."),
    others.length ? make("h2", {}, street ? `Covered buildings on ${street}` : "Covered buildings on similar streets") : null,
    others.length ? placeList(others) : null,
    make("h2", {}, "Questions for any rental"),
    make("ul", { class: "questions" }, ...GENERAL_QUESTIONS.map((question) => make("li", {}, question))));
}

function route() {
  if (!index) return;
  const id = location.hash.match(/^#\/building\/(\d+)$/)?.[1];
  if (id) showBuilding(id);
  else if (location.hash === "#/search" && here().search) showNotFound(here().search);
  else showHome();
}

// ---------- Typing, clicking and keys ----------

function submit() {
  if (failed) return;
  const text = input.value.trim();
  if (!text) {
    status.textContent = "Type an address first, like 1911 Bayview Ave.";
    return input.focus();
  }
  if (!index) {
    waiting = true;
    status.textContent = "Loading the building list…";
    return;
  }
  const { open } = search(index, text);
  if (open) openBuilding(open.id);
  else goTo("#/search", text);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (active >= 0) openBuilding(shown[active].id);
  else submit();
});
input.addEventListener("input", suggest);
// Addresses after # choose the screen, so the skip link must not change it.
$(".skip").addEventListener("click", (event) => {
  event.preventDefault();
  input.focus();
});
input.addEventListener("keydown", (event) => {
  if (event.key === "Escape") return closeList();
  if (!["ArrowDown", "ArrowUp"].includes(event.key) || !shown.length || !input.value.trim()) return;
  event.preventDefault();
  if (list.hidden) { list.hidden = false; input.setAttribute("aria-expanded", "true"); }
  const last = shown.length - 1;
  if (event.key === "ArrowDown") choose(active === last ? -1 : active + 1);
  else choose(active === -1 ? last : active - 1);
});
list.addEventListener("mousedown", (event) => event.preventDefault()); // keep the cursor in the box
list.addEventListener("click", (event) => {
  const item = event.target.closest("li");
  if (item) openBuilding(shown[[...list.children].indexOf(item)].id);
});
input.addEventListener("blur", closeList);
history.scrollRestoration = "manual"; // the page is redrawn on Back, so we put the scroll back ourselves
addEventListener("pagehide", () => history.replaceState({ ...here(), scroll: scrollY }, ""));
addEventListener("popstate", () => { // Back, Forward, or an edited address
  input.value = "";
  route();
});
addEventListener("click", (event) => {
  const link = event.target.closest?.('a[href^="#/"]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return; // let people open new tabs
  event.preventDefault();
  if (link.getAttribute("href") === "#/") goHome();
  else goTo(link.getAttribute("href"));
});

// ---------- Loading ----------

async function load() {
  try {
    const reply = await fetch("data/buildings.json");
    if (!reply.ok) throw new Error(`Server said ${reply.status}`);
    data = await reply.json();
    scores = spread(data.buildings);
    data.buildings.forEach((b) => buildings.set(b.id, b));
    data.unscored.forEach((b) => unscored.set(b.id, b));
    index = buildIndex(data);
    $("#updated").textContent = `City data as of ${niceDate(data.evaluationsUpdated || data.built)}.`;
  } catch (error) {
    console.error(error);
    failed = true;
    const retry = make("button", { type: "button", class: "retry" }, "Try again");
    retry.addEventListener("click", () => location.reload());
    status.replaceChildren("The building list didn’t load. Check your connection. ", retry);
    return;
  }
  route();
  if (waiting) submit();
}
load();
