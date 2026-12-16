"""Frontend support for Cisco Webex Teams Plus."""

from __future__ import annotations

from pathlib import Path

from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import DOMAIN

WWW_DIR = Path(__file__).parent / "www"
WEBEX_CHAT_CARD_URL = f"/{DOMAIN}/webex-chat-card.js"
LEGACY_WEBEX_CHAT_CARD_URL = f"/api/{DOMAIN}/webex-chat-card.js"
WEBEX_SETTINGS_PANEL_URL = f"/{DOMAIN}/webex-settings-panel.js"


async def async_register_frontend(hass: HomeAssistant) -> None:
    """Register Cisco Webex Teams Plus frontend assets and settings panel."""
    if hass.data.setdefault(DOMAIN, {}).get("frontend_registered"):
        return

    card_path = str(WWW_DIR / "webex-chat-card.js")
    panel_path = str(WWW_DIR / "webex-settings-panel.js")
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(WEBEX_CHAT_CARD_URL, card_path, True),
            StaticPathConfig(LEGACY_WEBEX_CHAT_CARD_URL, card_path, True),
            StaticPathConfig(WEBEX_SETTINGS_PANEL_URL, panel_path, True),
        ]
    )
    frontend.add_extra_js_url(hass, WEBEX_CHAT_CARD_URL)

    frontend.async_register_built_in_panel(
        hass,
        component_name="custom",
        sidebar_title="Webex",
        sidebar_icon="mdi:chat",
        frontend_url_path="webex-settings",
        config={
            "_panel_custom": {
                "name": "webex-settings-panel",
                "js_url": WEBEX_SETTINGS_PANEL_URL,
                "embed_iframe": False,
                "trust_external": False,
            }
        },
        require_admin=False,
    )

    hass.data[DOMAIN]["frontend_registered"] = True
