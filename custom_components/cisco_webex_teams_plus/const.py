"""Constants for the Cisco Webex Teams Plus integration."""

DOMAIN = "cisco_webex_teams_plus"
CONF_ACCESS_TOKEN = "access_token"
CONF_OAUTH_CLIENT_ID = "oauth_client_id"
CONF_OAUTH_CLIENT_SECRET = "oauth_client_secret"
CONF_EXTERNAL_URL = "external_url"
CONF_OAUTH_REDIRECT_URI = "oauth_redirect_uri"
CONF_OAUTH_SCOPES = "oauth_scopes"
CONF_ROOM_ID = "room_id"
CONF_PERSON_EMAIL = "person_email"
CONF_PERSON_ID = "person_id"
CONF_TARGET_TYPE = "target_type"
CONF_ROOM_TITLE = "room_title"
TARGET_ROOM = "room"
TARGET_PERSON = "person"
TARGET_ME = "me"
TARGET_CREATE_ROOM = "create_room"
TARGET_TYPES = [TARGET_ROOM, TARGET_PERSON, TARGET_ME, TARGET_CREATE_ROOM]


def entry_config(entry):
    """Return config entry data merged with user options."""
    return {**entry.data, **entry.options}
