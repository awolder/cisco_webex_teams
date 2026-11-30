"""Config flow for Cisco Webex Teams Plus."""

from __future__ import annotations

import logging

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.const import CONF_NAME
from homeassistant.helpers import selector
from webexpythonsdk import ApiError, WebexAPI

from .const import (
    CONF_ACCESS_TOKEN,
    CONF_PERSON_EMAIL,
    CONF_PERSON_ID,
    CONF_ROOM_ID,
    CONF_ROOM_TITLE,
    CONF_TARGET_TYPE,
    DOMAIN,
    TARGET_CREATE_ROOM,
    TARGET_ME,
    TARGET_PERSON,
    TARGET_ROOM,
    TARGET_TYPES,
    entry_config,
)

_LOGGER = logging.getLogger(__name__)


class FlowHandler(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a Cisco Webex Teams Plus config flow."""

    VERSION = 1

    @staticmethod
    def async_get_options_flow(config_entry):
        """Create the options flow."""
        return OptionsFlowHandler(config_entry)

    async def async_step_user(self, user_input=None):
        """Handle the initial step."""
        errors = {}

        if user_input is not None:
            access_token = user_input[CONF_ACCESS_TOKEN]
            target_type = user_input[CONF_TARGET_TYPE]
            name = user_input[CONF_NAME]

            errors = validate_user_input(user_input)

            if not errors:
                api = WebexAPI(access_token=access_token)

                try:
                    me = await get_current_user(self.hass, api)
                    target_data = await prepare_target(self.hass, api, user_input, me)
                except ApiError as ex:
                    errors["base"] = api_error_key(ex)
                except Exception:
                    _LOGGER.exception("Unexpected error during Cisco Webex Teams Plus setup")
                    errors["base"] = "cannot_connect"
                else:
                    user_input.update(target_data)
                    unique_target = user_input.get(CONF_ROOM_ID) or user_input.get(CONF_PERSON_ID) or user_input.get(CONF_PERSON_EMAIL)
                    await self.async_set_unique_id(f"{person_id(me)}:{target_type}:{unique_target}")
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(title=name, data=user_input)

        return self.async_show_form(
            step_id="user",
            data_schema=user_schema(user_input),
            errors=errors,
        )

def user_schema(user_input=None):
    """Return the user step schema."""
    defaults = user_input or {}
    return vol.Schema(
        {
            vol.Required(CONF_NAME, default=defaults.get(CONF_NAME, "Cisco Webex Teams Plus")): str,
            vol.Required(CONF_ACCESS_TOKEN, default=defaults.get(CONF_ACCESS_TOKEN, "")): str,
            vol.Required(
                CONF_TARGET_TYPE,
                default=defaults.get(CONF_TARGET_TYPE, TARGET_ROOM),
            ): selector.SelectSelector(
                selector.SelectSelectorConfig(
                    options=TARGET_TYPES,
                    mode=selector.SelectSelectorMode.DROPDOWN,
                )
            ),
            vol.Optional(CONF_ROOM_ID, default=defaults.get(CONF_ROOM_ID, "")): str,
            vol.Optional(CONF_ROOM_TITLE, default=defaults.get(CONF_ROOM_TITLE, "")): str,
            vol.Optional(CONF_PERSON_EMAIL, default=defaults.get(CONF_PERSON_EMAIL, "")): str,
            vol.Optional(CONF_PERSON_ID, default=defaults.get(CONF_PERSON_ID, "")): str,
        }
    )

def options_schema(config_entry, user_input=None):
    """Return an options schema using current entry values as defaults."""
    defaults = entry_config(config_entry)
    if user_input:
        defaults.update(user_input)
    return user_schema(defaults)

def validate_user_input(user_input):
    """Validate required fields for the selected target type."""
    target_type = user_input[CONF_TARGET_TYPE]
    room_id = user_input.get(CONF_ROOM_ID)
    person_email = user_input.get(CONF_PERSON_EMAIL)
    person_id = user_input.get(CONF_PERSON_ID)
    room_title = user_input.get(CONF_ROOM_TITLE)

    if target_type == TARGET_ROOM and not room_id:
        return {CONF_ROOM_ID: "room_required"}
    if target_type == TARGET_PERSON and not (person_email or person_id):
        return {CONF_PERSON_EMAIL: "person_required"}
    if target_type == TARGET_CREATE_ROOM and not room_title:
        return {CONF_ROOM_TITLE: "room_title_required"}
    return {}


async def prepare_target(hass, api, user_input, me):
    """Validate or create the configured Webex target."""
    target_type = user_input[CONF_TARGET_TYPE]
    room_id = user_input.get(CONF_ROOM_ID)
    person_email = user_input.get(CONF_PERSON_EMAIL)
    person_id = user_input.get(CONF_PERSON_ID)
    room_title = user_input.get(CONF_ROOM_TITLE)

    if target_type == TARGET_ROOM:
        await hass.async_add_executor_job(api.rooms.get, room_id)
        return {}
    if target_type == TARGET_PERSON:
        return await prepare_person_target(hass, api, person_email, person_id)
    if target_type == TARGET_ME:
        return {CONF_PERSON_ID: person_id(me), CONF_PERSON_EMAIL: first_email(me)}
    if target_type == TARGET_CREATE_ROOM:
        room = await hass.async_add_executor_job(api.rooms.create, room_title)
        if person_email:
            await hass.async_add_executor_job(
                lambda: api.memberships.create(room.id, personEmail=person_email)
            )
        elif person_id:
            await hass.async_add_executor_job(
                lambda: api.memberships.create(room.id, personId=person_id)
            )
        return {CONF_ROOM_ID: room.id, CONF_TARGET_TYPE: TARGET_ROOM}
    return {}


async def get_current_user(hass, api):
    """Return the authenticated Webex user."""
    return await hass.async_add_executor_job(
        lambda: api._session.get("people/me", erc=200)
    )


async def prepare_person_target(hass, api, person_email, person_id):
    """Validate a direct-message target and return normalized person data."""
    if person_id:
        users = await hass.async_add_executor_job(
            lambda: list(api.people.list(id=person_id, max=1))
        )
    else:
        users = await hass.async_add_executor_job(
            lambda: list(api.people.list(email=person_email, max=1))
        )

    if not users:
        raise ApiError

    person = users[0]
    return {
        CONF_PERSON_ID: value(person, "id", person_id),
        CONF_PERSON_EMAIL: first_email(person) or person_email,
    }


def first_email(person):
    """Return the first email address from a Webex person."""
    emails = value(person, "emails") or []
    return emails[0] if emails else ""


def person_id(person):
    """Return the Webex person ID from an SDK object or raw API data."""
    return value(person, "id")


def value(source, key, default=None):
    """Return a value from either an SDK object or a dictionary."""
    if isinstance(source, dict):
        return source.get(key, default)
    return getattr(source, key, default)


def api_error_key(error):
    """Map Webex API errors to config flow translations."""
    response = getattr(error, "response", None)
    status_code = getattr(response, "status_code", None)
    if status_code in (401, 403):
        return "invalid_auth"
    if status_code == 404:
        return "target_not_found"
    return "cannot_connect"


class OptionsFlowHandler(config_entries.OptionsFlow):
    """Handle Cisco Webex Teams Plus options."""

    def __init__(self, config_entry):
        """Initialize the options flow."""
        self._config_entry = config_entry

    async def async_step_init(self, user_input=None):
        """Manage Cisco Webex Teams Plus options."""
        errors = {}

        if user_input is not None:
            errors = validate_user_input(user_input)

            if not errors:
                config = entry_config(self._config_entry)
                access_token = user_input.get(CONF_ACCESS_TOKEN) or config[CONF_ACCESS_TOKEN]
                api = WebexAPI(access_token=access_token)
                try:
                    me = await get_current_user(self.hass, api)
                    target_data = await prepare_target(self.hass, api, user_input, me)
                except ApiError as ex:
                    errors["base"] = api_error_key(ex)
                except Exception:
                    _LOGGER.exception("Unexpected error during Cisco Webex Teams Plus options setup")
                    errors["base"] = "cannot_connect"
                else:
                    options = dict(user_input)
                    options.update(target_data)
                    return self.async_create_entry(title="", data=options)

        return self.async_show_form(
            step_id="init",
            data_schema=options_schema(self._config_entry, user_input),
            errors=errors,
        )
