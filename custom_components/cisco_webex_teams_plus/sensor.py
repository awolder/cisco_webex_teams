"""Sensor platform for Cisco Webex Teams Plus chat rooms."""

from __future__ import annotations

import logging

from homeassistant.components.sensor import SensorEntity
from webexpythonsdk import ApiError, WebexAPI

from .const import CONF_ACCESS_TOKEN, CONF_ROOM_ID, CONF_ROOM_TITLE, entry_config

_LOGGER = logging.getLogger(__name__)

MESSAGE_LIMIT = 25


async def async_setup_entry(hass, entry, async_add_entities):
    """Set up Cisco Webex Teams Plus chat room sensors from a config entry."""
    config = entry_config(entry)
    room_id = config.get(CONF_ROOM_ID)
    if not room_id:
        _LOGGER.debug("Skipping Cisco Webex Teams Plus chatroom sensor without a room ID")
        return

    async_add_entities(
        [
            CiscoWebexTeamsRoomSensor(
                name=entry.title,
                access_token=config[CONF_ACCESS_TOKEN],
                room_id=room_id,
                configured_room_title=config.get(CONF_ROOM_TITLE),
            )
        ],
        True,
    )


class CiscoWebexTeamsRoomSensor(SensorEntity):
    """Represent a Cisco Webex Teams Plus room for dashboard cards."""

    _attr_icon = "mdi:chat"
    _attr_should_poll = True

    def __init__(self, name, access_token, room_id, configured_room_title=None):
        """Initialize the room sensor."""
        self._api = WebexAPI(access_token=access_token)
        self._attr_name = f"{name} Chatroom"
        self._attr_unique_id = room_id
        self._room_id = room_id
        self._available = True
        self._room_title = configured_room_title
        self._latest_message = None
        self._messages = []
        self._people = []

    async def async_update(self):
        """Fetch room details and recent messages."""
        try:
            room, messages, people = await self.hass.async_add_executor_job(self._fetch_room)
        except ApiError as ex:
            _LOGGER.warning("Error updating Cisco Webex Teams Plus room %s: %s", self._room_id, ex)
            self._available = True
            self._latest_message = None
            self._messages = []
            self._people = []
            return

        self._available = True
        self._room_title = getattr(room, "title", None) or self._room_title
        self._messages = messages
        self._people = people
        self._latest_message = messages[-1].get("text") if messages else None

    def _fetch_room(self):
        """Fetch room information, recent messages, and memberships from Webex."""
        room = self._api.rooms.get(self._room_id)
        messages = []
        people = []

        for message in self._api.messages.list(roomId=self._room_id, max=MESSAGE_LIMIT):
            messages.append(
                {
                    "id": getattr(message, "id", None),
                    "person_email": getattr(message, "personEmail", None),
                    "person_id": getattr(message, "personId", None),
                    "text": getattr(message, "text", None),
                    "markdown": getattr(message, "markdown", None),
                    "created": getattr(message, "created", None),
                }
            )

        messages.reverse()

        for membership in self._api.memberships.list(roomId=self._room_id, max=100):
            people.append(
                {
                    "id": getattr(membership, "personId", None),
                    "email": getattr(membership, "personEmail", None),
                    "display_name": getattr(membership, "personDisplayName", None),
                }
            )

        return room, messages, people

    @property
    def available(self):
        """Return True when room data is available."""
        return self._available

    @property
    def native_value(self):
        """Return the latest chat room message."""
        return self._latest_message or self._room_title

    @property
    def extra_state_attributes(self):
        """Return room details for dashboard cards."""
        return {
            "room_id": self._room_id,
            "room_title": self._room_title,
            "latest_message": self._latest_message,
            "messages": self._messages,
            "people": self._people,
            "people_count": len(self._people),
        }
