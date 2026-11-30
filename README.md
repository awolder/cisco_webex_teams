# Cisco Webex Teams for Home Assistant

Custom Home Assistant integration that sends alerts to Cisco Webex Teams by using the Webex SDK.

## Installation

Copy `custom_components/cisco_webex_teams` into your Home Assistant `config/custom_components/` directory, then restart Home Assistant.

## Setup

1. In Home Assistant, go to **Settings** -> **Devices & services**.
2. Click **Add Integration** and search for **Cisco Webex Teams**.
3. Enter a Webex access token.
4. Choose a default destination:
   - **room**: provide a Webex room ID.
   - **person**: provide a Webex user email address or person ID.

A bot token is recommended. Add the bot to any room where it needs to send alerts.

## Sending alerts

Use the Home Assistant `notify` service created by the integration.

```yaml
service: notify.cisco_webex_teams
data:
  message: "Garage door is open"
```

Override the configured target with a Webex room ID or user email address:

```yaml
service: notify.cisco_webex_teams
data:
  message: "Washer finished"
  target: "person@example.com"
```

Send Markdown by placing `markdown` under `data`:

```yaml
service: notify.cisco_webex_teams
data:
  message: "Fallback text"
  data:
    markdown: "**Alert:** Front door unlocked"
```

You can also override the destination in `data`:

```yaml
service: notify.cisco_webex_teams
data:
  message: "Motion detected"
  data:
    room_id: "Y2lzY29zcGFyazovL3VzL1JPT00v..."
```

## Configuration fields

- `access_token`: Webex bot or user access token.
- `room_id`: Default Webex room ID for room notifications.
- `person_email`: Default Webex user email address for direct notifications.
- `person_id`: Default Webex person ID for direct notifications.

## Requirements

- Home Assistant with custom integrations enabled.
- Webex SDK package: `webexteamssdk`.
