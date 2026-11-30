"""Config flow for Cisco Webex Teams."""

from __future__ import annotations

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.const import CONF_NAME
from homeassistant.helpers import selector
from webexteamssdk import ApiError, WebexTeamsAPI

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


class FlowHandler(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a Cisco Webex Teams config flow."""

    VERSION = 1
    CONNECTION_CLASS = config_entries.CONN_CLASS_CLOUD_POLL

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

            errors = self._validate_user_input(user_input)

            if not errors:
                api = WebexTeamsAPI(access_token=access_token)

                try:
                    me = await self.hass.async_add_executor_job(api.people.me)
                    target_data = await self._prepare_target(self.hass, api, user_input, me)
                except ApiError as ex:
                    errors["base"] = self._api_error_key(ex)
                except Exception:
                    errors["base"] = "cannot_connect"
                else:
                    user_input.update(target_data)
                    unique_target = user_input.get(CONF_ROOM_ID) or user_input.get(CONF_PERSON_ID) or user_input.get(CONF_PERSON_EMAIL)
                    await self.async_set_unique_id(f"{me.id}:{target_type}:{unique_target}")
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(title=name, data=user_input)

        return self.async_show_form(
            step_id="user",
            data_schema=self._schema(user_input),
            errors=errors,
        )

    def _schema(self, user_input):
        """Return the user step schema."""
        defaults = user_input or {}
        return vol.Schema(
            {
                vol.Required(CONF_NAME, default=defaults.get(CONF_NAME, "Webex Teams")): str,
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

    def _validate_user_input(self, user_input):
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

    async def _prepare_target(self, hass, api, user_input, me):
        """Validate or create the configured Webex target."""
        target_type = user_input[CONF_TARGET_TYPE]
        room_id = user_input.get(CONF_ROOM_ID)
        person_id = user_input.get(CONF_PERSON_ID)
        room_title = user_input.get(CONF_ROOM_TITLE)

        if target_type == TARGET_ROOM:
            await hass.async_add_executor_job(api.rooms.get, room_id)
            return {}
        if target_type == TARGET_PERSON and person_id:
            await hass.async_add_executor_job(api.people.get, person_id)
            return {}
        if target_type == TARGET_ME:
            return {CONF_PERSON_ID: me.id, CONF_PERSON_EMAIL: getattr(me, "emails", [""])[0]}
        if target_type == TARGET_CREATE_ROOM:
            room = await hass.async_add_executor_job(api.rooms.create, room_title)
            return {CONF_ROOM_ID: room.id}
        return {}

    def _options_schema(self, config_entry, user_input=None):
        """Return an options schema using current entry values as defaults."""
        defaults = entry_config(config_entry)
        if user_input:
            defaults.update(user_input)
        return self._schema(defaults)

    @staticmethod
    def _api_error_key(error):
        """Map Webex API errors to config flow translations."""
        response = getattr(error, "response", None)
        status_code = getattr(response, "status_code", None)
        if status_code in (401, 403):
            return "invalid_auth"
        if status_code == 404:
            return "target_not_found"
        return "cannot_connect"


class OptionsFlowHandler(config_entries.OptionsFlow):
    """Handle Cisco Webex Teams options."""

    def __init__(self, config_entry):
        """Initialize the options flow."""
        self._config_entry = config_entry
        self._flow = FlowHandler()

    async def async_step_init(self, user_input=None):
        """Manage Cisco Webex Teams options."""
        errors = {}

        if user_input is not None:
            errors = self._flow._validate_user_input(user_input)

            if not errors:
                config = entry_config(self._config_entry)
                api = WebexTeamsAPI(access_token=config[CONF_ACCESS_TOKEN])
                try:
                    me = await self.hass.async_add_executor_job(api.people.me)
                    target_data = await self._flow._prepare_target(self.hass, api, user_input, me)
                except ApiError as ex:
                    errors["base"] = self._flow._api_error_key(ex)
                except Exception:
                    errors["base"] = "cannot_connect"
                else:
                    options = dict(user_input)
                    options.update(target_data)
                    return self.async_create_entry(title="", data=options)

        return self.async_show_form(
            step_id="init",
            data_schema=self._flow._options_schema(self._config_entry, user_input),
            errors=errors,
        )
