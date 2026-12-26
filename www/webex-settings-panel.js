/**
 * Webex Settings Panel for Home Assistant.
 *
 * Provides:
 *  - One-click OAuth authentication that stores the token in localStorage so
 *    every webex-chat-card on any dashboard auto-initialises without prompting.
 *  - Token status display with a manual refresh button.
 *  - Room Finder: lists all Webex spaces the authenticated user is a member of
 *    so you can copy a room_id directly into a card configuration.
 */

const DOMAIN = "cisco_webex_teams_plus";
const TOKEN_KEY_PREFIX = `cisco-webex-teams-plus`;
const ROOMS_API = `/api/${DOMAIN}/rooms`;

/** Return the shared localStorage key for the given HA origin. */
function tokenStorageKey(origin = window.location.origin) {
  return `${TOKEN_KEY_PREFIX}:${origin}:token`;
}

/** Read a cached token from localStorage; returns null if absent or expired. */
function readCachedToken(origin = window.location.origin) {
  try {
    const raw = window.localStorage.getItem(tokenStorageKey(origin));
    if (!raw) return null;
    const cache = JSON.parse(raw);
    if (cache?.access_token && Number(cache.expires_at) > Date.now() + 60000) {
      return cache;
    }
    window.localStorage.removeItem(tokenStorageKey(origin));
    return null;
  } catch {
    return null;
  }
}

/** Persist a token to localStorage and fire a synthetic storage event so
 *  same-tab webex-chat-card elements can react immediately. */
function writeCachedToken(accessToken, expiresIn, origin = window.location.origin) {
  const key = tokenStorageKey(origin);
  const value = JSON.stringify({
    access_token: accessToken,
    expires_at: Date.now() + Number(expiresIn || 3600) * 1000,
  });
  window.localStorage.setItem(key, value);
  // localStorage "storage" events only fire in *other* tabs; dispatch manually
  // so same-tab chat cards pick up the new token without a page reload.
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
}

/** Remove the cached token and notify same-tab cards. */
function clearCachedToken(origin = window.location.origin) {
  const key = tokenStorageKey(origin);
  window.localStorage.removeItem(key);
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: null }));
}

class WebexSettingsPanel extends HTMLElement {
  connectedCallback() {
    if (!this.shadowRoot) this._render();
  }

  /** Called by HA when the panel is loaded. */
  setProperties({ hass, narrow, panel } = {}) {
    this._hass = hass;
    this._narrow = narrow;
    this._panel = panel;
    if (!this.shadowRoot) this._render();
    this._refreshTokenStatus();
  }

