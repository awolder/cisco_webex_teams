import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./webex-chat-card.js", import.meta.url), "utf8");

function loadCardClass(window = { customCards: [] }, document = {}, fetch = async () => ({
  ok: true,
  text: async () => ".webex-widget { font-size: 16px; }",
})) {
  let CardClass;
  vm.runInNewContext(source, {
    HTMLElement: class {},
    customElements: { define: (_name, klass) => { CardClass = klass; } },
    document,
    window,
    fetch,
    console,
  });
  return CardClass;
}

test("starts the official space widget in message-only mode for the configured room", async () => {
  let widgetConfig;
  const widgetInstance = { spaceWidget: (config) => { widgetConfig = config; } };
  const window = {
    customCards: [],
    webex: { widget: () => widgetInstance },
  };
  const document = {
    querySelector: () => ({ onload: null }),
  };
  const WebexChatCard = loadCardClass(window, document);
  const card = new WebexChatCard();
  card._hass = {};
  card.config = { room_id: "room-123" };
  card._widgetRoot = { hidden: true };
  card._widgetContainer = { setAttribute() {}, style: {}, hidden: true };
  card._authenticateButton = { hidden: false };
  card._authStatus = { textContent: "", setAttribute() {} };
  card._accessToken = "test-access-token";
  card._accessTokenExpiresAt = Date.now() + 300000;
  card._loadWidgetAssets = async () => {};

  await card._initializeWidget();

  assert.equal(widgetConfig.accessToken, "test-access-token");
  assert.equal(widgetConfig.destinationType, "spaceId");
  assert.equal(widgetConfig.destinationId, "room-123");
  assert.equal(widgetConfig.initialActivity, "message");
  assert.deepEqual(JSON.parse(JSON.stringify(widgetConfig.spaceActivities)), {
    files: false,
    meet: false,
    message: true,
    people: false,
  });
  assert.equal(card._widgetReady, true);
});

test("does not open authentication automatically when no valid token exists", () => {
  const WebexChatCard = loadCardClass();
  const card = new WebexChatCard();
  card._hass = {};
  card._authStatus = { textContent: "" };
  card._authenticateButton = { hidden: false };
  card._initializeWidget = () => {
    throw new Error("widget should not initialize without authentication");
  };

  card._renderAuthState();

  assert.equal(card._authenticateButton.hidden, false);
  assert.match(card._authStatus.textContent, /Sign in to Webex/);
});

test("uses the lowercase webex global exposed by the official widget bundle", async () => {
  const widgetInstance = { spaceWidget() {} };
  const window = { customCards: [], webex: { widget: () => widgetInstance } };
  const WebexChatCard = loadCardClass(window, { querySelector: () => ({}) });
  const card = new WebexChatCard();
  card._hass = {};
  card.config = { room_id: "room-123" };
  card._widgetRoot = { hidden: true };
  card._widgetContainer = { style: {}, setAttribute() {} };
  card._authenticateButton = { hidden: false };
  card._authStatus = { textContent: "", setAttribute() {} };
  card._accessToken = "token";
  card._accessTokenExpiresAt = Date.now() + 300000;
  card._loadWidgetAssets = async () => {};

  await card._initializeWidget();

  assert.equal(card._widget, widgetInstance);
  assert.equal(card._widgetReady, true);
});

test("loads the widget stylesheet and waits for an existing pending stylesheet", async () => {
  let insertedLink;
  const WebexChatCard = loadCardClass(
    { customCards: [] },
    { createElement: () => ({}) },
  );
  const card = new WebexChatCard();
  card.shadowRoot = {
    firstChild: null,
    insertBefore: (link) => {
      insertedLink = link;
    },
  };
  const loaded = card._loadStyle("https://example.test/widget.css");
  assert.equal(insertedLink.rel, "stylesheet");
  assert.equal(insertedLink.href, "https://example.test/widget.css");
  insertedLink.onload();
  await loaded;
});

test("stylesheet load errors are reported", async () => {
  const WebexChatCard = loadCardClass(
    { customCards: [] },
    { createElement: () => ({}) },
  );
  const card = new WebexChatCard();
  let insertedLink;
  card.shadowRoot = {
    firstChild: null,
    insertBefore: (link) => {
      insertedLink = link;
    },
  };
  const loading = card._loadStyle("https://example.test/widget.css");
  insertedLink.onerror();
  await assert.rejects(loading, /Unable to load the Webex Space Widget stylesheet/);
});

test("loads the latest Webex Space Widget stylesheet", async () => {
  const WebexChatCard = loadCardClass();
  const card = new WebexChatCard();
  const urls = [];
  card._loadStyle = async (url) => urls.push(url);
  card._loadScript = async (url) => urls.push(url);

  await card._loadWidgetAssets();

  assert.ok(urls.includes("https://code.s4d.io/widget-space/latest/main.css"));
});

test("places the widget in a sized Home Assistant card container", async () => {
  const window = { customCards: [] };
  const document = {
    createElement: (tagName) => ({
      tagName: tagName.toUpperCase(),
      style: {},
      setAttribute() {},
      addEventListener() {},
      appendChild() {},
    }),
  };
  const WebexChatCard = loadCardClass(window, document);
  const card = new WebexChatCard();
  card.config = { height: "700px" };
  card.attachShadow = () => {
    card.shadowRoot = {
      innerHTML: "",
      querySelector: (selector) => selector === ".webex-widget-host"
        ? { style: {}, appendChild() {} }
        : { addEventListener() {}, setAttribute() {} },
      insertBefore() {},
      firstChild: null,
    };
    return card.shadowRoot;
  };

  card._render();

  assert.match(card.shadowRoot.innerHTML, /<ha-card>/);
  assert.equal(card._widgetContainer.style.height, "700px");
  assert.equal(card._widgetContainer.style.width, "100%");
});

test("loads the official CSS into the shadow root used by the widget", async () => {
  const window = { customCards: [] };
  const document = {
    createElement: () => ({}),
  };
  const WebexChatCard = loadCardClass(window, document);
  const card = new WebexChatCard();
  let insertedLink;
  card.shadowRoot = {
    firstChild: null,
    insertBefore: (link) => { insertedLink = link; },
  };

  const loading = card._loadStyle("https://example.test/main.css");

  assert.equal(insertedLink.rel, "stylesheet");
  assert.equal(insertedLink.href, "https://example.test/main.css");
  insertedLink.onload();
  await loading;
});
