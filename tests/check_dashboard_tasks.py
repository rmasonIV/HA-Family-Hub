"""Run from the repository root with Home Assistant installed."""
import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from custom_components.family_hub import chores_websocket_api as api, reward_engine, store


class Connection:
    def __init__(self, user_id, *, admin=False):
        self.user = SimpleNamespace(id=user_id, is_admin=admin)
        self.error = None
        self.result = None

    def send_result(self, _message_id, result):
        self.result = result

    def send_error(self, _message_id, code, _message):
        self.error = code


async def check_dashboard_tasks():
    stored = store.default_rewards()
    rewards = stored["dashboard_tasks"]
    admin = Connection("admin", admin=True)
    kiosk = Connection("kiosk")
    stranger = Connection("stranger")
    saved = AsyncMock()
    events = []
    hass = SimpleNamespace(
        config_entries=SimpleNamespace(async_entries=lambda _: []),
        auth=SimpleNamespace(async_get_user=AsyncMock(return_value=SimpleNamespace(
            is_admin=False, is_active=True, system_generated=False,
        ))),
        bus=SimpleNamespace(async_fire=lambda *args: events.append(args)),
    )

    async def act(connection, operation, expected_error=None, **data):
        connection.error = None
        await api.ws_dashboard_tasks_act.__wrapped__(hass, connection, {
            "id": 1, "op": operation, "data": data,
        })
        assert connection.error == expected_error, (operation, connection.error, expected_error)

    def account(user_id, *, active=True, admin=False, system=False):
        return SimpleNamespace(id=user_id, name=user_id, is_active=active,
                               is_admin=admin, system_generated=system)

    accounts = {user.id: user for user in (
        account("kiosk"), account("administrator", admin=True),
        account("inactive", active=False), account("system", system=True),
    )}
    hass.auth.async_get_users = AsyncMock(return_value=list(accounts.values()))
    hass.auth.async_get_user = AsyncMock(side_effect=accounts.get)
    await api.ws_dashboard_kiosk_users.__wrapped__(hass, admin, {"id": 1})
    assert admin.result == {"users": [{"id": "kiosk", "name": "kiosk"}]}
    await api.ws_dashboard_kiosk_users.__wrapped__(hass, kiosk, {"id": 1})
    assert kiosk.error == "forbidden" and kiosk.result is None

    with patch.object(api, "_entry_data_or_error", return_value={"rewards": stored}), patch.object(api, "_save_rewards", saved):
        for name, color in [("Alex", "#9acdf5"), ("Sam", "#efadd0")]:
            await act(admin, "save_profile", name=name, role="child", avatar="girl", color=color, enabled=True,
                      ha_user_id=name.lower())
        alex, sam = rewards["dashboard_profiles"]
        for user_id in ("administrator", "inactive", "system", "missing"):
            await act(admin, "set_kiosk", "invalid_kiosk", user_id=user_id)
        await act(admin, "set_kiosk", user_id="kiosk")
        accounts["kiosk"].is_active = False
        await api.ws_dashboard_kiosk_users.__wrapped__(hass, admin, {"id": 1})
        assert admin.result == {"users": []}
        assert rewards["dashboard_kiosk_user"] == "kiosk"
        await act(admin, "set_kiosk", "invalid_kiosk", user_id="kiosk")
        await act(admin, "set_kiosk", user_id=None)
        assert rewards["dashboard_kiosk_user"] is None
        accounts["kiosk"].is_active = True
        await act(admin, "set_kiosk", user_id="kiosk")
        pet = dict(name="Scout", role="pet", avatar="pet", color="#deb78a", enabled=True)
        await act(admin, "save_profile", **pet)
        dog = next(reversed(rewards["dashboard_profiles"]))
        assert next(card for card in api._dashboard_state(kiosk, rewards)["profiles"] if card["id"] == dog)["species"] == "other"
        await act(admin, "save_profile", **(pet | {"name": "Clover", "species": "cat"}))
        cat = next(reversed(rewards["dashboard_profiles"]))
        assert cat != dog
        rewards["dashboard_profiles"][dog].pop("species")
        assert next(card for card in api._dashboard_state(admin, rewards)["profiles"] if card["id"] == dog)["species"] == "other"
        await act(admin, "save_profile", "invalid_input", **(pet | {"species": "plant"}))
        await act(kiosk, "save_profile", "forbidden", profile_id=dog, **pet)
        await act(admin, "save_profile", profile_id=dog, **(pet | {"species": "dog", "enabled": False}))
        assert dog in rewards["dashboard_profiles"]
        assert not api._dashboard_can_select(kiosk, rewards, dog)
        await act(admin, "save_profile", profile_id=dog, **pet)
        dogs = [card for card in api._dashboard_state(kiosk, rewards)["profiles"] if card["id"] == dog]
        assert len(dogs) == 1 and dogs[0]["species"] == "dog" and "coins" not in dogs[0]
        await act(admin, "save_chore", title="Dishes", coins=15, expectation="Empty rack", icon="mdi:dishwasher")
        chore_id, = rewards["dashboard_chores"]
        chore_values = dict(item_id=chore_id, title="Dishes", coins=15, expectation="Empty rack", icon="mdi:dishwasher")
        await act(admin, "save_chore", "invalid_subject", subject_profile_id=alex, **chore_values)
        await act(admin, "save_chore", subject_profile_id=cat, care_type="feeding", **chore_values)
        await act(admin, "save_chore", **chore_values)
        assert rewards["dashboard_chores"][chore_id]["subject_profile_id"] == cat
        assert "subject_profile_id" not in api._dashboard_state(Connection("alex"), rewards)["chores"][0]
        await act(kiosk, "submit", "forbidden", item_id=chore_id, occurrence=0, profile_id=dog)
        first_occurrence = {"item_id": chore_id, "occurrence": 0}
        await act(admin, "save_reward", title="Game time", coins=60)
        item, = rewards["catalog"]
        await act(admin, "adjust", profile_id=alex, delta=80, reason="Opening balance")
        try:
            reward_engine.redeem_item(stored, "alex", item["id"])
        except reward_engine.RewardError as error:
            assert error.code == "not_found"
        else:
            raise AssertionError("Standalone catalog exposed a dashboard reward")

        await act(stranger, "submit", "forbidden", profile_id=alex, item_id=chore_id, occurrence=0)
        await act(kiosk, "submit", profile_id=alex, item_id=chore_id, occurrence=0)
        records = rewards["dashboard_pet_care"]
        first_id = f"{chore_id}:0"
        assert records[first_id]["status"] == "pending"
        assert first_id == records[first_id]["completion_id"]
        assert records[first_id]["profile_id"] == alex
        assert api._dashboard_state(kiosk, rewards)["pet_care"][cat][0]["status"] == "pending"
        assert not api._dashboard_state(stranger, rewards)["pet_care"]
        await act(kiosk, "submit", "chore_changed", profile_id=sam, item_id=chore_id, occurrence=0)
        await act(kiosk, "approve_chores", "forbidden", occurrences=[first_occurrence])
        await act(admin, "approve_chores", occurrences=[first_occurrence, first_occurrence])
        await act(admin, "approve_chores", occurrences=[first_occurrence])
        assert reward_engine.get_balance(rewards, alex) == 95
        assert len(records) == 1 and records[first_id]["status"] == "approved"
        await act(admin, "reopen", item_id=chore_id, occurrence=0)
        await act(kiosk, "submit", "chore_changed", profile_id=alex, item_id=chore_id, occurrence=0)
        await act(kiosk, "submit", profile_id=sam, item_id=chore_id, occurrence=1)
        await act(admin, "approve_chores", occurrences=[first_occurrence])
        assert reward_engine.get_balance(rewards, sam) == 0
        second_occurrence = {"item_id": chore_id, "occurrence": 1}
        await act(kiosk, "return_chore", "forbidden", **second_occurrence)
        await act(admin, "return_chore", **second_occurrence)
        await act(kiosk, "submit", "chore_changed", profile_id=sam, **second_occurrence)
        assert rewards["dashboard_chores"][chore_id]["history"][-1]["status"] == "declined"
        assert records[f"{chore_id}:1"]["status"] == "declined"
        assert records[f"{chore_id}:1"]["profile_id"] == sam
        assert records[first_id]["status"] == "approved"
        await act(admin, "save_profile", name="Morgan", role="parent", avatar="dad", color="#9acdf5", enabled=True)
        adult = next(reversed(rewards["dashboard_profiles"]))
        manual_id = "manual_" + "a" * 32
        care = dict(pet_id=dog, profile_id=adult, item_id=manual_id, care_type="walking", at="2025-01-01T06:15:00-06:00")
        await act(kiosk, "save_pet_care", "forbidden", **care)
        await act(admin, "save_pet_care", "invalid_activity", **(care | {"at": "2025-01-01T06:15:00"}))
        await act(admin, "save_pet_care", **care)
        assert records[manual_id]["at"] == "2025-01-01T12:15:00+00:00"
        assert reward_engine.get_balance(rewards, adult) == 0
        await act(admin, "correct_pet_care", **(care | {"care_type": "grooming"}))
        await act(admin, "save_pet_care", **care)
        assert records[manual_id]["care_type"] == "grooming"
        await act(admin, "void_pet_care", item_id=manual_id, pet_id=dog)
        assert records[manual_id]["status"] == "voided"
        assert len(records) == 3
        assert not stored["balances"] and not stored["ledger"] and not stored["catalog"]

        await act(admin, "pause_requests", profile_id=alex, until=4102444800)
        saves_before_pause = saved.await_count
        await act(kiosk, "request", "requests_paused", profile_id=alex, item_id=item["id"])
        assert not events and saved.await_count == saves_before_pause
        await act(admin, "pause_requests", profile_id=alex, until=None)
        await act(kiosk, "request", profile_id=alex, item_id=item["id"])
        assert len(events) == 1
        assert reward_engine.available_balance(rewards, alex) == 35
        request, = rewards["requests"]
        await act(kiosk, "review_reward", "forbidden", item_id=request["id"], decision="approve")
        await act(admin, "save_reward", item_id=item["id"], title="New price", coins=90)
        await act(admin, "retire_reward", item_id=item["id"])
        await act(admin, "review_reward", item_id=request["id"], decision="approve")
        await act(admin, "review_reward", "invalid_request", item_id=request["id"], decision="approve")
        assert reward_engine.get_balance(rewards, alex) == 35
        await act(admin, "review_reward", item_id=request["id"], decision="fulfill")
        assert request["status"] == "fulfilled"
        assert not api._dashboard_state(stranger, rewards)["profiles"]
        assert len(api._dashboard_state(kiosk, rewards)["profiles"]) == 4
        assert rewards["dashboard_chores"][chore_id]["history"][0]["profile_id"] == alex

        await act(admin, "save_profile", profile_id=cat, **(pet | {"name": "Clover", "species": "cat", "enabled": False}))
        reloaded = await store.async_load_rewards(SimpleNamespace(async_load=AsyncMock(
            return_value=json.loads(json.dumps(stored)),
        )))
        tasks = reloaded["dashboard_tasks"]
        assert tasks["dashboard_chores"][chore_id]["subject_profile_id"] == cat
        assert tasks["dashboard_profiles"][cat]["species"] == "cat"
        assert tasks["dashboard_pet_care"][first_id]["status"] == "approved"
        assert cat not in api._dashboard_state(kiosk, tasks)["pet_care"]
        assert cat in api._dashboard_state(admin, tasks)["pet_care"]
        assert not api._dashboard_can_select(kiosk, tasks, cat)
        assert saved.await_count > 0


if __name__ == "__main__":
    asyncio.run(check_dashboard_tasks())
    print("Family Tasks authorization, chore history, reservations and reward review passed.")
