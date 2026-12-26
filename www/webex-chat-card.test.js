import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./webex-chat-card.js", import.meta.url), "utf8");
const html = readFileSync(new URL("./webex-space-widget.html", import.meta.url), "utf8");
const ORIGIN = "https://ha.test";
const KEY = `cisco-webex-teams-plus:${ORIGIN}:token`;

function setup({ token } = {}) {
  let CardClass;
  const store = {};
  const setToken = (value) => {
    store[KEY] = JSON.stringify({ access_token: value, expires_at: Date.now() + 3600000 });
  };
  if (token) setToken(token);
  const listeners = {};
  const frames = [];
  const withOwner = (el) => { el.classList._owner = el; return el; };
  const element = () => withOwner({
    style: {},
    attributes: {},
    classes: new Set(),
    classList: {
      toggle(name, on) { const c = this._owner.classes; on ? c.add(name) : c.delete(name); },
    },
    children: [],
    setAttribute(k, v) { this.attributes[k] = v; },
    appendChild(child) { this.children.push(child); },
  });
  const window = {
    location: { origin: ORIGIN },
    localStorage: {
      getItem: (k) => store[k] ?? null,
      removeItem: (k) => { delete store[k]; },
    },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  vm.runInNewContext(source, {
    HTMLElement: class {
      attachShadow() {
        const nodes = {};
        this.shadowRoot = { querySelector: (s) => (nodes[s] ??= element()) };
      }
    },
    customElements: { define: (_name, klass) => { CardClass = klass; } },
    document: {
      createElement: () => {
        const frame = {
          ...element(),
          sent: [],
          remove() { this.removed = true; },
        };
        frame.contentWindow = {
          postMessage: (data, origin) => frame.sent.push({ data: { ...data }, origin }),
        };
        frames.push(frame);
        return frame;
      },
    },
    window,
    CSS: { supports: (_p, v) => /^(\d+(\.\d+)?(px|%|vh)|calc\(.*\))$/.test(v) },
  });
  const card = new CardClass();
  card.setConfig({ room_id: "room-123", oauth_url: "/x", oauth_origin: ORIGIN, height: "700px" });
  card.connectedCallback();
  card.hass = {};
  const post = (data, over = {}) => listeners.message({
    data, origin: ORIGIN, source: frames.at(-1)?.contentWindow, ...over,
  });
  return { card, frames, post, listeners, setToken, store };
}

test("asks for sign-in and loads nothing without a token", () => {
  const { card, frames } = setup();
  assert.match(card._authStatus.textContent, /Sign in to Webex/);
  assert.equal(frames.length, 0);
  assert.equal(card._cardElement.style.height, "700px");
});

test("runs the widget in a sized same-origin iframe without leaking the token", () => {
  const { card, frames } = setup({ token: "secret" });
  assert.equal(frames.length, 1);
  assert.match(frames[0].src, /^\/cisco_webex_teams_plus\/webex-space-widget\.html/);
  assert.doesNotMatch(frames[0].src, /secret/);
  assert.equal(card._cardElement.style.height, "700px");
});

test("sends the token and room only when its own frame is ready", () => {
  const { card, frames, post } = setup({ token: "secret" });
  post({ type: "webex-widget-ready" }, { source: {} });
  post({ type: "webex-widget-ready" }, { origin: "https://evil.test" });
  assert.equal(frames[0].sent.length, 0);

  post({ type: "webex-widget-ready" });
  assert.deepEqual(frames[0].sent, [{
    data: { type: "webex-widget-init", accessToken: "secret", roomId: "room-123", theme: "default" },
    origin: ORIGIN,
  }]);
  post({ type: "webex-widget-started" });
  assert.equal(card._authStatus.hidden, true);
});

test("resizes, zooms and follows grid rows without reloading the room", () => {
  const { card, frames } = setup({ token: "secret" });
  const base = { room_id: "room-123", oauth_url: "/x", oauth_origin: ORIGIN };
  card.setConfig({ ...base, width: 300, height: "50vh", zoom: 0.8 });
  assert.equal(card._cardElement.style.maxWidth, "300px");
  assert.equal(card._cardElement.style.height, "50vh");
  assert.equal(frames[0].style.width, "125%");
  assert.equal(frames[0].style.transform, "scale(0.8)");

  card.setConfig({ ...base, grid_options: { rows: 5 } });
  assert.equal(card._cardElement.style.maxWidth, "100%");
  assert.match(card._cardElement.style.height, /^calc\(5 \*/);
  assert.equal(frames.length, 1);

  card.setConfig({ ...base, room_id: "other" });
  assert.equal(frames.length, 2);
  assert.throws(() => card.setConfig({ ...base, width: "wide" }), /width must be/);
  assert.throws(() => card.setConfig({ ...base, zoom: "big" }), /zoom must be/);
  card.setConfig({ ...base, zoom: 0.05 });
  assert.equal(frames.at(-1).style.transform, "scale(0.1)");
  card.setConfig({ ...base, zoom: 9 });
  assert.equal(frames.at(-1).style.width, "50%");
});

test("f1 theme styles the card, reaches the frame and reloads the room", () => {
  const { card, frames, post } = setup({ token: "secret" });
  const base = { room_id: "room-123", oauth_url: "/x", oauth_origin: ORIGIN, title: "Paddock" };
  assert.equal(card._cardElement.classes.has("f1"), false);
  card.setConfig({ ...base, theme: "f1" });
  assert.equal(card._cardElement.classes.has("f1"), true);
  assert.equal(card._headerTitle.textContent, "Paddock");
  assert.equal(frames.length, 2);
  post({ type: "webex-widget-ready" });
  assert.equal(frames[1].sent[0].data.theme, "f1");
  card.setConfig({ ...base, theme: "default" });
  assert.equal(card._cardElement.classes.has("f1"), false);
  assert.throws(() => card.setConfig({ ...base, theme: "neon" }), /theme must be one of default, f1/);
});

test("shows widget errors and does not reload on every hass update", () => {
  const { card, frames, post } = setup({ token: "secret" });
  post({ type: "webex-widget-error", message: "blocked" });
  card.hass = {};
  assert.equal(card._authStatus.textContent, "blocked");
  assert.equal(frames.length, 1);
});

test("reacts to token renewal and sign-out", () => {
  const { card, frames, listeners, setToken, store } = setup({ token: "old" });
  setToken("new");
  listeners.storage({ key: KEY });
  assert.equal(frames[0].removed, true);
  assert.equal(frames.length, 2);

  delete store[KEY];
  listeners.storage({ key: KEY });
  assert.equal(frames[1].removed, true);
  assert.match(card._authStatus.textContent, /Sign in to Webex/);
});

test("frame page starts the official space widget for the requested room", () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const sent = [];
  const parent = { postMessage: (data) => sent.push(data.type) };
  let onMessage;
  let config;
  const window = {
    location: { origin: ORIGIN },
    parent,
    addEventListener: (_type, fn) => { onMessage = fn; },
    webex: { widget: () => ({ spaceWidget: (c) => { config = c; } }) },
  };
  vm.runInNewContext(script, { window, document: { getElementById: () => ({}) } });
  const data = { type: "webex-widget-init", accessToken: "t", roomId: "room-123" };
  onMessage({ origin: "https://evil.test", source: parent, data });
  assert.equal(config, undefined);
  onMessage({ origin: ORIGIN, source: parent, data });
  assert.equal(config.accessToken, "t");
  assert.equal(config.destinationType, "spaceId");
  assert.equal(config.destinationId, "room-123");
  assert.deepEqual(sent, ["webex-widget-ready", "webex-widget-started"]);
});
