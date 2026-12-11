class WebexChatCard extends HTMLElement {
  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Invalid Webex Chat Card configuration");
    }
    if (!config.room_id || typeof config.room_id !== "string") {
      throw new Error("Webex Chat Card requires a room_id");
    }
    if (!config.oauth_url || !config.oauth_origin) {
      throw new Error("Webex Chat Card requires oauth_url and oauth_origin");
    }

    this.config = {
      title: "Webex",
      placeholder: "Write a message",
      ...config,
    };
    this._restoreCachedAccessToken();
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

          .refresh-button {
            margin-left: auto;
            width: 34px;
            height: 34px;
            color: var(--webex-text);
            background: transparent;
          }

          .timeline {
            flex: 1;
            padding: 16px 20px;
            overflow-y: auto;
            min-height: 340px;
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

          .error {
            color: var(--error-color, #f28b82);
            font-size: 13px;
            margin: 8px 0;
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
              <button class="refresh-button" type="button" aria-label="Refresh messages" title="Refresh messages">
                <ha-icon icon="mdi:refresh"></ha-icon>
              </button>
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
    this.timelineElement = this.querySelector(".timeline");
    this.inputElement = this.querySelector("textarea");
    this.sendButton = this.querySelector(".input-row button");
    this.querySelector(".refresh-button").addEventListener("click", () => this._refreshMessages());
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
    if (!this._hass) return;
    const roomTitle = this.config.title || "Webex";
    this.titleElement.textContent = roomTitle;
    this.inputElement.placeholder = this.config.placeholder || `Write a message to ${roomTitle}`;
    this.content.style.setProperty("--webex-card-height", this.config.height || "620px");
    this._initializeWebex();
  }

  async _initializeWebex() {
    if (this._webexReady || this._webexLoading) return;
    this._webexLoading = true;
    this.timelineElement.innerHTML = `<div class="empty">Connecting to Webex…</div>`;

    try {
      await this._loadSdk();
      this._webex = await this._createWebexClient();

      this._webexReady = true;
      await this._fetchMessages();
      this._webex.messages.on("created", (event) => this._handleNewMessage(event));
      await this._webex.messages.listen();
    } catch (error) {
      this._showError(error, "Unable to load Webex messages");
    } finally {
      this._webexLoading = false;
    }
  }

  async _createWebexClient() {
    let token = this._accessToken;
    if (!token || this._accessTokenExpiresAt <= Date.now() + 60000) {
      token = await this._authorizeBrowser();
    }

    const client = window.Webex.init({
      credentials: { access_token: token },
    });
    await client.ready;
    return client;
  }

  _tokenStorageKey() {
    return `cisco-webex-teams-plus:${this.config.oauth_origin}:${this.config.room_id}`;
  }

  _restoreCachedAccessToken() {
    try {
      const cached = JSON.parse(window.sessionStorage.getItem(this._tokenStorageKey()) || "null");
      if (cached?.access_token && Number(cached.expires_at) > Date.now() + 60000) {
        this._accessToken = cached.access_token;
        this._accessTokenExpiresAt = Number(cached.expires_at);
      } else {
        window.sessionStorage.removeItem(this._tokenStorageKey());
      }
    } catch {
      this._accessToken = undefined;
      this._accessTokenExpiresAt = 0;
    }
  }

  _cacheAccessToken() {
    try {
      window.sessionStorage.setItem(this._tokenStorageKey(), JSON.stringify({
        access_token: this._accessToken,
        expires_at: this._accessTokenExpiresAt,
      }));
    } catch {
      this._accessToken = undefined;
      this._accessTokenExpiresAt = 0;
    }
  }

  _loadSdk() {
    if (window.Webex) return Promise.resolve();
    if (!this._webexSdkPromise) {
      this._webexSdkPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://unpkg.com/webex@3.7.0/umd/webex.min.js";
        script.onload = resolve;
        script.onerror = () => reject(new Error("Unable to load the Webex Browser SDK."));
        document.head.appendChild(script);
      });
      this._webexSdkPromise.catch(() => {
        this._webexSdkPromise = null;
      });
    }
    return this._webexSdkPromise;
  }

  _authorizeBrowser() {
    if (this._accessToken && this._accessTokenExpiresAt > Date.now() + 60000) {
      return Promise.resolve(this._accessToken);
    }
    if (this._authPromise) return this._authPromise;

    this._authPromise = new Promise((resolve, reject) => {
      const oauthUrl = new URL(this.config.oauth_url || "/api/cisco_webex_teams_plus/authorize", this.config.oauth_origin || window.location.origin);
      if (oauthUrl.origin !== window.location.origin) {
        reject(new Error("Webex OAuth URL must be on the Home Assistant dashboard origin."));
        this._authPromise = null;
        return;
      }
      const popup = window.open(oauthUrl.toString(), "webex-oauth", "popup,width=700,height=800");
      if (!popup) {
        reject(new Error("Allow pop-ups to sign in to Webex."));
        this._authPromise = null;
        return;
      }

      const timeout = window.setTimeout(() => {
        window.removeEventListener("message", onMessage);
        this._authPromise = null;
        reject(new Error("Webex sign-in timed out."));
      }, 180000);
      const onMessage = (event) => {
        if (
          event.origin !== this.config.oauth_origin
          || event.source !== popup
          || event.data?.type !== "webex-oauth-result"
        ) return;
        window.clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
        this._authPromise = null;
        if (event.data.error) {
          reject(new Error(event.data.error));
          return;
        }
        this._accessToken = event.data.access_token;
        this._accessTokenExpiresAt = Date.now() + Number(event.data.expires_in || 3600) * 1000;
        this._cacheAccessToken();
        resolve(this._accessToken);
      };
      window.addEventListener("message", onMessage);
    });
    return this._authPromise;
  }

  async _fetchMessages() {
    const response = await this._webex.messages.list({
      roomId: this.config.room_id,
      max: 50,
    });
    const messages = Array.isArray(response)
      ? response
      : response?.items
        || response?.body?.items
        || response?.data?.items
        || response?.body?.data?.items
        || [];
    const matchingMessages = messages.filter(
      (message) => !message.roomId || message.roomId === this.config.room_id,
    );
    if (messages.length && matchingMessages.length === 0) {
      throw new Error("Webex returned no messages for the configured room.");
    }
    this._messages = matchingMessages.sort((left, right) => {
      const leftTime = Date.parse(left.created || "");
      const rightTime = Date.parse(right.created || "");
      return (Number.isNaN(leftTime) ? 0 : leftTime) - (Number.isNaN(rightTime) ? 0 : rightTime);
    });
    this._renderMessages();
  }

  async _refreshMessages() {
    try {
      if (!this._webexReady) {
        await this._initializeWebex();
        return;
      }
      await this._fetchMessages();
    } catch (error) {
      this._showError(error, "Unable to refresh Webex messages");
    }
  }

  _handleNewMessage(event) {
    const message = event?.data || event;
    if (message?.roomId === this.config.room_id) this._addMessage(message);
  }

  _addMessage(message) {
    if (message.roomId && message.roomId !== this.config.room_id) return;
    if (!this._messages) this._messages = [];
    if (this._messages.some((existing) => existing.id === message.id)) return;
    this._messages.push(message);
    this._renderMessages();
  }

  _renderMessages() {
    const messages = this._messages || [];
    const errorElement = this.timelineElement.querySelector(".error");
    errorElement?.remove();
    this.timelineElement.innerHTML = messages.length
      ? messages.map((message) => this._messageTemplate(message)).join("")
      : `<div class="empty">No messages were returned for this Webex room.</div>`;
    this.timelineElement.scrollTop = this.timelineElement.scrollHeight;
  }

  _messageTemplate(message) {
    const sender = message.personEmail || message.person_email || message.personId || "Webex";
    const initials = this._initials(sender);
    const body = message.text || message.markdown || "";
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

  _syncSendButton() {
    this.sendButton.disabled = !this.inputElement.value.trim();
  }

  async _sendMessage() {
    const message = this.inputElement.value.trim();
    if (!message) {
      return;
    }

    this.sendButton.disabled = true;
    try {
      if (!this._webexReady) await this._initializeWebex();
      if (!this._webexReady) throw new Error("Connect to Webex before sending a message.");
      const created = await this._webex.messages.create({
        roomId: this.config.room_id,
        text: message,
      });
      this._addMessage(created?.data || created);
      this.inputElement.value = "";
    } catch (error) {
      this._showError(error, "Unable to send Webex message");
    } finally {
      this._syncSendButton();
    }
  }

  _showError(error, fallback) {
    const text = error?.message || fallback;
    let errorElement = this.timelineElement.querySelector(".error");
    if (!errorElement) {
      errorElement = document.createElement("div");
      errorElement.className = "error";
      this.timelineElement.prepend(errorElement);
    }
    errorElement.textContent = text;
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
