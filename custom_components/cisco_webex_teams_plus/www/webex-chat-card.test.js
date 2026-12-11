import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./webex-chat-card.js", import.meta.url), "utf8");

class FakeElement {
  constructor() {
    this.children = [];
    this.scrollHeight = 0;
    this.scrollTop = 0;
    this.innerHTML = "";
  }

  querySelector(selector) {
    return this.children.find((child) => child.className === selector.slice(1)) || null;
  }

  prepend(child) {
    this.children.unshift(child);
  }
}

function loadCardClass(window = { customCards: [] }) {
  let CardClass;
  const document = {
    createElement: () => ({ className: "", textContent: "" }),
    head: { appendChild() {} },
  };
  vm.runInNewContext(source, {
    HTMLElement: class {},
    customElements: { define: (_name, klass) => { CardClass = klass; } },
    document,
    window,
    globalThis: { Webex: window.Webex },
  });
  return CardClass;
}

test("renders wrapped SDK history in chronological order", async () => {
  const WebexChatCard = loadCardClass();
  const card = new WebexChatCard();
  card.config = { room_id: "room-1" };
  card.timelineElement = new FakeElement();
  card._webex = {
    messages: {
      list: async () => ({ body: { items: [
        { id: "later", roomId: "room-1", personEmail: "second@example.com", text: "Second", created: "2026-12-11T12:00:00Z" },
        { id: "earlier", roomId: "room-1", personEmail: "first@example.com", text: "First", created: "2026-12-11T11:00:00Z" },
      ] } }),
    },
  };

  await card._fetchMessages();

  assert.deepEqual(card._messages.map((message) => message.id), ["earlier", "later"]);
  assert.match(card.timelineElement.innerHTML, /First[\s\S]*Second/);
});

test("shows API errors instead of reporting an empty history", async () => {
  const WebexChatCard = loadCardClass();
  const card = new WebexChatCard();
  card.config = { room_id: "room-1" };
  card.timelineElement = new FakeElement();
  card._webex = { messages: { list: async () => { throw new Error("403 Forbidden"); } } };

  await assert.rejects(card._fetchMessages(), /403 Forbidden/);
  card._showError(new Error("403 Forbidden"), "Unable to load Webex messages");

  assert.equal(card.timelineElement.querySelector(".error").textContent, "403 Forbidden");
  assert.doesNotMatch(card.timelineElement.innerHTML, /Unable to refresh Webex messages/);
});

test("initializes the Webex SDK with an access-token credential object", async () => {
  let initOptions;
  const webexClient = { ready: Promise.resolve() };
  const WebexChatCard = loadCardClass({
    Webex: {
      init: (options) => {
        initOptions = options;
        return webexClient;
      },
    },
  });
  const card = new WebexChatCard();
  card._accessToken = "token-value";
  card._accessTokenExpiresAt = Date.now() + 300000;
  const client = await card._createWebexClient();

  assert.equal(client, webexClient);
  assert.deepEqual(JSON.parse(JSON.stringify(initOptions)), {
    credentials: { access_token: "token-value" },
  });
});
