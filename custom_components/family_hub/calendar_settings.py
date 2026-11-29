"""Shared calendar selection for Family Hub Live and its AI features."""

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
import voluptuous as vol

from .const import DOMAIN

OPTION = "calendar_settings"


def rows(options):
    """Return centrally managed rows, or None while legacy settings are in use."""
    settings = options.get(OPTION, {})
    return settings.get("rows", []) if settings.get("enabled") else None


def targets(options, role, legacy):
    """Resolve a feature's calendar list without modifying its legacy options."""
    managed = rows(options)
    if managed is None:
        return legacy
    return [row["entity"] for row in managed if row.get(role)]


@websocket_api.websocket_command({vol.Required("type"): "family_hub/calendar_settings"})
@websocket_api.async_response
async def ws_settings(hass, connection, msg):
    """Send only display settings for calendars the caller can read."""
    entry = next(
        (entry for entry in hass.config_entries.async_entries(DOMAIN)
         if entry.state is ConfigEntryState.LOADED),
        None,
    )
    managed = rows(entry.options) if entry else None
    display = None if managed is None else [
        {"entity": row["entity"], "name": row.get("name", ""), "color": row.get("color", ""),
         "display": bool(row.get("display"))}
        for row in managed
        if connection.user.permissions.check_entity(row["entity"], POLICY_READ)
    ]
    connection.send_result(msg["id"], display)
