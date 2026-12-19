"""Run with Home Assistant installed: python -m tests.check_dashboard_chore_claims."""
import asyncio
import json
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

from homeassistant.util import dt as dt_util

from custom_components.family_hub import chores_websocket_api as api, store
from tests.check_dashboard_tasks import Connection


def utc(value):
    return datetime.fromisoformat(value + "+00:00")


async def check_claims():
    stored = store.default_rewards()
    rewards = stored["dashboard_tasks"]
    rewards["dashboard_profiles"] = {
        pid: {"name": name, "role": role, "enabled": True, "avatar": avatar, "color": "#123456", "ha_user_id": pid}
        for pid, name, role, avatar in (
            ("kendall", "Kendall", "child", "girl"), ("kamryn", "Kamryn", "child", "girl"),
            ("outsider", "Una", "child", "girl"), ("pet", "Scout", "pet", "dog"),
        )
    }
    parent = Connection("parent", admin=True)
    kendall, kamryn, outsider = [Connection(pid) for pid in ("kendall", "kamryn", "outsider")]
    entry = {"rewards": stored}
    target = "notify.mobile_app_parent"
    config = SimpleNamespace(options={api.CONF_CHORE_NOTIFY: [target, target]})
    push = AsyncMock()
    hass = SimpleNamespace(config_entries=SimpleNamespace(async_entries=lambda _: [config]),
                           services=SimpleNamespace(has_service=lambda *args: True, async_call=push))
    clock = utc("2026-03-07T12:00:00")
    request_number = 0

    async def act(connection, op, error=None, **data):
        connection.error = None
        await api.ws_dashboard_tasks_act.__wrapped__(hass, connection, {"id": 1, "op": op, "data": data})
        assert connection.error == error, (op, connection.error, error)
        return connection.result

    def state(connection=parent):
        return api._dashboard_state(connection, entry["rewards"]["dashboard_tasks"])

    def card(chore, connection=parent):
        return next(row for row in state(connection)["chores"] if row["id"] == chore)

    async def create(mode, recurrence, **options):
        await act(parent, "save_chore", title="Laundry", coins=4, expectation="Fold it",
                  icon="mdi:washing-machine", claim_mode=mode, recurrence=recurrence,
                  assigned_profiles=["kendall", "kamryn"], **options)
        return state()["chores"][-1]["id"]

    def request_id():
        nonlocal request_number
        request_number += 1
        return f"{request_number:032x}"

    async def submit(chore, connection, error=None, **overrides):
        data = dict(item_id=chore, profile_id=connection.user.id, occurrence=card(chore)["occurrence"],
                    request_id=request_id()) | overrides
        await act(connection, "submit", error, **data)
        return next((row["id"] for row in card(chore)["claims"] if row["profile_id"] == connection.user.id), None)

    def availability(chore, connection):
        return card(chore, connection)["availability"][connection.user.id]

    def balance(pid):
        return entry["rewards"]["dashboard_tasks"]["balances"].get(pid, 0)

    async def review(ids, decision="approve", client=parent, error=None, **values):
        await act(client, "review_claims", error, claim_ids=ids, decision=decision, **values)

    async def save(*_):
        await asyncio.sleep(0)

    with (patch.object(api, "_entry_data_or_error", return_value=entry),
          patch.object(api, "_save_rewards", new=save),
          patch.object(dt_util, "utcnow", side_effect=lambda: clock),
          patch.object(dt_util, "DEFAULT_TIME_ZONE", ZoneInfo("America/Chicago"))):
        individual = await create("individual", "daily")
        assert all(row["id"] != individual for row in state(outsider)["chores"])
        await submit(individual, outsider, "chore_changed")
        key = request_id()
        first = await submit(individual, kendall, request_id=key)
        await submit(individual, kendall, request_id=key)
        push.assert_awaited_once()
        assert push.await_args.args[:2] == ("notify", "mobile_app_parent")
        assert "Approvals" in push.await_args.args[2]["message"]
        push.side_effect = RuntimeError("private details")
        await submit(individual, kendall, "chore_changed")
        assert availability(individual, kamryn)["status"] == "available"
        await review([first], client=kendall, error="forbidden")
        await review([first])
        assert balance("kendall") == 4 and availability(individual, kamryn)["status"] == "available"
        second = await submit(individual, kamryn)
        push.side_effect = None
        assert push.await_count == 2
        await asyncio.gather(review([second]), review([second], client=Connection("other-parent", admin=True)))
        assert balance("kamryn") == 4
        assert availability(individual, kendall) == {"status": "approved", "next_at": "2026-03-08T00:00:00-06:00"}
        await act(parent, "save_chore", item_id=individual, title="Laundry", coins=6, expectation="", icon="mdi:washing-machine")
        await review([first], "reverse")
        await review([first], "reverse")
        reversal = rewards["ledger"][-1]
        original = next(tx for tx in rewards["ledger"] if tx["id"] == reversal["reverses"])
        assert reversal["delta"] == -4 and original["claim_id"] == first and balance("kendall") == 0

        repeatable = await create("repeatable", "immediate", subject_profile_id="pet", care_type="feeding")
        repeat_key = request_id()
        first = await submit(repeatable, kendall, request_id=repeat_key)
        second = await submit(repeatable, kamryn)
        assert availability(repeatable, kendall)["status"] == availability(repeatable, kamryn)["status"] == "pending"
        await review([first])
        assert availability(repeatable, kendall)["status"] == "available"
        await submit(repeatable, kendall, request_id=repeat_key)
        assert availability(repeatable, kendall)["status"] == "available"
        await review([second], "reject", reason="Please finish folding")
        assert availability(repeatable, kamryn)["status"] == "available"
        assert card(repeatable, kamryn)["claims"][0]["rejection_reason"] == "Please finish folding"
        third = await submit(repeatable, kendall)
        assert len({first, second, third}) == 3
        await review([third, third])
        assert {key: row["status"] for key, row in rewards["dashboard_pet_care"].items()} == {
            first: "approved", second: "declined", third: "approved",
        }
        assert rewards["dashboard_pet_care"][third]["completion_id"] == third
        assert rewards["dashboard_pet_care"][third]["profile_id"] == "kendall"
        await review([third], "reverse")
        assert rewards["dashboard_pet_care"][third]["status"] == "voided"
        award = dict(item_id=repeatable, occurrence=card(repeatable)["occurrence"], request_id=request_id(),
                     profile_ids=["kendall", "kamryn"])
        await act(kamryn, "manual_award", "forbidden", **award)
        pre_award = [balance(pid) for pid in award["profile_ids"]]
        await act(parent, "manual_award", **(award | {"profile_ids": ["kendall", "outsider"]}), error="chore_changed")
        assert [balance(pid) for pid in award["profile_ids"]] == pre_award
        await act(parent, "manual_award", **award)
        await act(parent, "manual_award", **award)
        assert [balance(pid) for pid in award["profile_ids"]] == [value + 4 for value in pre_award]

        shared = await create("shared", "weekly")
        pending = await submit(shared, kendall)
        await submit(shared, kamryn, "chore_changed")
        clock = utc("2026-03-08T06:00:00")  # Sunday midnight CST.
        assert availability(individual, kamryn)["status"] == "available"
        next_daily = await submit(individual, kamryn)
        await review([next_daily])
        assert availability(individual, kamryn)["next_at"] == "2026-03-09T00:00:00-05:00"
        assert availability(shared, kamryn)["status"] == "household_pending"

        clock = utc("2026-03-09T05:00:00")  # Monday midnight CDT.
        assert availability(shared, kamryn)["status"] == "available"
        assert availability(shared, kendall)["status"] == "pending"
        await submit(shared, kendall, "chore_changed")
        current = await submit(shared, kamryn)
        entry["rewards"] = await store.async_load_rewards(SimpleNamespace(async_load=AsyncMock(
            return_value=json.loads(json.dumps(entry["rewards"])),
        )))
        assert availability(shared, kendall)["status"] == "pending"
        await review([pending])
        assert availability(shared, kamryn)["status"] == "pending"
        await review([current])
        assert availability(shared, kendall)["status"] == "household_done"
        assert availability(shared, kendall)["next_at"] == "2026-03-16T00:00:00-05:00"

        auto = await create("shared", "weekdays", weekdays=[0, 3], requires_approval=False)
        before = balance("kendall")
        await submit(auto, kendall)
        assert balance("kendall") == before + 4
        assert availability(auto, kamryn) == {"status": "household_done", "next_at": "2026-03-12T00:00:00-05:00"}
        clock = utc("2026-03-12T05:00:00")
        assert availability(auto, kamryn)["status"] == "available"
        custom = await create("individual", "interval", interval_days=3)
        auto_claim = await submit(custom, kendall)
        await review([auto_claim])
        assert availability(custom, kendall)["next_at"] == "2026-03-15T00:00:00-05:00"
        clock = utc("2026-03-15T05:00:00")
        assert availability(custom, kendall)["status"] == "available"


        manual = [await create("individual", "manual") for _ in range(3)]
        for cid in manual:
            await review([await submit(cid, kendall)])
        await submit(manual[-1], kamryn)
        batch = [{"item_id": cid, "occurrence": card(cid)["occurrence"]} for cid in manual]
        coins = balance("kendall")
        history = [card(cid)["claims"] for cid in manual]
        await act(kendall, "reopen_all", "forbidden", occurrences=batch[:2])
        await act(parent, "reopen_all", "chore_changed", occurrences=batch)
        assert all(card(cid)["can_reset"] for cid in manual)
        with patch.object(api, "_save_rewards", AsyncMock(side_effect=OSError())):
            await act(parent, "reopen_all", "save_failed", occurrences=batch[:2])
        await act(parent, "reopen_all", occurrences=batch[:2])
        await act(parent, "reopen_all", "chore_changed", occurrences=batch[:2])
        assert [card(cid)["can_reset"] for cid in manual] == [False, False, True]
        assert balance("kendall") == coins and history == [card(cid)["claims"] for cid in manual]


