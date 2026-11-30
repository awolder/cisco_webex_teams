# Cisco Webex Teams Plus for Home Assistant

Custom Home Assistant integration that adds Webex room dashboard features and extra configuration options without replacing Home Assistant's built-in Cisco Webex Teams integration.

## What this repository contains

This repository is a **Home Assistant custom integration**. It is not a dashboard-only package, theme, or template.

Home Assistant should load it from this folder:

```text
/config/custom_components/cisco_webex_teams_plus/
```

The dashboard example is separate and optional:

```text
examples/dashboard.yaml
```

Do not copy the whole repository into Home Assistant as a dashboard or theme. Copy only the integration folder into `custom_components`, then use the dashboard YAML separately in Lovelace.

The integration includes Cisco Webex icon and logo assets in `custom_components/cisco_webex_teams_plus/brand/`. If Home Assistant still shows "icon not available", restart Home Assistant and clear the browser cache so the frontend reloads the integration brand assets.

## Installation

Copy `custom_components/cisco_webex_teams_plus` into your Home Assistant `config/custom_components/` directory, then restart Home Assistant.

## Setup

1. In Home Assistant, go to **Settings** -> **Devices & services**.
2. Click **Add Integration** and search for **Cisco Webex Teams Plus**.
3. Enter a Webex access token.
4. Choose a default destination:
   - **room**: provide an existing Webex room ID.
   - **person**: provide a Webex user email address or person ID.
   - **me**: send direct messages to the Webex account that owns the token.
   - **create_room**: create a new Webex room by entering a room title.

A bot token is recommended for room alerts. A user token can be used when you want direct messages sent to that Webex user.

After setup, open the integration's **Configure** menu to change the destination, switch to direct messages to yourself, or create a room.

## Avoid the built-in Cisco Webex Teams integration

Home Assistant also includes a built-in integration named **Cisco Webex Teams** with the domain `cisco_webex_teams`. Cisco Webex Teams Plus uses the separate domain `cisco_webex_teams_plus`.

If your logs mention `homeassistant.components.cisco_webex_teams.notify` or `components/cisco_webex_teams/notify.py`, Home Assistant is using the built-in integration, not this Plus integration. Remove or disable any old YAML such as:

```yaml
notify:
  - platform: cisco_webex_teams
```

Then restart Home Assistant and add **Cisco Webex Teams Plus** from **Settings** -> **Devices & services**. Use the Plus notify service, for example `notify.cisco_webex_teams_plus`.

The built-in integration only supports an existing Webex room ID for notifications. It does not support entering an email address or room name as the notification target, which can produce Webex 404 errors during startup.

## Chatroom dashboard entity

When the default destination is a Webex room, the integration also creates one `sensor` entity for that room. Add this entity to a Lovelace Entities card or Tile card to drop the chatroom onto a dashboard.

Use the entity that Home Assistant creates for your room, usually named after your integration entry, such as `sensor.cisco_webex_teams_plus_chatroom`. Do not hard-code a second duplicate entity; if Home Assistant shows an old disabled or warning entity from a previous test, delete the stale entity from **Settings** -> **Devices & services** -> **Entities**.

The sensor state shows the room title or latest message when available, and exposes these attributes:

- `room_id`
- `room_title`
- `latest_message`
- `messages`: the latest Webex messages, including sender, text, Markdown, and creation time

Example dashboard card. This YAML is a **Lovelace dashboard card**, not an integration, theme, or template:

```yaml
type: entities
title: Webex Room
entities:
  - entity: sensor.cisco_webex_teams_plus_chatroom
    name: Latest Webex message
```

A Webex-style custom dashboard card is included at `/cisco_webex_teams_plus/webex-chat-card.js`. The integration registers this card with the Home Assistant frontend at startup. If your Home Assistant version does not load integration-provided frontend modules automatically, add it manually as a Lovelace resource:

```yaml
url: /cisco_webex_teams_plus/webex-chat-card.js
type: module
```

After updating the integration, restart Home Assistant and hard-refresh the browser before adding the card.

Webex-style chat card:

```yaml
type: custom:webex-chat-card
entity: sensor.cisco_webex_teams_plus_chatroom
title: HomeAssistant Notifications
action: cisco_webex_teams_plus.send_message
placeholder: Write a message to HomeAssistant Notifications
```

The card renders the room title, recent messages, Webex-style tabs and composer controls, and sends typed messages through the Plus `cisco_webex_teams_plus.send_message` action. The Messages tab uses the room sensor's Webex message history; the People tab lists Webex space members and lets you choose one as a direct-message target. `service` is still accepted for older card YAML, but `action` avoids Home Assistant interpreting the custom card option as a dashboard action path.

To post from a basic dashboard, create a Button card that calls the Plus action:

```yaml
type: button
name: Send Webex alert
icon: mdi:message-alert
tap_action:
  action: call-service
  service: cisco_webex_teams_plus.send_message
  data:
    message: "Alert from Home Assistant dashboard"
```

## Sending alerts

Use the Home Assistant `notify` service created by the integration.

```yaml
service: notify.cisco_webex_teams_plus
data:
  message: "Garage door is open"
```

Override the configured target with a Webex room ID or user email address:

```yaml
service: notify.cisco_webex_teams_plus
data:
  message: "Washer finished"
  target: "person@example.com"
```

Send Markdown by placing `markdown` under `data`:

```yaml
service: notify.cisco_webex_teams_plus
data:
  message: "Fallback text"
  data:
    markdown: "**Alert:** Front door unlocked"
```

You can also override the destination in `data`:

```yaml
service: notify.cisco_webex_teams_plus
data:
  message: "Motion detected"
  data:
    room_id: "Y2lzY29zcGFyazovL3VzL1JPT00v..."
```

## Configuration fields

- `access_token`: Webex bot or user access token.
- `target_type`: `room`, `person`, `me`, or `create_room`.
- `room_id`: Default Webex room ID for room notifications.
- `room_title`: Title to use when creating a new Webex room.
- `person_email`: Default Webex user email address for direct notifications.
- `person_id`: Default Webex person ID for direct notifications.

## Requirements

- Home Assistant with custom integrations enabled.
- Webex SDK package: `webexpythonsdk`.
