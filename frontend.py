"""Frontend support for Cisco Webex Teams Plus."""

from __future__ import annotations

import hashlib
from pathlib import Path

from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import DOMAIN

WWW_DIR = Path(__file__).parent / "www"
WEBEX_CHAT_CARD_URL = f"/{DOMAIN}/webex-chat-card.js"
LEGACY_WEBEX_CHAT_CARD_URL = f"/api/{DOMAIN}/webex-chat-card.js"
WEBEX_SETTINGS_PANEL_URL = f"/{DOMAIN}/webex-settings-panel.js"
WEBEX_WIDGET_FRAME_URL = f"/{DOMAIN}/webex-space-widget.html"


def _versioned_url(url: str, path: str) -> str:
    """Add a content hash so browsers fetch the file again after it changes."""
    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()[:12]
    return f"{url}?v={digest}"


async def async_register_frontend(hass: HomeAssistant) -> None:
    """Register Cisco Webex Teams Plus frontend assets and settings panel."""
    if hass.data.setdefault(DOMAIN, {}).get("frontend_registered"):
        return

    card_path = str(WWW_DIR / "webex-chat-card.js")
    panel_path = str(WWW_DIR / "webex-settings-panel.js")
    frame_path = str(WWW_DIR / "webex-space-widget.html")
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(WEBEX_CHAT_CARD_URL, card_path, False),
            StaticPathConfig(LEGACY_WEBEX_CHAT_CARD_URL, card_path, False),
            StaticPathConfig(WEBEX_SETTINGS_PANEL_URL, panel_path, False),
            StaticPathConfig(WEBEX_WIDGET_FRAME_URL, frame_path, False),
        ]
    )
    card_url = await hass.async_add_executor_job(
        _versioned_url, WEBEX_CHAT_CARD_URL, card_path
    )
    panel_url = await hass.async_add_executor_job(
        _versioned_url, WEBEX_SETTINGS_PANEL_URL, panel_path
    )
    frontend.add_extra_js_url(hass, card_url)

    frontend.async_register_built_in_panel(
        hass,
        component_name="custom",
        sidebar_title="Webex",
        sidebar_icon="mdi:chat",
        frontend_url_path="webex-settings",
        config={
            "_panel_custom": {
                "name": "webex-settings-panel",
                "js_url": panel_url,
                "embed_iframe": False,
                "trust_external": False,
            }
        },
        require_admin=False,
    )

    hass.data[DOMAIN]["frontend_registered"] = True
