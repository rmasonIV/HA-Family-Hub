"""Exercise the calendar options flow and runtime roles with HA Core."""

from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import Mock

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant

from custom_components.family_hub import assistant, briefing, calendar_settings
from custom_components.family_hub.config_flow import FamilyHubOptionsFlow
from custom_components.family_hub.const import DOMAIN, PERMISSION_EDIT_EVENT


class CalendarSettingsTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.hass = HomeAssistant(folder.name)
        self.entry = SimpleNamespace(
            entry_id="hub", state=ConfigEntryState.LOADED,
            options={
                briefing.OPTION: {briefing.CONF_CALENDARS: ["calendar.school"]},
                assistant.OPTION: {"enabled": True, "calendars": ["calendar.google"]},
                "unrelated": {"value": 1},
            },
        )
        self.hass.config_entries = SimpleNamespace(
            async_get_known_entry=lambda _: self.entry, async_entries=lambda _: [self.entry],
        )
        self.flow = FamilyHubOptionsFlow()
        self.flow.hass = self.hass
        self.flow.handler = self.entry.entry_id
        for entity in ("google", "school", "dinner", "sports"):
            self.hass.states.async_set(
                f"calendar.{entity}", "off", {"supported_features": 1 if entity == "google" else 0}
            )

    def save(self, result):
        self.assertEqual(result["type"], "create_entry")
        self.entry.options = result["data"]

    async def test_migrate_edit_reorder_remove_and_disable(self):
        legacy = dict(self.entry.options)
        self.assertIsNone(calendar_settings.rows(self.entry.options))
        form = await self.flow.async_step_calendar_add()
        values = form["data_schema"]({"entity": "calendar.sports", "position": "1"})
        self.save(await self.flow.async_step_calendar_add(values))
        self.assertIsNone(calendar_settings.rows(self.entry.options))
        self.assertEqual(
            (await self.flow.async_step_calendar_add(values))["errors"], {"entity": "calendar_duplicate"}
        )
        dinner = {**values, "entity": "calendar.dinner", "assistant": True}
        self.assertEqual(
            (await self.flow.async_step_calendar_add(dinner))["errors"],
            {"assistant": "assistant_writable_required"},
        )
        self.save(await self.flow.async_step_calendar_add({**dinner, "assistant": False}))
        await self.flow.async_step_calendar_select({"entity": "calendar.google"})
        self.save(await self.flow.async_step_calendar_edit({
            **values, "entity": "calendar.google", "name": "Family", "color": "#123abc", "assistant": True,
        }))
        self.save(await self.flow.async_step_calendar_source({"enabled": True}))
        self.assertEqual(calendar_settings.targets(self.entry.options, "display", []),
                         ["calendar.google", "calendar.dinner", "calendar.sports"])
        self.assertEqual(calendar_settings.targets(self.entry.options, "briefing", []), ["calendar.school"])
        self.assertEqual(calendar_settings.targets(self.entry.options, "assistant", []), ["calendar.google"])
        await self.flow.async_step_calendar_select({"entity": "calendar.sports"})
        self.save(await self.flow.async_step_calendar_edit({**values, "remove": True}))
        self.save(await self.flow.async_step_calendar_source({"enabled": False}))
        self.assertEqual({key: self.entry.options[key] for key in legacy}, legacy)
        self.assertIsNone(calendar_settings.rows(self.entry.options))

    async def test_assistant_form_opens_with_legacy_and_managed_calendars(self):
        for managed in (False, True):
            with self.subTest(managed=managed):
                self.entry.options[calendar_settings.OPTION] = {
                    "enabled": managed, "rows": [
                        {"entity": "calendar.google", "assistant": True},
                        {"entity": "calendar.school", "assistant": False},
                    ],
                }
                form = await self.flow.async_step_family_assistant()
                self.assertEqual(form["type"], "form")
                fields = {str(key): value for key, value in form["data_schema"].schema.items()}
                self.assertEqual("calendars" in fields, not managed)
                config = fields["default_calendar"].config
                if managed:
                    self.assertEqual(config["include_entities"], ["calendar.google"])
                else:
                    self.assertNotIn("include_entities", config)

    async def test_frontend_scope_and_assistant_permissions(self):
        self.entry.options[calendar_settings.OPTION] = {"enabled": True, "rows": [
            {"entity": "calendar.google", "name": "Family", "color": "#123abc", "display": True,
             "assistant": True, "briefing": True, "api_token": "private"},
            {"entity": "calendar.sports", "name": "Sports", "display": True, "assistant": True},
        ]}
        self.hass.data[DOMAIN] = {"entries": {"hub": {"permissions": {
            "reader": {PERMISSION_EDIT_EVENT: True}
        }}}}
        user = SimpleNamespace(id="reader", is_admin=False, permissions=Mock())
        user.permissions.check_entity.side_effect = lambda entity, _: entity == "calendar.google"
        connection = SimpleNamespace(user=user, send_result=Mock())
        await calendar_settings.ws_settings.__wrapped__(self.hass, connection, {"id": 1})
        connection.send_result.assert_called_once_with(1, [
            {"entity": "calendar.google", "name": "Family", "color": "#123abc", "display": True},
        ])
        self.assertEqual(list(assistant._access(self.hass, connection)[2]), ["calendar.google"])
        user.permissions.check_entity.return_value = True
        user.permissions.check_entity.side_effect = None
        self.assertEqual(list(assistant._access(self.hass, connection)[2]), ["calendar.google"])
        user.permissions.check_entity.side_effect = lambda entity, policy: policy != "control"
        self.assertEqual(assistant._access(self.hass, connection)[2], {})