async def check_migration():
    old = store.default_rewards()
    rewards = old["dashboard_tasks"]
    rewards["balances"]["alex"] = 19
    rewards["ledger"].append({"id": "original_transaction", "delta": 4, "user_id": "alex"})
    rewards["dashboard_chores"]["wash"] = {
        "title": "Wash", "coins": 4, "open": False, "occurrence": 8, "subject_profile_id": "pet",
        "care_type": "feeding", "history": [
            {"profile_id": "alex", "status": "approved", "at": "2026-03-06T10:00:00Z", "title": "Wash", "coins": 4},
            {"profile_id": "alex", "status": "pending", "at": "2026-03-07T10:00:00Z", "title": "Wash", "coins": 4},
        ],
    }
    rewards["dashboard_pet_care"] = {"wash:8": {"status": "pending", "completion_id": "wash:8"}}

    async def load(data):
        return await store.async_load_rewards(SimpleNamespace(async_load=AsyncMock(
            return_value=json.loads(json.dumps(data)),
        )))

    migrated = await load(old)
    result = migrated["dashboard_tasks"]
    assert await load(migrated) == migrated
    assert result["balances"] == rewards["balances"] and result["ledger"] == rewards["ledger"]
    assert result["dashboard_pet_care"] == rewards["dashboard_pet_care"]
    chore = result["dashboard_chores"]["wash"]
    assert chore["claim_mode"] == "shared" and chore["recurrence"] == "manual"
    assert chore["subject_profile_id"] == "pet" and chore["requires_approval"]
    approved, pending = chore["history"]
    assert approved["id"] == "wash:7" and approved["awarded_coins"] == 4
    assert pending["id"] == "wash:8" and pending["status"] == "pending"


if __name__ == "__main__":
    asyncio.run(check_claims())
    asyncio.run(check_migration())
    print("Claim modes, schedules, restart, transactions, authorization, pet care and migration passed.")
