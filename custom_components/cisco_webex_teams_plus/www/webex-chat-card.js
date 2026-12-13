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

    this.config = { title: "Webex", ...config };
    this._restoreCachedAccessToken();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._widgetContainer) this._render();
    this._renderAuthState();
  }

  getCardSize() {
    return 6;
  }

  _render() {
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <ha-card>
        <p class="webex-auth-status" role="status"></p>
        <button class="webex-authenticate" type="button">Authenticate with Webex</button>
        <div class="webex-widget-host" hidden></div>
      </ha-card>
    `;
    const cardStyles = new CSSStyleSheet();
    cardStyles.replaceSync(`
      :host { display: block; }
      ha-card { display: block; width: 100%; padding: 0; overflow: visible; }
      .webex-widget-host { display: block; width: 100%; height: ${this.config.height || "620px"}; overflow: auto; }
      .webexteams-widget { display: flex; width: 100%; height: 100%; min-height: 100%; overflow: auto; font-size: initial; line-height: normal; }
      .webexteams-widget, .webexteams-widget * { box-sizing: border-box; }
      .webex-auth-status { margin: 16px; font: 14px/1.4 sans-serif; }
      .webex-authenticate { margin: 0 16px 16px; }
    `);
    this.shadowRoot.adoptedStyleSheets = [cardStyles];
    this._widgetRoot = this.shadowRoot.querySelector(".webex-widget-host");
    this._authStatus = this.shadowRoot.querySelector(".webex-auth-status");
    this._authenticateButton = this.shadowRoot.querySelector(".webex-authenticate");
    this._authenticateButton.addEventListener("click", () => this._handleAuthenticateClick());
    this._widgetContainer = document.createElement("div");
    this._widgetContainer.id = `webex-space-widget-${Math.random().toString(36).slice(2)}`;
    this._widgetContainer.className = "webexteams-widget";
    this._widgetContainer.style.height = this.config.height || "620px";
    this._widgetContainer.style.width = "100%";
    this._widgetContainer.style.minHeight = this.config.height || "620px";
    this._widgetContainer.style.position = "relative";
    this._widgetContainer.hidden = true;
    this._widgetRoot.hidden = true;
    this._widgetRoot.appendChild(this._widgetContainer);
    this._renderAuthState();
  }

  async _initializeWidget() {
    if (!this._hass || this._widgetReady || this._widgetLoading) return;
    if (!this._hasValidAccessToken()) {
      this._renderAuthState();
      return;
    }
    this._widgetLoading = true;
    try {
      await this._loadWidgetAssets();
      if (!window.webex?.widget) {
        throw new Error("The Webex Space Widget did not load correctly.");
      }
      this._widget = window.webex.widget(this._widgetContainer);
      this._widget.spaceWidget({
        accessToken: this._accessToken,
        destinationType: "spaceId",
        destinationId: this.config.room_id,
        initialActivity: "message",
        spaceActivities: { files: false, meet: false, message: true, people: false },
        secondaryActivitiesFullWidth: true,
        logLevel: "error",
      });
      this._widgetReady = true;
      this._widgetRoot.hidden = false;
      this._widgetContainer.hidden = false;
      this._authenticateButton.hidden = true;
      this._authStatus.textContent = "";
    } catch (error) {
      this._showError(error);
    } finally {
      this._widgetLoading = false;
    }
  }

  _hasValidAccessToken() {
    return Boolean(this._accessToken && this._accessTokenExpiresAt > Date.now() + 60000);
  }

  _renderAuthState(message = "Sign in to Webex to view this room.") {
    if (!this._authStatus || !this._authenticateButton) return;
    this._authStatus.textContent = this._widgetReady ? "" : message;
    this._authenticateButton.hidden = this._widgetReady || this._hasValidAccessToken();
    if (this._hasValidAccessToken() && !this._widgetReady && this._hass) {
      this._initializeWidget();
    }
  }

  async _handleAuthenticateClick() {
    this._authenticateButton.disabled = true;
    this._authStatus.textContent = "Opening Webex sign-in…";
    try {
      await this._authorizeBrowser();
      this._renderAuthState("Loading the Webex room…");
      await this._initializeWidget();
    } catch (error) {
      this._renderAuthState(error?.message || "Unable to sign in to Webex.");
    } finally {
      if (!this._widgetReady) this._authenticateButton.disabled = false;
    }
  }

  async _loadWidgetAssets() {
    await Promise.all([
      this._loadStyle("https://code.s4d.io/widget-space/latest/main.css"),
      this._loadScript("https://code.s4d.io/widget-space/production/bundle.js"),
    ]);
  }

  _loadStyle(href) {
    if (this._widgetStylePromise) return this._widgetStylePromise;
    this._widgetStylePromise = (async () => {
      const styles = new CSSStyleSheet();
      try {
        const response = await fetch(href);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        styles.replaceSync(await response.text());
      } catch (error) {
        throw new Error(`Unable to load the Webex Space Widget stylesheet: ${error.message}`);
      }
      this.shadowRoot.adoptedStyleSheets = [
        ...this.shadowRoot.adoptedStyleSheets,
        styles,
      ];
    })();
    return this._widgetStylePromise;
  }

  _loadScript(src) {
    if (window.webex?.widget) return Promise.resolve();
    if (window.__webexSpaceWidgetPromise) return window.__webexSpaceWidgetPromise;
    window.__webexSpaceWidgetPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => {
        window.__webexSpaceWidgetPromise = null;
        reject(new Error("Unable to load the Webex Space Widget."));
      };
      document.head.appendChild(script);
    });
    return window.__webexSpaceWidgetPromise;
  }

  _tokenStorageKey() {
    return `cisco-webex-teams-plus:${this.config.oauth_origin}:${this.config.room_id}`;
  }

  _restoreCachedAccessToken() {
    try {
      const cache = JSON.parse(window.sessionStorage.getItem(this._tokenStorageKey()) || "null");
      if (cache?.access_token && Number(cache.expires_at) > Date.now() + 60000) {
        this._accessToken = cache.access_token;
        this._accessTokenExpiresAt = Number(cache.expires_at);
      } else {
        window.sessionStorage.removeItem(this._tokenStorageKey());
        this._accessToken = undefined;
        this._accessTokenExpiresAt = 0;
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

  _authorizeBrowser() {
    if (this._accessToken && this._accessTokenExpiresAt > Date.now() + 60000) {
      return Promise.resolve(this._accessToken);
    }
    if (this._authPromise) return this._authPromise;

    this._authPromise = new Promise((resolve, reject) => {
      const oauthUrl = new URL(this.config.oauth_url, this.config.oauth_origin);
      if (oauthUrl.origin !== window.location.origin) {
        this._authPromise = null;
        reject(new Error("Webex OAuth URL must be on the Home Assistant dashboard origin."));
        return;
      }
      const popup = window.open(oauthUrl.toString(), "webex-oauth", "popup,width=700,height=800");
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
        if (event.origin !== oauthUrl.origin || event.source !== popup || event.data?.type !== "webex-oauth-result") return;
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
        this._renderAuthState();
        resolve(this._accessToken);
      };
      window.addEventListener("message", onMessage);
    });
    return this._authPromise;
  }

  _showError(error) {
    this._widgetRoot.hidden = true;
    this._widgetContainer.hidden = true;
    this._authenticateButton.hidden = !this._hasValidAccessToken();
    this._authStatus.textContent = error?.message || "Unable to load the Webex Space Widget.";
    this._authStatus.setAttribute("role", "alert");
  }
}

customElements.define("webex-chat-card", WebexChatCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "webex-chat-card",
  name: "Webex Chat Card",
  description: "Webex Space Widget embedded in Home Assistant",
});
