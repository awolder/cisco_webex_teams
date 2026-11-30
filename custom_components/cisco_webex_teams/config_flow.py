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
    CONF_TARGET_TYPE,
    DOMAIN,
    TARGET_PERSON,
    TARGET_ROOM,
)


class FlowHandler(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a Cisco Webex Teams config flow."""

    VERSION = 1
    CONNECTION_CLASS = config_entries.CONN_CLASS_CLOUD_PUSH

    async def async_step_user(self, user_input=None):
        """Handle the initial step."""
        errors = {}

        if user_input is not None:
            access_token = user_input[CONF_ACCESS_TOKEN]
            target_type = user_input[CONF_TARGET_TYPE]
            room_id = user_input.get(CONF_ROOM_ID)
            person_email = user_input.get(CONF_PERSON_EMAIL)
            person_id = user_input.get(CONF_PERSON_ID)
            name = user_input[CONF_NAME]

            if target_type == TARGET_ROOM and not room_id:
                errors[CONF_ROOM_ID] = "room_required"
            elif target_type == TARGET_PERSON and not (person_email or person_id):
                errors[CONF_PERSON_EMAIL] = "person_required"

            if not errors:
                api = WebexTeamsAPI(access_token=access_token)

                try:
                    me = await self.hass.async_add_executor_job(api.people.me)
                    await self._validate_target(api, target_type, room_id, person_id)
                except ApiError as ex:
                    errors["base"] = self._api_error_key(ex)
                except Exception:
                    errors["base"] = "cannot_connect"
                else:
                    unique_target = room_id or person_id or person_email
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
                        options=[TARGET_ROOM, TARGET_PERSON],
                        mode=selector.SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Optional(CONF_ROOM_ID, default=defaults.get(CONF_ROOM_ID, "")): str,
                vol.Optional(CONF_PERSON_EMAIL, default=defaults.get(CONF_PERSON_EMAIL, "")): str,
                vol.Optional(CONF_PERSON_ID, default=defaults.get(CONF_PERSON_ID, "")): str,
            }
        )

    async def _validate_target(self, api, target_type, room_id, person_id):
        """Validate the configured Webex target where possible."""
        if target_type == TARGET_ROOM:
            await self.hass.async_add_executor_job(api.rooms.get, room_id)
        elif person_id:
            await self.hass.async_add_executor_job(api.people.get, person_id)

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
