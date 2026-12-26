"""Per-browser OAuth authorization for the Webex chat card."""

from __future__ import annotations

import json
import logging
import secrets
import time
from urllib.parse import urlencode

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import (
    CONF_OAUTH_CLIENT_ID,
    CONF_OAUTH_CLIENT_SECRET,
    CONF_EXTERNAL_URL,
    CONF_OAUTH_REDIRECT_URI,
    CONF_OAUTH_SCOPES,
    DOMAIN,
    entry_config,
)

_LOGGER = logging.getLogger(__name__)
OAUTH_BASE_URL = "https://webexapis.com/v1"
OAUTH_STATE_COOKIE = f"{DOMAIN}_oauth_state"
OAUTH_STATE_STORE = "webex_oauth_states"
MAX_PENDING_STATES = 1000
CALLBACK_PATH = f"/api/{DOMAIN}/callback"
OAUTH_COOKIE_PATH = f"/api/{DOMAIN}/"


async def async_register_oauth(hass) -> None:
    """Register Webex OAuth routes with Home Assistant HTTP."""
    hass.http.register_view(WebexOAuthLegacyView())
    hass.http.register_view(WebexOAuthView())
    hass.http.register_view(WebexOAuthAuthorizeView())
    hass.http.register_view(WebexOAuthCallbackView())
    hass.http.register_view(WebexRoomsView())


class WebexOAuthLegacyView(HomeAssistantView):
    """Preserve the earlier query-based authorization URL used by dashboards."""

    url = f"/api/{DOMAIN}/oauth"
    name = f"api:{DOMAIN}:oauth_legacy"
    requires_auth = False

    async def get(self, request):
        """Redirect old authorization URLs to the clean authorize endpoint."""
        action = request.query.get("action")
        if action == "authorize":
            return web.HTTPFound(f"/api/{DOMAIN}/authorize")
        if action == "info":
            return await WebexOAuthView._oauth_info(request)
        raise web.HTTPNotFound()


class WebexOAuthAuthorizeView(HomeAssistantView):
    """Start Webex OAuth on a query-free authorization URL."""

    url = f"/api/{DOMAIN}/authorize"
    name = f"api:{DOMAIN}:oauth_authorize"
    requires_auth = False

    async def get(self, request):
        """Begin the authorization redirect."""
        return await WebexOAuthView()._authorize(request)

    @staticmethod
    def _config(request):
        """Return OAuth configuration for Home Assistant's view initialization."""
        return WebexOAuthView._config(request)


class WebexOAuthCallbackView(HomeAssistantView):
    """Receive Webex authorization responses on a query-free URL path."""

    url = f"/api/{DOMAIN}/callback"
    name = f"api:{DOMAIN}:oauth_callback"
    requires_auth = False

    async def get(self, request):
        """Process the OAuth authorization response."""
        return await WebexOAuthView()._callback(request)


