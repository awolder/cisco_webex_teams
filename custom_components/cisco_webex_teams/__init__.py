"""Cisco Webex Teams integration for Home Assistant."""

DOMAIN = "cisco_webex_teams"
PLATFORMS = ["notify", "sensor"]


async def async_setup(hass, config):
    """Set up the Cisco Webex Teams integration."""
    return True


async def async_setup_entry(hass, entry):
    """Set up Cisco Webex Teams from a config entry."""
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    """Unload a Cisco Webex Teams config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
