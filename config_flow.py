"""Config flow for Cisco Webex Teams Plus."""

from __future__ import annotations

import logging
from urllib.parse import urlsplit

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.const import CONF_NAME
from homeassistant.helpers import selector
from webexpythonsdk import ApiError, WebexAPI

from .const import (
    CONF_ACCESS_TOKEN,
    CONF_EXTERNAL_URL,
    CONF_OAUTH_CLIENT_ID,
    CONF_OAUTH_CLIENT_SECRET,
    CONF_OAUTH_REDIRECT_URI,
    CONF_OAUTH_SCOPES,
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
        """Configure the Webex account and OAuth integration."""
        errors = {}
        if user_input is not None:
            access_token = user_input.get(CONF_ACCESS_TOKEN)
            target_type = user_input[CONF_TARGET_TYPE]
            name = user_input[CONF_NAME]

            errors = validate_oauth_input(user_input)
            if access_token and target_type:
                errors.update(validate_user_input(user_input))

            if not errors:
                try:
                    if access_token and target_type:
                        api = WebexAPI(access_token=access_token)
                        me = await get_current_user(self.hass, api)
                        target_data = await prepare_target(self.hass, api, user_input, me)
                    else:
                        target_data = {}
                except ApiError as ex:
                    errors["base"] = api_error_key(ex)
                except Exception:
                    _LOGGER.exception("Unexpected error during Cisco Webex Teams Plus setup")
                    errors["base"] = "cannot_connect"
                else:
                    user_input.update(target_data)
                    if not access_token:
                        user_input.pop(CONF_ACCESS_TOKEN, None)
                    configured_url = normalized_external_url(user_input[CONF_EXTERNAL_URL])
                    user_input[CONF_EXTERNAL_URL] = configured_url
                    user_input[CONF_OAUTH_REDIRECT_URI] = oauth_redirect_uri(configured_url)
                    unique_target = (
                        user_input.get(CONF_ROOM_ID)
                        or user_input.get(CONF_PERSON_ID)
                        or user_input.get(CONF_PERSON_EMAIL)
                        or user_input[CONF_NAME]
                    )
                    unique_id = f"{target_type}:{unique_target}"
                    await self.async_set_unique_id(unique_id)
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(title=name, data=user_input)

        return self.async_show_form(
            step_id="user",
            data_schema=user_schema(
                user_input,
                self.hass.config_entries.async_entries(DOMAIN),
                self.hass,
            ),
            errors=errors,
        )


def user_schema(user_input=None, config_entries=(), hass: HomeAssistant | None = None):
    """Return the user step schema."""
    defaults = user_input or {}
    if isinstance(config_entries, ConfigEntry):
        config_entries = (config_entries,)
    existing = entry_config(config_entries[0]) if config_entries else {}
    hass_external_url = getattr(hass.config, "external_url", None) if hass else None
    external_url = (
        defaults.get(CONF_EXTERNAL_URL)
        or hass_external_url
        or existing.get(CONF_EXTERNAL_URL)
        or existing.get("external_url")
        or "https://homeassistant.domain.com"
    )
    if not isinstance(external_url, str):
        external_url = "https://homeassistant.domain.com"
    schema = {
        vol.Required(CONF_NAME, default=defaults.get(CONF_NAME, "Cisco Webex Teams Plus")): str,
        vol.Optional(CONF_ACCESS_TOKEN, default=defaults.get(CONF_ACCESS_TOKEN, "")): str,
        vol.Optional(CONF_OAUTH_CLIENT_ID, default=defaults.get(CONF_OAUTH_CLIENT_ID, "")): str,
        vol.Optional(CONF_OAUTH_CLIENT_SECRET, default=defaults.get(CONF_OAUTH_CLIENT_SECRET, "")): str,
        vol.Optional(
            CONF_OAUTH_SCOPES,
            default=defaults.get(
                CONF_OAUTH_SCOPES, "spark:messages_read spark:messages_write"
            ),
        ): str,
        vol.Optional(
            CONF_EXTERNAL_URL,
            default=external_url,
        ): str,
        vol.Optional(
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
    return vol.Schema(schema)


def options_schema(config_entry, user_input=None):
    """Return an options schema using current entry values as defaults."""
    defaults = entry_config(config_entry)
    if user_input:
        defaults.update(user_input)
    schema = user_schema(defaults, [config_entry])
    schema.schema.pop(
        vol.Optional(CONF_ACCESS_TOKEN, default=defaults.get(CONF_ACCESS_TOKEN, "")),
        None,
    )
    for key in (
        vol.Optional(CONF_TARGET_TYPE, default=defaults.get(CONF_TARGET_TYPE, TARGET_ROOM)),
        vol.Optional(CONF_ROOM_ID, default=defaults.get(CONF_ROOM_ID, "")),
        vol.Optional(CONF_ROOM_TITLE, default=defaults.get(CONF_ROOM_TITLE, "")),
        vol.Optional(CONF_PERSON_EMAIL, default=defaults.get(CONF_PERSON_EMAIL, "")),
        vol.Optional(CONF_PERSON_ID, default=defaults.get(CONF_PERSON_ID, "")),
    ):
        schema.schema.pop(key, None)
    return schema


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


def validate_oauth_input(user_input):
    """Validate OAuth app credentials and the HTTPS callback origin."""
    errors = {}
    for key in (CONF_OAUTH_CLIENT_ID, CONF_OAUTH_CLIENT_SECRET):
        value = user_input.get(key, "")
        if not isinstance(value, str) or not value.strip():
            errors[key] = "oauth_credentials_required"

    scopes = user_input.get(CONF_OAUTH_SCOPES, "")
    if not isinstance(scopes, str) or not scopes.strip():
        errors[CONF_OAUTH_SCOPES] = "oauth_scopes_required"

    external_value = user_input.get(CONF_EXTERNAL_URL, "")
    external_url = (
        external_value.strip().rstrip("/")
        if isinstance(external_value, str)
        else ""
    )
    parsed = urlsplit(external_url)
    try:
        parsed.port
    except ValueError:
        errors[CONF_EXTERNAL_URL] = "invalid_external_url"
    if (
        parsed.scheme != "https"
        or not parsed.netloc
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username
        or parsed.password
    ):
        errors[CONF_EXTERNAL_URL] = "invalid_external_url"
    return errors


def normalized_external_url(value):
    """Normalize a validated Home Assistant external origin."""
    return value.strip().rstrip("/")


def oauth_redirect_uri(external_url):
    """Return the fixed Webex OAuth callback URI."""
    return f"{external_url}/api/{DOMAIN}/callback"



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
        super().__init__()
        self._config_entry = config_entry

    async def async_step_init(self, user_input=None):
        """Manage Cisco Webex Teams Plus options."""
        errors = {}

        if user_input is not None:
            errors = {}
            config = entry_config(self._config_entry)
            for key in (CONF_OAUTH_CLIENT_ID, CONF_OAUTH_CLIENT_SECRET):
                if not user_input.get(key) and not config.get(key):
                    errors[key] = "oauth_credentials_required"
                elif not user_input.get(key):
                    user_input[key] = config[key]
            if (
                not user_input.get(CONF_OAUTH_SCOPES)
                and not config.get(CONF_OAUTH_SCOPES)
            ):
                user_input[CONF_OAUTH_SCOPES] = "spark:messages_read spark:messages_write"
            if not user_input.get(CONF_EXTERNAL_URL):
                user_input[CONF_EXTERNAL_URL] = (
                    getattr(self.hass.config, "external_url", None)
                    or config.get(CONF_EXTERNAL_URL)
                    or config.get("external_url")
                    or ""
                )
            if not user_input.get(CONF_TARGET_TYPE) and config.get(CONF_TARGET_TYPE):
                user_input[CONF_TARGET_TYPE] = config[CONF_TARGET_TYPE]
            target_type = user_input.get(CONF_TARGET_TYPE)
            submitted_external_url = user_input.get(CONF_EXTERNAL_URL)
            configured_external_url = (
                (user_input.get(CONF_EXTERNAL_URL) or "").rstrip("/")
                or config.get(CONF_EXTERNAL_URL)
                or config.get("external_url")
                or getattr(self.hass.config, "external_url", None)
            )
            if not submitted_external_url and configured_external_url:
                user_input[CONF_EXTERNAL_URL] = configured_external_url
            oauth_input = {
                CONF_OAUTH_CLIENT_ID: user_input.get(CONF_OAUTH_CLIENT_ID)
                or config.get(CONF_OAUTH_CLIENT_ID, ""),
                CONF_OAUTH_CLIENT_SECRET: user_input.get(CONF_OAUTH_CLIENT_SECRET)
                or config.get(CONF_OAUTH_CLIENT_SECRET, ""),
                CONF_OAUTH_SCOPES: user_input.get(CONF_OAUTH_SCOPES)
                or config.get(CONF_OAUTH_SCOPES, "spark:messages_read spark:messages_write"),
                CONF_EXTERNAL_URL: configured_external_url or "https://homeassistant.domain.com",
            }
            scopes_value = oauth_input[CONF_OAUTH_SCOPES]
            if isinstance(scopes_value, str):
                oauth_input[CONF_OAUTH_SCOPES] = " ".join(scopes_value.split())
            errors.update(validate_oauth_input(oauth_input))
            if not errors:
                access_token = user_input.get(CONF_ACCESS_TOKEN) or config.get(CONF_ACCESS_TOKEN)
                try:
                    if (
                        access_token
                        and target_type
                        and target_type != config.get(CONF_TARGET_TYPE)
                    ):
                        errors.update(validate_user_input(user_input))
                        if errors:
                            resolved_url = normalized_external_url(
                                configured_external_url
                                or "https://homeassistant.domain.com"
                            )
                            return self.async_show_form(
                                step_id="init",
                                data_schema=options_schema(self._config_entry, user_input),
                                errors=errors,
                                description_placeholders={
                                    "oauth_redirect_uri": oauth_redirect_uri(
                                        resolved_url
                                    )
                                },
                            )
                        api = WebexAPI(access_token=access_token)
                        me = await get_current_user(self.hass, api)
                        target_data = await prepare_target(self.hass, api, user_input, me)
                    else:
                        target_data = {}
                except ApiError as ex:
                    errors["base"] = api_error_key(ex)
                except Exception:
                    _LOGGER.exception("Unexpected error during Cisco Webex Teams Plus options setup")
                    errors["base"] = "cannot_connect"
                else:
                    options = dict(user_input)
                    options.update(target_data)
                    if not target_type:
                        for key in (
                            CONF_ROOM_ID,
                            CONF_ROOM_TITLE,
                            CONF_PERSON_EMAIL,
                            CONF_PERSON_ID,
                        ):
                            if key in config:
                                options[key] = config[key]
                    else:
                        options[CONF_TARGET_TYPE] = target_type
                    for key in (CONF_OAUTH_CLIENT_ID, CONF_OAUTH_CLIENT_SECRET):
                        if oauth_input[key]:
                            options[key] = oauth_input[key]
                    options[CONF_OAUTH_SCOPES] = oauth_input[CONF_OAUTH_SCOPES]
                    options[CONF_EXTERNAL_URL] = normalized_external_url(
                        oauth_input[CONF_EXTERNAL_URL]
                    )
                    options[CONF_OAUTH_REDIRECT_URI] = oauth_redirect_uri(
                        options[CONF_EXTERNAL_URL]
                    )
                    if access_token:
                        options[CONF_ACCESS_TOKEN] = access_token
                    else:
                        options.pop(CONF_ACCESS_TOKEN, None)
                    return self.async_create_entry(title="", data=options)

        defaults = entry_config(self._config_entry)
        hass_external_url = getattr(self.hass.config, "external_url", None)
        displayed_url = normalized_external_url(
            hass_external_url
            or defaults.get(CONF_EXTERNAL_URL)
            or defaults.get("external_url")
            or "https://homeassistant.domain.com"
        )
        return self.async_show_form(
            step_id="init",
            data_schema=options_schema(self._config_entry, user_input),
            errors=errors,
            description_placeholders={
                "oauth_redirect_uri": oauth_redirect_uri(displayed_url)
            },
        )
