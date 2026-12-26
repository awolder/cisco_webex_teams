"""Cisco Webex Teams Plus integration for Home Assistant."""

import logging

import voluptuous as vol
from homeassistant.const import Platform
import homeassistant.helpers.config_validation as cv

from .const import (
    CONF_ACCESS_TOKEN,
    CONF_PERSON_EMAIL,
    CONF_PERSON_ID,
    CONF_ROOM_ID,
    DOMAIN,
    entry_config,
)
from .frontend import async_register_frontend
from .notify import CiscoWebexTeamsSender
from .oauth import async_register_oauth

PLATFORMS = [Platform.NOTIFY, Platform.SENSOR]

_LOGGER = logging.getLogger(__name__)

DATA_SENDERS = "senders"
SERVICE_SEND_MESSAGE = "send_message"
ATTR_MESSAGE = "message"
ATTR_TARGET = "target"
ATTR_DATA = "data"

SERVICE_SEND_MESSAGE_SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_MESSAGE): cv.string,
        vol.Optional(ATTR_TARGET): vol.Any(cv.string, [cv.string]),
        vol.Optional(ATTR_DATA, default={}): dict,
    }
)


async def async_setup(hass, config):
    """Set up the Cisco Webex Teams Plus integration."""
    await async_register_frontend(hass)
    await async_register_oauth(hass)
    hass.data.setdefault(DOMAIN, {}).setdefault(DATA_SENDERS, {})

    async def async_send_message(call):
        """Handle the Cisco Webex Teams Plus send message service."""
        senders = hass.data[DOMAIN][DATA_SENDERS]
        sender = next(iter(senders.values()), None)
        if sender is None:
            _LOGGER.error("No Cisco Webex Teams Plus config entry is loaded")
            return

        message = call.data[ATTR_MESSAGE]
        target = call.data.get(ATTR_TARGET)
        data = call.data.get(ATTR_DATA) or {}

        if target:
            await hass.async_add_executor_job(sender.send_to_targets, message, target, data)
            return

        await hass.async_add_executor_job(sender.send_message, message, data)

    hass.services.async_register(
        DOMAIN,
        SERVICE_SEND_MESSAGE,
        async_send_message,
        schema=SERVICE_SEND_MESSAGE_SCHEMA,
    )
    return True


async def async_setup_entry(hass, entry):
    """Set up Cisco Webex Teams Plus from a config entry."""
    config = entry_config(entry)
    if config.get(CONF_ACCESS_TOKEN):
        hass.data.setdefault(DOMAIN, {}).setdefault(DATA_SENDERS, {})[
            entry.entry_id
        ] = CiscoWebexTeamsSender(
            access_token=config[CONF_ACCESS_TOKEN],
            default_room_id=config.get(CONF_ROOM_ID),
            default_person_email=config.get(CONF_PERSON_EMAIL),
            default_person_id=config.get(CONF_PERSON_ID),
        )
    entry.async_on_unload(entry.add_update_listener(async_update_options))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_update_options(hass, entry):
    """Reload the integration when options change."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass, entry):
    """Unload a Cisco Webex Teams Plus config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        hass.data.get(DOMAIN, {}).get(DATA_SENDERS, {}).pop(entry.entry_id, None)
    return unload_ok
