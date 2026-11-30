class WebexChatCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Invalid Webex Chat Card configuration");
    }
    if (config.entity && !String(config.entity).startsWith("sensor.")) {
      throw new Error("Webex Chat Card entity must be a sensor entity");
    }

    this.config = {
      title: "Webex",
      action: "cisco_webex_teams_plus.send_message",
      service: "cisco_webex_teams_plus.send_message",
      placeholder: "Write a message",
      ...config,
    };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this.content) {
      this._render();
    }
    this._update();
  }

  getCardSize() {
    return 6;
  }

  _render() {
    this.innerHTML = `
      <ha-card>
        <style>
          .webex-card {
            --webex-bg: #111214;
            --webex-panel: #1b1c1f;
            --webex-panel-soft: #25262a;
            --webex-border: #3b3d42;
            --webex-text: #f4f4f5;
            --webex-muted: #b7b9bf;
            --webex-accent: #00c6d7;
            --webex-green: #00d084;
            background: linear-gradient(180deg, #202124 0%, #111214 100%);
            color: var(--webex-text);
            border-radius: 14px;
            overflow: hidden;
            min-height: var(--webex-card-height, 620px);
            display: flex;
            flex-direction: column;
            font-family: var(--ha-font-family-body, Arial, sans-serif);
          }

          .header {
            padding: 18px 20px 8px;
          }

          .title-row {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 18px;
            font-weight: 650;
          }

          .star {
            color: var(--webex-muted);
            font-size: 16px;
          }

          .tabs {
            display: flex;
            gap: 10px;
            padding-top: 14px;
            font-size: 12px;
            color: var(--webex-muted);
          }

          .tab {
            border-radius: 7px;
            padding: 6px 10px;
            cursor: pointer;
            user-select: none;
          }

          .tab.active {
            background: #6b6f76;
            color: #fff;
            font-weight: 700;
          }

          .timeline {
            flex: 1;
            padding: 16px 20px;
            overflow-y: auto;
            min-height: 340px;
          }

          .system-message {
            text-align: center;
            color: var(--webex-muted);
            font-size: 12px;
            margin: 4px 0 18px;
          }

          .message {
            display: grid;
            grid-template-columns: 32px 1fr;
            gap: 10px;
            margin-bottom: 16px;
          }

          .avatar {
            width: 30px;
            height: 30px;
            border-radius: 50%;
            background: linear-gradient(135deg, #17a2ff, #9b6bff);
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-size: 12px;
            font-weight: 700;
            position: relative;
          }

          .avatar::after {
            content: "";
            position: absolute;
            width: 9px;
            height: 9px;
            right: -1px;
            bottom: -1px;
            border: 2px solid var(--webex-bg);
            border-radius: 50%;
            background: var(--webex-green);
          }

          .meta {
            display: flex;
            align-items: baseline;
            gap: 7px;
            margin-bottom: 3px;
          }

          .sender {
            font-size: 12px;
            font-weight: 700;
          }

          .time {
            color: var(--webex-muted);
            font-size: 11px;
          }

          .bubble {
            color: var(--webex-text);
            font-size: 13px;
            line-height: 1.45;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
          }

          .empty {
            color: var(--webex-muted);
            font-size: 13px;
            text-align: center;
            margin-top: 80px;
          }

          .person {
            display: grid;
            grid-template-columns: 32px 1fr auto;
            gap: 10px;
            align-items: center;
            padding: 10px 0;
            border-bottom: 1px solid rgba(255, 255, 255, 0.05);
          }

          .person-name {
            font-size: 13px;
            font-weight: 700;
          }

          .person-email {
            color: var(--webex-muted);
            font-size: 11px;
            margin-top: 2px;
          }

          .person-send {
            width: auto;
            height: auto;
            padding: 7px 11px;
            color: #001f25;
            font-size: 12px;
            font-weight: 700;
          }

          .composer {
            border-top: 1px solid var(--webex-border);
            padding: 10px 18px 14px;
            background: rgba(14, 15, 17, 0.86);
          }

          .tools {
            display: flex;
            gap: 16px;
            color: var(--webex-muted);
            padding: 0 0 8px;
          }

          .tools ha-icon {
            --mdc-icon-size: 15px;
          }

          .input-row {
            display: grid;
            grid-template-columns: 1fr auto;
            gap: 10px;
            align-items: center;
          }

          textarea {
            resize: none;
            min-height: 38px;
            max-height: 100px;
            border: 0;
            outline: 0;
            color: var(--webex-text);
            background: transparent;
            font: inherit;
            font-size: 13px;
          }

          textarea::placeholder {
            color: var(--webex-muted);
          }

          button {
            border: 0;
            border-radius: 999px;
            width: 38px;
            height: 38px;
            color: #001f25;
            background: var(--webex-accent);
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
          }

          button[disabled] {
            opacity: 0.45;
            cursor: not-allowed;
          }
        </style>
        <div class="webex-card">
          <div class="header">
            <div class="title-row">
              <span class="room-title"></span>
              <span class="star">☆</span>
            </div>
            <div class="tabs">
              <span class="tab active" data-view="messages">Messages</span>
              <span class="tab people" data-view="people">People</span>
              <span class="tab" data-view="content">Content</span>
              <span class="tab" data-view="meetings">Meetings</span>
            </div>
          </div>
          <div class="timeline"></div>
          <div class="composer">
            <div class="tools">
              <ha-icon icon="mdi:paperclip"></ha-icon>
              <ha-icon icon="mdi:format-text"></ha-icon>
              <ha-icon icon="mdi:emoticon-outline"></ha-icon>
              <ha-icon icon="mdi:at"></ha-icon>
              <ha-icon icon="mdi:image-outline"></ha-icon>
              <ha-icon icon="mdi:file-document-outline"></ha-icon>
            </div>
            <div class="input-row">
              <textarea rows="1"></textarea>
              <button type="button" aria-label="Send message">
                <ha-icon icon="mdi:send"></ha-icon>
              </button>
            </div>
          </div>
        </div>
      </ha-card>
    `;

    this.content = this.querySelector(".webex-card");
    this.titleElement = this.querySelector(".room-title");
    this.peopleElement = this.querySelector(".people");
    this.timelineElement = this.querySelector(".timeline");
    this.inputElement = this.querySelector("textarea");
    this.sendButton = this.querySelector(".input-row button");
    this.activeView = "messages";

    this.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => this._setActiveView(tab.dataset.view));
    });
    this.inputElement.addEventListener("input", () => this._syncSendButton());
    this.inputElement.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        this._sendMessage();
      }
    });
    this.sendButton.addEventListener("click", () => this._sendMessage());
    this._syncSendButton();
  }

  _update() {
    const state = this.config.entity ? this._hass.states[this.config.entity] : this._findWebexRoomSensor();
    if (!state) {
      this.titleElement.textContent = this.config.title;
      this.timelineElement.innerHTML = `<div class="empty">No Cisco Webex Teams Plus chatroom sensor was found. Use the room sensor entity from Settings → Devices & services → Entities.</div>`;
      return;
    }

    const attributes = state.attributes || {};
    const roomTitle = attributes.room_title || this.config.title;
    const people = Array.isArray(attributes.people) ? attributes.people : [];

    this.titleElement.textContent = roomTitle;
    this.peopleElement.textContent = attributes.people_count ? `People (${attributes.people_count})` : "People";
    this.inputElement.placeholder = this._composerPlaceholder(roomTitle);
    this.content.style.setProperty("--webex-card-height", this.config.height || "620px");
    this._renderActiveView(attributes, roomTitle, people);
  }

  _setActiveView(view) {
    this.activeView = view || "messages";
    this.querySelectorAll(".tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.view === this.activeView);
    });
    this._update();
  }

  _renderActiveView(attributes, roomTitle, people) {
    if (this.activeView === "people") {
      this.timelineElement.innerHTML = people.length
        ? people.map((person) => this._personTemplate(person)).join("")
        : `<div class="empty">No people were found for this Webex space.</div>`;
      this._attachPersonSendHandlers();
      return;
    }

    if (this.activeView === "content" || this.activeView === "meetings") {
      this.timelineElement.innerHTML = `<div class="empty">${this._titleCase(this.activeView)} is not available from the Webex API in this Home Assistant card yet.</div>`;
      return;
    }

    const messages = Array.isArray(attributes.messages) ? attributes.messages : [];
    const systemMessage = `<div class="system-message">${this._escape(roomTitle)} added you to this space.</div>`;
    const messageHtml = messages.length
      ? messages.map((message) => this._messageTemplate(message)).join("")
      : `<div class="empty">No recent messages yet. If you just sent one, refresh the room sensor or wait for Home Assistant to poll Webex.</div>`;

    this.timelineElement.innerHTML = systemMessage + messageHtml;
    this.timelineElement.scrollTop = this.timelineElement.scrollHeight;
  }

  _findWebexRoomSensor() {
    return Object.values(this._hass.states).find((state) => {
      const attributes = state.attributes || {};
      return state.entity_id.startsWith("sensor.") && attributes.room_id && Array.isArray(attributes.messages);
    });
  }

  _messageTemplate(message) {
    const sender = message.person_email || "Webex";
    const initials = this._initials(sender);
    const body = message.markdown || message.text || "";
    return `
      <div class="message">
        <div class="avatar">${this._escape(initials)}</div>
        <div>
          <div class="meta">
            <span class="sender">${this._escape(sender)}</span>
            <span class="time">${this._formatTime(message.created)}</span>
          </div>
          <div class="bubble">${this._escape(body)}</div>
        </div>
      </div>
    `;
  }

  _composerPlaceholder(roomTitle) {
    if (this.config.target && String(this.config.target).includes("@")) {
      return `Write a direct message to ${this.config.target}`;
    }
    return this.config.placeholder || `Write a message to ${roomTitle}`;
  }

  _personTemplate(person) {
    const email = person.email || "";
    const name = person.display_name || email || "Webex user";
    return `
      <div class="person">
        <div class="avatar">${this._escape(this._initials(name || email))}</div>
        <div>
          <div class="person-name">${this._escape(name)}</div>
          <div class="person-email">${this._escape(email)}</div>
        </div>
        <button class="person-send" type="button" data-email="${this._escape(email)}" ${email ? "" : "disabled"}>Message</button>
      </div>
    `;
  }

  _attachPersonSendHandlers() {
    this.timelineElement.querySelectorAll(".person-send").forEach((button) => {
      button.addEventListener("click", () => {
        this.config.target = button.dataset.email;
        this._setActiveView("messages");
        this.inputElement.placeholder = `Write a direct message to ${button.dataset.email}`;
        this.inputElement.focus();
      });
    });
  }

  _syncSendButton() {
    this.sendButton.disabled = !this.inputElement.value.trim();
  }

  async _sendMessage() {
    const message = this.inputElement.value.trim();
    if (!message) {
      return;
    }

    this.sendButton.disabled = true;
    const action = this.config.action || this.config.service || "cisco_webex_teams_plus.send_message";
    const [domain, service] = action.split(".");
    const target = this.config.target || this._getRoomId();
    const payload = { message };
    if (target) {
      payload.target = target;
    }

    try {
      await this._hass.callService(domain, service, payload);
      this.inputElement.value = "";
    } finally {
      this._syncSendButton();
    }
  }

  _getRoomId() {
    const state = this.config.entity ? this._hass.states[this.config.entity] : this._findWebexRoomSensor();
    return state?.attributes?.room_id;
  }

  _initials(value) {
    const cleaned = String(value).split("@")[0].replace(/[^a-z0-9]+/gi, " ").trim();
    return cleaned
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "W";
  }

  _titleCase(value) {
    return String(value || "").replace(/^./, (letter) => letter.toUpperCase());
  }

  _formatTime(value) {
    if (!value) {
      return "";
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  _escape(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
}

customElements.define("webex-chat-card", WebexChatCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "webex-chat-card",
  name: "Webex Chat Card",
  description: "Webex-style chat room card for Cisco Webex Teams Plus",
});
