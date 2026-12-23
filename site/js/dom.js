/** Make an element. Text always goes in as text, so nothing typed can become code. */
export function make(tag, attributes = {}, ...children) {
  return fill(document.createElement(tag), attributes, children);
}
/** The same, for drawings. */
export function draw(tag, attributes = {}, ...children) {
  return fill(document.createElementNS("http://www.w3.org/2000/svg", tag), attributes, children);
}
function fill(element, attributes, children) {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children.filter(Boolean));
  return element;
}
export const plural = (count, word) => `${count.toLocaleString("en-CA")} ${word}${count === 1 ? "" : "s"}`;
export const niceDate = (day) => new Date(`${day}T12:00:00`).toLocaleDateString("en-CA", { dateStyle: "long" });
