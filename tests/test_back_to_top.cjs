"use strict";

const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");

const dist = path.join(__dirname, "../ops-site/dist");
const html = readFileSync(path.join(dist, "index.html"), "utf8");
const script = readFileSync(path.join(dist, "back-to-top.js"), "utf8");
const css = readFileSync(path.join(dist, "ops.css"), "utf8");

function mount({scrollY = 0, innerHeight = 650, reduce = false} = {}) {
  const events = new Map();
  const clicks = new Map();
  const calls = [];
  const motion = {matches: reduce};
  const button = {hidden: true, addEventListener(name, handler) { clicks.set(name, handler); }};
  const header = {focus(options) { calls.push({kind: "focus", ...options}); }};
  const url = "https://delivery.example/?session=2018-03-06&step=4#replay-sessions";
  const window = {
    scrollY, innerHeight, location: new URL(url),
    matchMedia(query) { assert.match(query, /prefers-reduced-motion/); return motion; },
    addEventListener(name, handler, options) {
      if (name === "scroll") assert.equal(options.passive, true);
      events.set(name, handler);
    },
    scrollTo(options) {
      calls.push({kind: "scroll", ...options});
      if (options.behavior === "instant") this.scrollY = options.top;
    },
  };
  const document = {getElementById: id => ({"back-to-top": button, "page-top": header})[id]};
  vm.runInNewContext(script, {window, document});
  return {button, window, calls, motion, url, trigger: type => events.get(type)(), click: () => clicks.get("click")()};
}

test("dashboard contains the initially hidden native button and programmatic focus destination", () => {
  assert.match(html, /<script defer src="\.\/back-to-top\.js"><\/script>/);
  assert.match(html, /<header class="mast" id="page-top" tabindex="-1">/);
  assert.match(html, /<button id="back-to-top" class="back-to-top" type="button" hidden><span aria-hidden="true">↑<\/span> Back to top<\/button>/);
  assert.match(css, /\.back-to-top\{[^}]*position:fixed[^}]*min-height:44px/);
});

test("shows only after meaningful scrolling; respects restored positions and viewport changes", () => {
  const page = mount({scrollY: 649});
  assert.equal(page.button.hidden, true);
  page.window.scrollY++;
  page.trigger("scroll");
  assert.equal(page.button.hidden, false);
  page.window.innerHeight = 700;
  page.trigger("resize");
  assert.equal(page.button.hidden, true);
  page.window.scrollY = 750;
  page.trigger("pageshow");
  assert.equal(page.button.hidden, false);
  assert.equal(mount({scrollY: 399, innerHeight: 350}).button.hidden, true);
});

test("activation restores focus, scrolls smoothly by default and leaves the checkpoint URL alone", () => {
  const page = mount({scrollY: 800});
  page.click();
  assert.deepEqual(page.calls, [{kind: "focus", preventScroll: true}, {kind: "scroll", top: 0, behavior: "smooth"}]);
  assert.equal(page.window.location.href, page.url);
  page.window.scrollY = 0;
  page.trigger("scroll");
  assert.equal(page.button.hidden, true);
});

test("reduced-motion changes take effect at activation and scroll instantly", () => {
  const page = mount({scrollY: 900});
  page.motion.matches = true;
  page.click();
  assert.deepEqual(page.calls.at(-1), {kind: "scroll", top: 0, behavior: "instant"});
  assert.equal(page.button.hidden, true);
  assert.equal(page.window.location.href, page.url);
});