  _render() {
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; font-family: var(--paper-font-body1_-_font-family, sans-serif); }
        .page { max-width: 800px; margin: 0 auto; padding: 16px; }
        h1 { font-size: 1.5rem; font-weight: 500; margin: 0 0 4px; display: flex; align-items: center; gap: 10px; }
        h1 img { height: 32px; }
        .subtitle { color: var(--secondary-text-color, #666); margin: 0 0 24px; font-size: 0.9rem; }
        section { background: var(--card-background-color, #fff); border-radius: 8px;
                  box-shadow: var(--ha-card-box-shadow, 0 2px 4px rgba(0,0,0,.1));
                  padding: 20px; margin-bottom: 20px; }
        section h2 { font-size: 1.1rem; font-weight: 500; margin: 0 0 12px; }
        .token-status { font-size: 0.9rem; margin-bottom: 12px; padding: 8px 12px;
                        border-radius: 4px; background: var(--secondary-background-color, #f5f5f5); }
        .token-status.valid { color: var(--success-color, #4caf50); }
        .token-status.expired { color: var(--error-color, #f44336); }
        .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
        button { padding: 8px 16px; border: none; border-radius: 4px; cursor: pointer;
                 font-size: 0.9rem; font-weight: 500; transition: opacity .15s; }
        button:disabled { opacity: .5; cursor: default; }
        .btn-primary { background: var(--primary-color, #03a9f4); color: #fff; }
        .btn-secondary { background: var(--secondary-background-color, #e0e0e0);
                         color: var(--primary-text-color, #212121); }
        .btn-danger { background: var(--error-color, #f44336); color: #fff; }
        .room-list { list-style: none; padding: 0; margin: 12px 0 0; }
        .room-list li { display: flex; align-items: center; justify-content: space-between;
                        padding: 10px 12px; border-bottom: 1px solid var(--divider-color, #e0e0e0); gap: 8px; }
        .room-list li:last-child { border-bottom: none; }
        .room-info { flex: 1; min-width: 0; }
        .room-title { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .room-id { font-size: 0.75rem; color: var(--secondary-text-color, #666);
                   font-family: monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .room-type { font-size: 0.75rem; color: var(--secondary-text-color, #666); }
        .copy-btn { flex-shrink: 0; padding: 4px 10px; font-size: 0.8rem; }
        .copy-btn.copied { background: var(--success-color, #4caf50); color: #fff; }
        .search-row { display: flex; gap: 8px; margin-bottom: 8px; }
        .search-row input { flex: 1; padding: 8px 10px; border: 1px solid var(--divider-color, #ccc);
                            border-radius: 4px; font-size: 0.9rem;
                            background: var(--card-background-color, #fff);
                            color: var(--primary-text-color, #212121); }
        .empty { color: var(--secondary-text-color, #666); font-size: 0.9rem; padding: 8px 0; }
        .error-msg { color: var(--error-color, #f44336); font-size: 0.9rem; margin-top: 8px; }
        .spinner { display: inline-block; width: 18px; height: 18px; border: 2px solid currentColor;
                   border-top-color: transparent; border-radius: 50%; animation: spin .7s linear infinite;
                   vertical-align: middle; margin-right: 6px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .card-yaml { background: var(--secondary-background-color, #f5f5f5); border-radius: 4px;
                     padding: 10px 12px; font-family: monospace; font-size: 0.8rem;
                     white-space: pre; overflow-x: auto; margin-top: 8px; }
      </style>
      <div class="page">
        <h1>
          <img src="/cisco_webex_teams_plus/webex-icon.png" alt="" onerror="this.style.display='none'">
          Webex Settings
        </h1>
        <p class="subtitle">Manage your Webex authentication and find room IDs for your dashboard cards.</p>

        <section id="auth-section">
          <h2>Authentication</h2>
          <div class="token-status expired" id="token-status">Not authenticated</div>
          <div class="btn-row">
            <button class="btn-primary" id="auth-btn">Sign in to Webex</button>
            <button class="btn-secondary" id="refresh-btn" hidden>Refresh token</button>
            <button class="btn-danger" id="signout-btn" hidden>Sign out</button>
          </div>
          <div class="error-msg" id="auth-error" hidden></div>
        </section>

        <section id="rooms-section">
          <h2>Room Finder</h2>
          <p class="empty" id="rooms-hint">Sign in to Webex to list your rooms.</p>
          <div id="rooms-controls" hidden>
            <div class="search-row">
              <input type="search" id="room-search" placeholder="Filter rooms…" aria-label="Filter rooms">
              <button class="btn-secondary" id="reload-rooms-btn">↺ Reload</button>
            </div>
            <ul class="room-list" id="room-list" aria-label="Webex rooms"></ul>
            <div class="error-msg" id="rooms-error" hidden></div>
          </div>
        </section>

        <section>
          <h2>Card configuration example</h2>
          <p class="empty">Copy a room ID above, then use it in a Lovelace card:</p>
          <div class="card-yaml" id="yaml-example">type: custom:webex-chat-card
room_id: "YOUR_ROOM_ID_HERE"
oauth_url: /api/cisco_webex_teams_plus/authorize
oauth_origin: "${window.location.origin}"
height: "620px"
# Optional, for narrow columns:
# width: "300px"   (maximum width; leave out to fill the column)
# zoom: 0.8        (shrinks the room to fit)
# theme: f1        (default or f1: matches the Formula 1 dashboard cards)</div>
        </section>
      </div>
    `;

    this._tokenStatus = this.shadowRoot.getElementById("token-status");
    this._authBtn = this.shadowRoot.getElementById("auth-btn");
    this._refreshBtn = this.shadowRoot.getElementById("refresh-btn");
    this._signoutBtn = this.shadowRoot.getElementById("signout-btn");
    this._authError = this.shadowRoot.getElementById("auth-error");
    this._roomsHint = this.shadowRoot.getElementById("rooms-hint");
    this._roomsControls = this.shadowRoot.getElementById("rooms-controls");
    this._roomList = this.shadowRoot.getElementById("room-list");
    this._roomSearch = this.shadowRoot.getElementById("room-search");
    this._roomsError = this.shadowRoot.getElementById("rooms-error");
    this._reloadRoomsBtn = this.shadowRoot.getElementById("reload-rooms-btn");

    this._authBtn.addEventListener("click", () => this._handleAuth());
    this._refreshBtn.addEventListener("click", () => this._handleAuth());
    this._signoutBtn.addEventListener("click", () => this._handleSignOut());
    this._reloadRoomsBtn.addEventListener("click", () => this._loadRooms());
    this._roomSearch.addEventListener("input", () => this._filterRooms());

    this._refreshTokenStatus();
  }

  _refreshTokenStatus() {
    const cache = readCachedToken();
    if (cache) {
      const expiresAt = new Date(cache.expires_at);
      const mins = Math.round((cache.expires_at - Date.now()) / 60000);
      this._tokenStatus.textContent = `✓ Authenticated — token expires in ${mins} min (${expiresAt.toLocaleTimeString()})`;
      this._tokenStatus.className = "token-status valid";
      this._authBtn.hidden = true;
      this._refreshBtn.hidden = false;
      this._signoutBtn.hidden = false;
      this._roomsHint.hidden = true;
      this._roomsControls.hidden = false;
      if (!this._roomsLoaded) this._loadRooms();
    } else {
      this._tokenStatus.textContent = "Not authenticated — sign in to use Webex rooms.";
      this._tokenStatus.className = "token-status expired";
      this._authBtn.hidden = false;
      this._refreshBtn.hidden = true;
      this._signoutBtn.hidden = true;
      this._roomsHint.hidden = false;
      this._roomsControls.hidden = true;
      this._roomsLoaded = false;
    }
  }

  async _handleAuth() {
    this._authBtn.disabled = true;
    this._refreshBtn.disabled = true;
    this._authError.hidden = true;
    try {
      const tokenData = await this._authorizeBrowser();
      writeCachedToken(tokenData.access_token, tokenData.expires_in);
      this._roomsLoaded = false;
      this._refreshTokenStatus();
    } catch (err) {
      this._authError.textContent = err?.message || "Authentication failed.";
      this._authError.hidden = false;
    } finally {
      this._authBtn.disabled = false;
      this._refreshBtn.disabled = false;
    }
  }

  _handleSignOut() {
    clearCachedToken();
    this._rooms = [];
    this._roomsLoaded = false;
    this._roomList.innerHTML = "";
    this._refreshTokenStatus();
  }

  _authorizeBrowser() {
    if (this._authPromise) return this._authPromise;
    this._authPromise = new Promise((resolve, reject) => {
      const oauthUrl = `/api/${DOMAIN}/authorize`;
      const popup = window.open(oauthUrl, "webex-oauth", "popup,width=700,height=800");
      if (!popup) {
        this._authPromise = null;
        reject(new Error("Allow pop-ups to sign in to Webex."));
        return;
      }
      const timeout = window.setTimeout(() => {
        window.removeEventListener("message", onMessage);
        this._authPromise = null;
        reject(new Error("Webex sign-in timed out."));
      }, 180000);
      const onMessage = (event) => {
        if (event.origin !== window.location.origin || event.source !== popup || event.data?.type !== "webex-oauth-result") return;
        window.clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
        this._authPromise = null;
        if (event.data.error) { reject(new Error(event.data.error)); return; }
        resolve({ access_token: event.data.access_token, expires_in: event.data.expires_in });
      };
      window.addEventListener("message", onMessage);
    });
    return this._authPromise;
  }

  async _loadRooms() {
    this._roomsError.hidden = true;
    this._roomList.innerHTML = `<li><span class="spinner"></span> Loading rooms…</li>`;
    const cache = readCachedToken();
    if (!cache) { this._refreshTokenStatus(); return; }

    try {
      const resp = await fetch(ROOMS_API, {
        headers: { Authorization: `Bearer ${cache.access_token}` },
      });
      if (resp.status === 401) {
        clearCachedToken();
        this._refreshTokenStatus();
        throw new Error("Token expired — please sign in again.");
      }
      if (!resp.ok) throw new Error(`Failed to load rooms (HTTP ${resp.status})`);
      const data = await resp.json();
      this._rooms = data.items || [];
      this._roomsLoaded = true;
      this._filterRooms();
    } catch (err) {
      this._roomList.innerHTML = "";
      this._roomsError.textContent = err?.message || "Could not load rooms.";
      this._roomsError.hidden = false;
    }
  }

  _filterRooms() {
    const query = (this._roomSearch?.value || "").toLowerCase();
    const filtered = (this._rooms || []).filter(
      (r) => !query || (r.title || "").toLowerCase().includes(query)
    );
    this._renderRooms(filtered);
  }

  _renderRooms(rooms) {
    if (!rooms.length) {
      this._roomList.innerHTML = `<li class="empty">${
        this._rooms?.length ? "No rooms match your search." : "No rooms found."
      }</li>`;
      return;
    }
    this._roomList.innerHTML = "";
    for (const room of rooms) {
      const li = document.createElement("li");
      const typeLabel = room.type === "direct" ? "Direct message" : "Space";
      li.innerHTML = `
        <div class="room-info">
          <div class="room-title">${this._esc(room.title || "(no title)")}</div>
          <div class="room-id">${this._esc(room.id)}</div>
          <div class="room-type">${typeLabel}</div>
        </div>
        <button class="btn-secondary copy-btn" data-room-id="${this._esc(room.id)}" title="Copy room ID">
          Copy ID
        </button>
      `;
      li.querySelector(".copy-btn").addEventListener("click", (e) => {
        const btn = e.currentTarget;
        navigator.clipboard.writeText(btn.dataset.roomId).then(() => {
          btn.textContent = "Copied!";
          btn.classList.add("copied");
          setTimeout(() => { btn.textContent = "Copy ID"; btn.classList.remove("copied"); }, 2000);
        });
      });
      this._roomList.appendChild(li);
    }
  }

  _esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}

customElements.define("webex-settings-panel", WebexSettingsPanel);
