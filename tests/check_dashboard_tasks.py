"""Run from the repository root with Home Assistant installed."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from custom_components.family_hub import chores_websocket_api as api, reward_engine, store


class Connection:
    def __init__(self, user_id, *, admin=False):
        self.user = SimpleNamespace(id=user_id, is_admin=admin)
        self.error = None

    def send_result(self, _message_id, _result):
        pass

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

    with patch.object(api, "_entry_data_or_error", return_value={"rewards": stored}), patch.object(api, "_save_rewards", saved):
        for name, color in [("Alex", "#9acdf5"), ("Sam", "#efadd0")]:
            await act(admin, "save_profile", name=name, role="child", avatar="girl", color=color, enabled=True,
                      ha_user_id=name.lower())
        alex, sam = rewards["dashboard_profiles"]
        await act(admin, "set_kiosk", user_id="kiosk")
        await act(admin, "save_chore", title="Dishes", coins=15, expectation="Empty rack", icon="mdi:dishwasher")
        chore_id, = rewards["dashboard_chores"]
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
        await act(kiosk, "submit", "chore_changed", profile_id=sam, item_id=chore_id, occurrence=0)
        await act(kiosk, "approve_chores", "forbidden", occurrences=[first_occurrence])
        await act(admin, "approve_chores", occurrences=[first_occurrence, first_occurrence])
        await act(admin, "approve_chores", occurrences=[first_occurrence])
        assert reward_engine.get_balance(rewards, alex) == 95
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
        assert len(api._dashboard_state(kiosk, rewards)["profiles"]) == 2
        assert rewards["dashboard_chores"][chore_id]["history"][0]["profile_id"] == alex


if __name__ == "__main__":
    asyncio.run(check_dashboard_tasks())
    print("Family Tasks authorization, chore history, reservations and reward review passed.")
