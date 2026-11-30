"""Cisco Webex Teams Plus integration for Home Assistant."""

from homeassistant.const import Platform

from .const import DOMAIN
from .frontend import async_register_frontend

PLATFORMS = [Platform.NOTIFY, Platform.SENSOR]


async def async_setup(hass, config):
    """Set up the Cisco Webex Teams Plus integration."""
    await async_register_frontend(hass)
    return True


async def async_setup_entry(hass, entry):
    """Set up Cisco Webex Teams Plus from a config entry."""
    entry.async_on_unload(entry.add_update_listener(async_update_options))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_update_options(hass, entry):
    """Reload the integration when options change."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass, entry):
    """Unload a Cisco Webex Teams Plus config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
