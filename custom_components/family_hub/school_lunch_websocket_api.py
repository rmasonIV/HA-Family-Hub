"""Expose normalized school lunch data to authorized Live dashboard users."""

import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event

from .const import DOMAIN
from .school_lunch import OPTION, read_menu, source_options

SIGNAL = "family_hub_school_lunch_config"


def can_read(source, user):
    return user is not None and all(
        user.permissions.check_entity(entity, POLICY_READ) for entity in source["entities"]
    )


@callback
def async_setup_entry(hass, entry, entry_data):
    settings = entry.options.get(OPTION, {})
    source = source_options(settings.get("source", {}))
    if not source:
        return
    entry_data[OPTION] = source

    @callback
    def remove():
        entry_data.pop(OPTION, None)
        async_dispatcher_send(hass, SIGNAL)

    entry.async_on_unload(remove)
    async_dispatcher_send(hass, SIGNAL)


@websocket_api.websocket_command({vol.Required("type"): "family_hub/school_lunch/subscribe"})
@callback
def ws_subscribe(hass, connection, msg):
    source = None
    stop_states = None
    previous = None

    @callback
    def publish(_event=None):
        nonlocal previous
        readable = source is not None and can_read(source, connection.user)
        data = {
            "mode": "ready" if readable else "unavailable" if source else "disabled",
            "menus": [
                {"date": day.isoformat(), "items": items}
                for day, items in read_menu(source, hass.states.get).items()
            ] if readable else [],
        }
        if data != previous:
            previous = data
            connection.send_message(websocket_api.event_message(msg["id"], data))

    @callback
    def bind():
        nonlocal source, stop_states
        if stop_states:
            stop_states()
            stop_states = None
        entries = hass.data.get(DOMAIN, {}).get("entries", {})
        source = next((data[OPTION] for data in entries.values() if OPTION in data), None)
        if source and can_read(source, connection.user):
            stop_states = async_track_state_change_event(hass, source["entities"], publish)
        publish()

    stop_config = async_dispatcher_connect(hass, SIGNAL, bind)

    @callback
    def unsubscribe():
        stop_config()
        if stop_states:
            stop_states()

    connection.subscriptions[msg["id"]] = unsubscribe
    connection.send_result(msg["id"])
    bind()
