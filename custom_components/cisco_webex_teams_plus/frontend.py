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


async def async_register_frontend(hass: HomeAssistant) -> None:
    """Register Cisco Webex Teams Plus frontend assets."""
    if hass.data.setdefault(DOMAIN, {}).get("frontend_registered"):
        return

    card_path = str(WWW_DIR / "webex-chat-card.js")
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(WEBEX_CHAT_CARD_URL, card_path, True),
            StaticPathConfig(LEGACY_WEBEX_CHAT_CARD_URL, card_path, True),
        ]
    )
    frontend.add_extra_js_url(hass, WEBEX_CHAT_CARD_URL)
    hass.data[DOMAIN]["frontend_registered"] = True
