"""Notify platform for Cisco Webex Teams Plus."""

from __future__ import annotations

import logging

import voluptuous as vol
from homeassistant.components.notify import ATTR_TARGET, PLATFORM_SCHEMA, BaseNotificationService, NotifyEntity
from homeassistant.const import CONF_NAME
import homeassistant.helpers.config_validation as cv
from webexpythonsdk import ApiError, WebexAPI

from .const import (
    CONF_ACCESS_TOKEN,
    CONF_PERSON_EMAIL,
    CONF_PERSON_ID,
    CONF_ROOM_ID,
    CONF_TARGET_TYPE,
    TARGET_PERSON,
    TARGET_ROOM,
    entry_config,
)

_LOGGER = logging.getLogger(__name__)

ATTR_MARKDOWN = "markdown"
ATTR_ROOM_ID = "room_id"
ATTR_PERSON_EMAIL = "person_email"
ATTR_PERSON_ID = "person_id"

PLATFORM_SCHEMA = PLATFORM_SCHEMA.extend(
    {
        vol.Required(CONF_ACCESS_TOKEN): cv.string,
        vol.Optional(CONF_NAME, default="Cisco Webex Teams Plus"): cv.string,
        vol.Optional(CONF_ROOM_ID): cv.string,
        vol.Optional(CONF_PERSON_EMAIL): cv.string,
        vol.Optional(CONF_PERSON_ID): cv.string,
        vol.Optional(CONF_TARGET_TYPE, default=TARGET_ROOM): vol.In([TARGET_ROOM, TARGET_PERSON]),
    }
)


def get_service(hass, config, discovery_info=None):
    """Get the Cisco Webex Teams Plus notification service."""
    return CiscoWebexTeamsNotificationService(
        access_token=config[CONF_ACCESS_TOKEN],
        default_room_id=config.get(CONF_ROOM_ID),
        default_person_email=config.get(CONF_PERSON_EMAIL),
        default_person_id=config.get(CONF_PERSON_ID),
    )


async def async_get_service(hass, config, discovery_info=None):
    """Get the Cisco Webex Teams Plus notification service asynchronously."""
    return get_service(hass, config, discovery_info)


async def async_setup_entry(hass, entry, async_add_entities):
    """Set up Cisco Webex Teams Plus notify service from a config entry."""
    config = entry_config(entry)
    if not config.get(CONF_ACCESS_TOKEN):
        _LOGGER.debug("Skipping notification entity without a Webex access token")
        return
    async_add_entities(
        [
            CiscoWebexTeamsNotifyEntity(
                name=entry.title,
                access_token=config.get(CONF_ACCESS_TOKEN),
                default_room_id=config.get(CONF_ROOM_ID),
                default_person_email=config.get(CONF_PERSON_EMAIL),
                default_person_id=config.get(CONF_PERSON_ID),
            )
        ]
    )


class CiscoWebexTeamsSender:
    """Send messages through the Webex SDK."""

    def __init__(self, access_token, default_room_id=None, default_person_email=None, default_person_id=None):
        """Initialize the sender."""
        self._api = WebexAPI(access_token=access_token) if access_token else None
        self._default_room_id = default_room_id
        self._default_person_email = default_person_email
        self._default_person_id = default_person_id

    def send_to_targets(self, message, targets, data):
        """Send a message to one or more dynamic targets."""
        if isinstance(targets, str):
            targets = [targets]

        for target in targets:
            target_data = dict(data)
            if "@" in target:
                target_data[ATTR_PERSON_EMAIL] = target
            else:
                target_data[ATTR_ROOM_ID] = target
            self.send_message(message, target_data)

    def send_message(self, message, data):
        """Create a Webex message."""
        room_id = data.get(ATTR_ROOM_ID) or self._default_room_id
        person_email = data.get(ATTR_PERSON_EMAIL) or self._default_person_email
        person_id = data.get(ATTR_PERSON_ID) or self._default_person_id
        markdown = data.get(ATTR_MARKDOWN)

        payload = {}
        if room_id:
            payload["roomId"] = room_id
        elif person_email:
            payload["toPersonEmail"] = person_email
        elif person_id:
            payload["toPersonId"] = person_id
        else:
            _LOGGER.error("No Cisco Webex Teams Plus room or person target configured")
            return

        if markdown:
            payload["markdown"] = markdown
        else:
            payload["text"] = message

        try:
            if self._api is None:
                _LOGGER.error("A Webex access token is required for this notification")
                return
            self._api.messages.create(**payload)
        except ApiError as ex:
            _LOGGER.error("Error sending Cisco Webex Teams Plus message: %s", ex)


class CiscoWebexTeamsNotificationService(BaseNotificationService):
    """Legacy YAML notification service for Cisco Webex Teams Plus."""

    def __init__(self, access_token, default_room_id=None, default_person_email=None, default_person_id=None):
        """Initialize the service."""
        self._sender = CiscoWebexTeamsSender(
            access_token, default_room_id, default_person_email, default_person_id
        )

    async def async_send_message(self, message="", **kwargs):
        """Send a message to Cisco Webex Teams Plus."""
        data = kwargs.get("data") or {}
        targets = kwargs.get(ATTR_TARGET)

        if targets:
            await self.hass.async_add_executor_job(self._sender.send_to_targets, message, targets, data)
            return

        await self.hass.async_add_executor_job(self._sender.send_message, message, data)


class CiscoWebexTeamsNotifyEntity(NotifyEntity):
    """Config entry notification entity for Cisco Webex Teams Plus."""

    _attr_has_entity_name = True

    def __init__(self, name, access_token, default_room_id=None, default_person_email=None, default_person_id=None):
        """Initialize the entity."""
        self._attr_name = name
        self._sender = CiscoWebexTeamsSender(
            access_token, default_room_id, default_person_email, default_person_id
        )

    async def async_send_message(self, message="", **kwargs):
        """Send a message to Cisco Webex Teams Plus."""
        data = kwargs.get("data") or {}
        targets = kwargs.get(ATTR_TARGET)

        if targets:
            await self.hass.async_add_executor_job(self._sender.send_to_targets, message, targets, data)
            return

        await self.hass.async_add_executor_job(self._sender.send_message, message, data)
