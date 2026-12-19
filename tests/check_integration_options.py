"""Regression coverage for the integration options menu and notification settings."""
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch
import json
from pathlib import Path

from homeassistant.core import HomeAssistant

from custom_components.family_hub.config_flow import FamilyHubOptionsFlow
from custom_components.family_hub.const import (
    CONF_CALENDARS, CONF_DEFAULT_NOTIFY, CONF_OVERRIDES_TEXT, CONF_POLL_MINUTES,
)


class IntegrationOptionsTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.hass = HomeAssistant(folder.name)
        self.entry = SimpleNamespace(entry_id="hub", options={})
        self.hass.config_entries = SimpleNamespace(async_get_known_entry=lambda _: self.entry)
        self.flow = FamilyHubOptionsFlow()
        self.flow.hass = self.hass
        self.flow.handler = self.entry.entry_id

    async def test_menu_navigation(self):
        menu = await self.flow.async_step_init()
        expected = [
            "calendar_management", "family_assistant", "ai_briefing", "mealie",
            "school_lunch", "notifications", "restore_backup",
        ]
        self.assertEqual(list(menu["menu_options"]), expected)
        for step, children in (
            ("notifications", ["reminders", "chore_approvals", "test_notify", "upcoming"]),
            ("restore_backup", ["restore_backup_pick", "export_backup", "import_backup"]),
            ("calendar_management", ["calendar_source", "calendar_add", "calendar_select"]),
        ):
            result = await getattr(self.flow, f"async_step_{step}")()
            self.assertEqual(list(result["menu_options"]), children)
            for child in children:
                self.assertTrue(callable(getattr(self.flow, f"async_step_{child}")))
        for path in Path("custom_components/family_hub/translations").glob("*.json"):
            steps = json.loads(path.read_text())["options"]["step"]
            self.assertTrue(set(expected) <= set(steps["init"]["menu_options"]), path)
            self.assertEqual(set(steps["notifications"]["menu_options"]),
                             {"reminders", "chore_approvals", "test_notify", "upcoming"}, path)

    async def test_reminders_preserve_legacy_and_unrelated_options(self):
        for previous in ({}, {
            CONF_CALENDARS: ["calendar.family"],
            CONF_DEFAULT_NOTIFY: "notify.old",
            CONF_OVERRIDES_TEXT: "calendar.family=notify.old",
            CONF_POLL_MINUTES: 10,
            "unrelated": {"enabled": True},
        }):
            self.entry.options = previous
            form = await self.flow.async_step_reminders()
            self.assertEqual({str(key) for key in form["data_schema"].schema},
                             {CONF_CALENDARS, CONF_POLL_MINUTES})
            values = form["data_schema"]({CONF_CALENDARS: [], CONF_POLL_MINUTES: 5})
            result = await self.flow.async_step_reminders(values)
            self.assertEqual(result["data"], {
                **previous, CONF_CALENDARS: [], CONF_POLL_MINUTES: 5,
            })

    async def test_chore_targets(self):
        self.entry.options = {"unrelated": True}
        target = "notify.mobile_app_parent"
        values = {"chore_approval_targets": [target, target]}
        self.assertTrue((await self.flow.async_step_chore_approvals(values))["errors"])
        self.hass.services.async_register("notify", "mobile_app_parent", lambda call: None)
        result = await self.flow.async_step_chore_approvals(values)
        self.assertEqual(result["data"], {"unrelated": True, "chore_approval_targets": [target]})

    async def test_notification_tools_open(self):
        self.assertEqual((await self.flow.async_step_test_notify())["type"], "form")
        with patch("custom_components.family_hub.config_flow._get_family_hub_entry_data",
                   return_value={}), patch(
            "custom_components.family_hub.config_flow._build_upcoming_summary",
            new=AsyncMock(return_value="No upcoming notifications"),
        ):
            result = await self.flow.async_step_upcoming()
            self.assertEqual(result["type"], "form")
            self.assertEqual(result["description_placeholders"]["summary"], "No upcoming notifications")