class WebexOAuthView(HomeAssistantView):
    """Handle Webex OAuth login and return the short-lived token to its opener."""

    url = f"/api/{DOMAIN}/oauth"
    name = f"api:{DOMAIN}:oauth"
    requires_auth = False

    async def get(self, request):
        """Start authorization or process the Webex callback."""
        action = request.query.get("action", "")
        if action == "info":
            return self._oauth_info(request)
        if action == "authorize":
            return await self._authorize(request)
        if action == "callback":
            return await self._callback(request)
        raise web.HTTPNotFound()

    @staticmethod
    def _oauth_info(request):
        """Return the configured redirect URI for troubleshooting and setup."""
        config = WebexOAuthView._config(request)
        response = web.json_response(
            {
                "callback_uri": config[CONF_OAUTH_REDIRECT_URI],
                "callback_route": CALLBACK_PATH,
                "authorize_url": f"/api/{DOMAIN}/authorize",
            }
        )
        response.headers["Cache-Control"] = "no-store"
        return response

    async def _authorize(self, request):
        """Redirect the browser to Webex using a one-use CSRF state value."""
        if request.scheme != "https":
            raise web.HTTPUpgradeRequired(text="Webex OAuth requires HTTPS")
        config = self._config(request)
        expected_callback = f"{config[CONF_EXTERNAL_URL].rstrip('/')}{CALLBACK_PATH}"
        if config[CONF_OAUTH_REDIRECT_URI].rstrip("/") != expected_callback:
            raise web.HTTPServiceUnavailable(
                text=f"Set the OAuth callback URI to exactly: {expected_callback}"
            )
        state = secrets.token_urlsafe(32)
        states = self._states(request)
        for expired_state, expires_at in tuple(states.items()):
            if expires_at <= time.monotonic():
                states.pop(expired_state, None)
        if len(states) >= MAX_PENDING_STATES:
            raise web.HTTPTooManyRequests(text="Too many pending Webex sign-in attempts")
        states[state] = time.monotonic() + 600

        authorization_query = urlencode(
            {
                "response_type": "code",
                "client_id": config[CONF_OAUTH_CLIENT_ID],
                "redirect_uri": config[CONF_OAUTH_REDIRECT_URI],
                "scope": config[CONF_OAUTH_SCOPES],
                "state": state,
            }
        )
        response = web.Response(
            status=302,
            headers={"Location": f"{OAUTH_BASE_URL}/authorize?{authorization_query}"},
        )
        response.set_cookie(
            OAUTH_STATE_COOKIE,
            state,
            httponly=True,
            secure=True,
            samesite="Lax",
            max_age=600,
            path=OAUTH_COOKIE_PATH,
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    async def _callback(self, request):
        """Verify state, exchange the code server-side, and close the popup."""
        state = request.query.get("state")
        states = self._states(request)
        if (
            not state
            or state != request.cookies.get(OAUTH_STATE_COOKIE)
            or state not in states
            or states.get(state, 0) <= time.monotonic()
        ):
            raise web.HTTPBadRequest(text="Invalid or expired Webex OAuth state")
        states.pop(state, None)

        if request.query.get("error"):
            response = self._popup_response({"error": "Webex authorization was declined"})
            response.del_cookie(
                OAUTH_STATE_COOKIE,
                secure=True,
                httponly=True,
                samesite="Lax",
                path=OAUTH_COOKIE_PATH,
            )
            return response

        code = request.query.get("code")
        if not code:
            response = self._popup_response({"error": "Missing Webex authorization code"}, 400)
            response.del_cookie(OAUTH_STATE_COOKIE, secure=True, httponly=True, samesite="Lax")
            return response

        config = self._config(request)
        session = async_get_clientsession(request.app["hass"])
        async with session.post(
            f"{OAUTH_BASE_URL}/access_token",
            data={
                "grant_type": "authorization_code",
                "client_id": config[CONF_OAUTH_CLIENT_ID],
                "client_secret": config[CONF_OAUTH_CLIENT_SECRET],
                "code": code,
                "redirect_uri": config[CONF_OAUTH_REDIRECT_URI],
            },
        ) as response:
            if response.status != 200:
                _LOGGER.error("Webex OAuth token exchange failed with HTTP %s", response.status)
                result = self._popup_response({"error": "Webex token exchange failed"}, 502)
                result.del_cookie(
                    OAUTH_STATE_COOKIE,
                    secure=True,
                    httponly=True,
                    samesite="Lax",
                    path=OAUTH_COOKIE_PATH,
                )
                return result
            token_data = await response.json()

        token = token_data.get("access_token")
        if not token:
            _LOGGER.error("Webex OAuth token exchange response contained no access token")
            result = self._popup_response({"error": "Webex did not return an access token"}, 502)
            result.del_cookie(
                OAUTH_STATE_COOKIE,
                secure=True,
                httponly=True,
                samesite="Lax",
                path=OAUTH_COOKIE_PATH,
            )
            return result
        result = self._popup_response(
            {
                "access_token": token,
                "expires_in": token_data.get("expires_in", 3600),
            }
        )
        result.del_cookie(
            OAUTH_STATE_COOKIE,
            secure=True,
            httponly=True,
            samesite="Lax",
            path=OAUTH_COOKIE_PATH,
        )
        return result

    @staticmethod
    def _popup_response(payload, status=200):
        """Return a minimal popup page that posts only to its same-origin opener."""
        message = json.dumps({"type": "webex-oauth-result", **payload}).replace(
            "<", "\\u003c"
        )
        response = web.Response(
            status=status,
            text=(
                "<!doctype html><meta charset=utf-8><title>Webex sign-in</title>"
                "<p>Returning to the chat window…</p><script>"
                f"if (window.opener) window.opener.postMessage({message}, window.location.origin);"
                "window.close();</script>"
            ),
            content_type="text/html",
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; "
            "frame-ancestors 'none'"
        )
        response.del_cookie(
            OAUTH_STATE_COOKIE,
            secure=True,
            httponly=True,
            samesite="Lax",
            path=OAUTH_COOKIE_PATH,
        )
        return response

    @staticmethod
    def _states(request):
        """Return in-memory, one-use authorization states."""
        hass = request.app["hass"]
        return hass.data.setdefault(DOMAIN, {}).setdefault(OAUTH_STATE_STORE, {})

    @staticmethod
    def _config(request):
        """Return OAuth app settings for the configured integration entry."""
        entries = request.app["hass"].config_entries.async_entries(DOMAIN)
        if len(entries) != 1:
            raise web.HTTPServiceUnavailable(text="Configure exactly one Webex Teams Plus entry")
        config = entry_config(entries[0])
        required = (
            CONF_OAUTH_CLIENT_ID,
            CONF_OAUTH_CLIENT_SECRET,
            CONF_OAUTH_REDIRECT_URI,
            CONF_OAUTH_SCOPES,
        )
        if any(not config.get(key) for key in required):
            raise web.HTTPServiceUnavailable(text="Webex OAuth is not configured")
        return config


WEBEX_ROOMS_URL = f"{OAUTH_BASE_URL}/rooms"
WEBEX_ROOMS_MAX = 1000


class WebexRoomsView(HomeAssistantView):
    """Proxy the Webex rooms list to the browser using the user's OAuth token.

    The browser sends its short-lived access token in the Authorization header;
    this view forwards it to the Webex API and returns the room list.  No token
    is stored server-side — the browser owns it in localStorage.
    """

    url = f"/api/{DOMAIN}/rooms"
    name = f"api:{DOMAIN}:rooms"
    requires_auth = False

    async def get(self, request):
        """Return the list of Webex rooms for the supplied bearer token."""
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            raise web.HTTPUnauthorized(text="Missing Webex bearer token")
        token = auth_header[len("Bearer "):]
        if not token:
            raise web.HTTPUnauthorized(text="Empty Webex bearer token")

        session = async_get_clientsession(request.app["hass"])
        async with session.get(
            WEBEX_ROOMS_URL,
            headers={"Authorization": f"Bearer {token}"},
            params={"max": str(WEBEX_ROOMS_MAX), "sortBy": "lastactivity"},
        ) as resp:
            if resp.status == 401:
                raise web.HTTPUnauthorized(text="Webex token is invalid or expired")
            if resp.status != 200:
                _LOGGER.error("Webex rooms API returned HTTP %s", resp.status)
                raise web.HTTPBadGateway(text=f"Webex API error: HTTP {resp.status}")
            data = await resp.json()

        response = web.json_response(data)
        response.headers["Cache-Control"] = "no-store"
        return response
