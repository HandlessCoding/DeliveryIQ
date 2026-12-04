"use strict";
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");

const dist = path.join(__dirname, "../ops-site/dist");
const html = readFileSync(path.join(dist, "index.html"), "utf8");
const script = readFileSync(path.join(dist, "site-tour.js"), "utf8");

function setup() {
  const nodes = new Map();
  let focused, anchor;
  function node(id) {
    if (nodes.has(id)) return nodes.get(id);
    const events = new Map(), classes = new Set(), attrs = new Map();
    const element = {
      children: [], hidden: true, hasLayout: true,
      classList: {add: name => classes.add(name), remove: name => classes.delete(name), has: name => classes.has(name)},
      addEventListener: (event, fn) => events.set(event, fn),
      fire: (event, options = {}) => events.get(event)?.({preventDefault() {}, ...options}),
      getClientRects: () => element.hasLayout ? [true] : [],
      setAttribute: (key, val) => attrs.set(key, val), removeAttribute: key => attrs.delete(key),
      matches: () => false, append: child => element.children.push(child),
      before: () => { anchor = id; }, focus: () => { focused = id; }, scrollIntoView() {},
    };
    nodes.set(id, element);
    return element;
  }
  for (const [ , id] of html.matchAll(/\bid="([^"]+)"/g)) {
    node(id);
  }
  const body = node("body"), keys = node("document");
  const document = {
    body, getElementById: id => nodes.get(id), createElement: () => node("chapter-" + nodes.size),
    querySelector: selector => node(selector), querySelectorAll: selector => [node(selector)],
    addEventListener: keys.addEventListener
  };
  vm.runInNewContext(script, {document});
  return {node, body, keys, focused: () => focused, anchor: () => anchor};
}
const click = (app, id) => app.node(id).fire("click");

test("opens six chapters and goes through each of the seventeen steps", () => {
  const app = setup();
  const names = app.node("site-tour-chapters").children.map(b => b.textContent);
  assert.deepEqual(names, ["Daily operations", "Late confirmations", "Alert rules and analyst practice",
    "Delivery Event Replay", "Configurable Replay Sessions", "Incident workbench and data checks"]);
  click(app, "site-tour-open");
  assert.equal(app.focused(), "site-tour-menu-title");
  click(app, "site-tour-begin");
  assert.equal(app.node("site-tour-back").disabled, true);
  assert.equal(app.focused(), "site-tour-step-title");
  assert.equal(app.body.classList.has("site-tour-on"), true);
  const seen = new Set();
  for (let i = 1; i <= 17; i++) {
    assert.equal(app.node("site-tour-progress").textContent, "Step " + i + " of 17");
    assert.equal(app.node(app.anchor()).classList.has("site-tour-target"), true);
    seen.add(app.node("site-tour-step-title").textContent);
    click(app, "site-tour-next");
  }
  assert.equal(seen.size, 17);
  assert.equal(app.body.classList.has("site-tour-on"), false);
  assert.equal(app.node("site-tour-nav").hidden, true);
  assert.equal(app.node("#tour-method").classList.has("site-tour-target"), false);
  assert.equal(app.focused(), "#tour-method");
});

test("supports jumping, reversing, unloaded sessions, Escape and the standalone Rio tour", () => {
  const app = setup();
  app.node("#replay-session-result > .scenario-toolbar").hasLayout = false;
  click(app, "site-tour-open");
  app.node("site-tour-chapters").children[4].fire("click");
  assert.equal(app.anchor(), "#replay-session-form");
  click(app, "site-tour-next");
  assert.equal(app.anchor(), "replay-session-form");
  assert.equal(app.node("replay-session-form").classList.has("site-tour-target"), true);
  click(app, "site-tour-back");
  assert.equal(app.node("replay-session-form").classList.has("site-tour-target"), false);
  assert.equal(app.node("#replay-session-form").classList.has("site-tour-target"), true);
  app.keys.fire("keydown", {key:"Escape"});
  assert.equal(app.node("#replay-session-form").classList.has("site-tour-target"), false);
  click(app, "site-tour-open");
  click(app, "site-tour-begin");
  click(app, "replay-session-guide-open");
  assert.equal(app.body.classList.has("site-tour-on"), false);
  assert.equal(app.node("site-tour-menu").hidden, true);
});
