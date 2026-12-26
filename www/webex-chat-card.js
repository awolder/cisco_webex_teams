// The Webex Space Widget injects most of its CSS into document.head and (being
// React 16) listens for events on document. Neither crosses the shadow roots
// Home Assistant nests cards in, so the widget must run in its own document.
// Bump the version whenever webex-space-widget.html changes.
const WIDGET_FRAME_URL = "/cisco_webex_teams_plus/webex-space-widget.html?v=2";
const SIGN_IN_MESSAGE = "Sign in to Webex via the Webex Settings panel to view this room.";
const DEFAULT_HEIGHT = "620px";
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
// "f1" matches the cards of the F1 dashboard (ha-f1-dashboard).
const THEMES = ["default", "f1"];

/** Read the zoom factor, keeping it within limits rather than failing the
 *  whole card (the editor passes values like 0.2 while typing 0.25). */
function cardZoom(value) {
  if (value === undefined || value === null || value === "") return 1;
  const zoom = Number(value);
  if (!Number.isFinite(zoom)) {
    throw new Error(`Webex Chat Card: zoom must be a number from ${MIN_ZOOM} to ${MAX_ZOOM}`);
  }
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Turn 300 or "300" into "300px"; pass other CSS lengths through. */
function cssLength(name, value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const text = String(value).trim();
  const length = /^\d+(\.\d+)?$/.test(text) ? `${text}px` : text;
  if (!CSS.supports("width", length)) {
    throw new Error(`Webex Chat Card: ${name} must be a CSS size such as 300, "300px" or "50vh"`);
  }
  return length;
}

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

    const width = cssLength("width", config.width, "100%");
    const height = cssLength("height", config.height, DEFAULT_HEIGHT);
    const zoom = cardZoom(config.zoom);
    const theme = config.theme || "default";
    if (!THEMES.includes(theme)) {
      throw new Error(`Webex Chat Card: theme must be one of ${THEMES.join(", ")}`);
    }

    const previous = this.config;
    this.config = { title: "Webex", ...config, theme };
    this._size = { width, height, zoom };
    this._restoreCachedAccessToken();
    if (this._widgetRoot) {
      // Resizing must not reload the room, so only a new room or login does.
      if (
        previous.room_id !== config.room_id ||
        previous.oauth_origin !== config.oauth_origin ||
        previous.theme !== theme
      ) this._removeFrame();
      this._applyTheme();
      this._update();
    }
  }

  /** Fields shown in the dashboard's visual card editor. */
  static getConfigForm() {
    const labels = {
      room_id: "Room ID",
      title: "Title",
      width: "Maximum width",
      height: "Height",
      zoom: "Zoom",
      theme: "Theme",
      oauth_url: "Sign-in URL",
      oauth_origin: "Home Assistant URL",
    };
    const helpers = {
      width: "For example 300px or 80%. Leave empty to fill the column.",
      height: "For example 400px or 60vh. Ignored when the Layout tab sets a number of rows.",
      zoom: "Use less than 1 to fit the room into a narrow column.",
      theme: "F1 matches the cards of the Formula 1 dashboard.",
    };
    return {
      schema: [
        { name: "room_id", required: true, selector: { text: {} } },
        { name: "title", selector: { text: {} } },
        { name: "width", selector: { text: {} } },
        { name: "height", selector: { text: {} } },
        { name: "zoom", selector: { number: { min: MIN_ZOOM, max: MAX_ZOOM, step: 0.05, mode: "box" } } },
        {
          name: "theme",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "default", label: "Default" },
                { value: "f1", label: "F1" },
              ],
            },
          },
        },
        { name: "oauth_url", required: true, selector: { text: {} } },
        { name: "oauth_origin", required: true, selector: { text: {} } },
      ],
      computeLabel: (field) => labels[field.name],
      computeHelper: (field) => helpers[field.name],
    };
  }

  /** Sizing limits for sections dashboards (12 columns per section). */
  getGridOptions() {
    return { columns: 12, min_columns: 3, rows: "auto", min_rows: 3 };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._widgetRoot) {
      this._render();
      this._update();
    }
  }

  getCardSize() {
    const pixels = /^([\d.]+)px$/.exec(this._size?.height || DEFAULT_HEIGHT);
    return pixels ? Math.max(1, Math.ceil(Number(pixels[1]) / 50)) : 12;
  }

  connectedCallback() {
    this._onStorage = (event) => {
      if (event.key === this._tokenStorageKey()) this._refreshToken();
    };
    this._onMessage = (event) => this._handleFrameMessage(event);
    window.addEventListener("storage", this._onStorage);
    window.addEventListener("message", this._onMessage);
    // Catch a sign-in or sign-out that happened while the card was detached.
    if (this._widgetRoot) this._refreshToken();
  }

  disconnectedCallback() {
    window.removeEventListener("storage", this._onStorage);
    window.removeEventListener("message", this._onMessage);
  }

  _render() {
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card { display: flex; flex-direction: column; box-sizing: border-box;
                  margin-inline: auto; overflow: hidden; }
        .webex-widget-host { position: relative; flex: 1; min-height: 0; overflow: hidden; }
        /* Pinned to the host's corner so its size never depends on how the
           browser resolves percentage heights inside a flex item. */
        .webex-widget-host iframe { position: absolute; top: 0; left: 0; display: block;
                                    border: 0; transform-origin: 0 0; }
        .webex-auth-status { margin: 16px; font: 14px/1.4 sans-serif; }
        .f1-header { display: none; }
        /* Same look as the ha-f1-dashboard cards. */
        ha-card.f1 {
          --f1-surface: #1d1d28; --f1-line: #33334a; --f1-text: #f3f3f6; --f1-muted: #9a9aab;
          --f1-red: #e10600;
          background: var(--f1-surface); color: var(--f1-text);
          border: 1px solid var(--f1-line); border-radius: 14px; box-shadow: none;
          font-family: 'Barlow Condensed', 'Formula1', 'Titillium Web', system-ui,
                       -apple-system, 'Segoe UI', Roboto, sans-serif;
        }
        ha-card.f1 .f1-header { display: flex; align-items: center; gap: 10px; flex: none;
                                padding: 12px 14px 10px; border-bottom: 1px solid var(--f1-line); }
        ha-card.f1 .f1-header .bar { width: 4px; height: 18px; border-radius: 2px;
                                     background: var(--f1-red); flex: none; }
        ha-card.f1 .f1-header .t { font-size: 16px; font-weight: 700; letter-spacing: .12em;
                                   text-transform: uppercase; flex: 1; min-width: 0;
                                   white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        ha-card.f1 .webex-auth-status { color: var(--f1-muted); font-family: inherit;
                                        font-size: 15px; font-weight: 500; }
        [hidden] { display: none !important; }
      </style>
      <ha-card>
        <div class="f1-header"><span class="bar"></span><span class="t"></span></div>
        <p class="webex-auth-status" role="status"></p>
        <div class="webex-widget-host"></div>
      </ha-card>
    `;
    this._cardElement = this.shadowRoot.querySelector("ha-card");
    this._widgetRoot = this.shadowRoot.querySelector(".webex-widget-host");
    this._authStatus = this.shadowRoot.querySelector(".webex-auth-status");
    this._headerTitle = this.shadowRoot.querySelector(".f1-header .t");
    this._applyTheme();
  }

  /** Style the card itself; the frame themes the room. */
  _applyTheme() {
    this._cardElement.classList.toggle("f1", this.config.theme === "f1");
    this._headerTitle.textContent = this.config.title;
  }

  /** Apply the configured size without reloading the widget. */
  _applySize() {
    const { width, height, zoom } = this._size;
    const rows = this.config.grid_options?.rows;
    // In a sections dashboard an explicit row count decides the height.
    const cardHeight = typeof rows === "number"
      ? `calc(${rows} * (var(--row-height, 56px) + var(--row-gap, 8px)) - var(--row-gap, 8px))`
      : height;
    this._cardElement.style.maxWidth = width;
    // Size the card even while it only shows the sign-in hint.
    this._cardElement.style.height = cardHeight;
    if (this._frame) {
      // Lay the widget out larger (or smaller), then scale it to fit the card.
      this._frame.style.width = `${100 / zoom}%`;
      this._frame.style.height = `${100 / zoom}%`;
      this._frame.style.transform = zoom === 1 ? "" : `scale(${zoom})`;
    }
  }

  /** Show the widget when signed in, or the sign-in hint otherwise. */
  _update() {
    if (!this._hasValidAccessToken()) {
      this._removeFrame();
      this._applySize();
      this._setStatus(SIGN_IN_MESSAGE);
      return;
    }
    if (this._frame) {
      this._applySize();
      return;
    }
    this._setStatus("Loading the Webex room…");
    const frame = document.createElement("iframe");
    frame.title = this.config.title;
    frame.allow = "clipboard-write; fullscreen";
    frame.src = WIDGET_FRAME_URL;
    this._frame = frame;
    this._applySize();
    this._widgetRoot.appendChild(frame);
  }

  _refreshToken() {
    const previous = this._accessToken;
    this._restoreCachedAccessToken();
    if (!this._widgetRoot) return;
    if (this._accessToken !== previous) this._removeFrame();
    this._update();
  }

  _removeFrame() {
    this._frame?.remove();
    this._frame = undefined;
  }

  _handleFrameMessage(event) {
    if (
      !this._frame ||
      event.source !== this._frame.contentWindow ||
      event.origin !== window.location.origin
    ) return;

    switch (event.data?.type) {
      // Also sent again if the browser reloads the frame after a DOM move.
      case "webex-widget-ready":
        this._frame.contentWindow.postMessage(
          {
            type: "webex-widget-init",
            accessToken: this._accessToken,
            roomId: this.config.room_id,
            theme: this.config.theme,
          },
          window.location.origin,
        );
        break;
      case "webex-widget-started":
        this._setStatus("");
        break;
      case "webex-widget-error":
        this._frame.hidden = true;
        this._setStatus(event.data.message, "alert");
        break;
    }
  }

  _setStatus(message, role = "status") {
    this._authStatus.textContent = message;
    this._authStatus.hidden = !message;
    this._authStatus.setAttribute("role", role);
  }

  _hasValidAccessToken() {
    return Boolean(this._accessToken && this._accessTokenExpiresAt > Date.now() + 60000);
  }

  /** Shared localStorage key used by both the chat card and the settings panel. */
  static tokenStorageKey(oauthOrigin) {
    return `cisco-webex-teams-plus:${oauthOrigin}:token`;
  }

  _tokenStorageKey() {
    return WebexChatCard.tokenStorageKey(this.config.oauth_origin);
  }

  _restoreCachedAccessToken() {
    this._accessToken = undefined;
    this._accessTokenExpiresAt = 0;
    try {
      const cache = JSON.parse(window.localStorage.getItem(this._tokenStorageKey()) || "null");
      if (cache?.access_token && Number(cache.expires_at) > Date.now() + 60000) {
        this._accessToken = cache.access_token;
        this._accessTokenExpiresAt = Number(cache.expires_at);
      } else {
        window.localStorage.removeItem(this._tokenStorageKey());
      }
    } catch {
      // Unreadable cache: treat as signed out.
    }
  }
}

customElements.define("webex-chat-card", WebexChatCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "webex-chat-card",
  name: "Webex Chat Card",
  description: "Webex Space Widget embedded in Home Assistant",
});
