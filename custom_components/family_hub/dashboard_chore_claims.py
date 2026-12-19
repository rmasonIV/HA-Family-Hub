"""Occurrence and claim lifecycle for Family Hub Live's Family Tasks."""
from datetime import datetime, time, timedelta
from uuid import uuid4

from homeassistant.util import dt as dt_util

from . import reward_engine

MODES = ("shared", "individual", "repeatable")
RECURRENCES = ("manual", "daily", "weekly", "weekdays", "interval", "immediate")


def migrate(chores):
    """Keep the former shared/manual semantics and link existing pet activities."""
    for chore_id, chore in chores.items():
        if "claim_mode" in chore:
            continue
        revision = chore.get("occurrence", 0)
        history = chore.setdefault("history", [])
        last_revision = revision - int(chore.get("open", True))
        for offset, claim in enumerate(reversed(history)):
            occurrence = last_revision - offset
            claim.update(id=f"{chore_id}:{occurrence}", chore_id=chore_id, occurrence=occurrence)
            if claim["status"] == "approved":
                claim["awarded_coins"] = claim["coins"]
        chore.update(claim_mode="shared", recurrence="manual", requires_approval=True,
                     revision=revision, assigned_profiles=None)
        chore.pop("open", None)
        chore.pop("occurrence", None)


def occurrence(chore, now):
    """Return the current occurrence token and the next local reset."""
    revision = chore["revision"]
    recurrence = chore["recurrence"]
    if recurrence in ("manual", "immediate"):
        return revision, None
    local = dt_util.as_local(now)
    today = local.date()
    if recurrence == "weekly":
        start = today - timedelta(days=today.weekday())
        end = start + timedelta(weeks=1)
    elif recurrence == "weekdays":
        weekdays = chore["weekdays"]
        start = next(today - timedelta(days=n) for n in range(7) if (today.weekday() - n) % 7 in weekdays)
        end = next(today + timedelta(days=n) for n in range(1, 8) if (today.weekday() + n) % 7 in weekdays)
    elif recurrence == "interval":
        anchor = datetime.fromisoformat(chore["interval_anchor"]).date()
        interval = chore["interval_days"]
        start = today - timedelta(days=(today - anchor).days % interval)
        end = start + timedelta(days=interval)
    else:
        start, end = today, today + timedelta(days=1)
    return f"{revision}/{start.isoformat()}", datetime.combine(end, time.min, local.tzinfo).isoformat()


def eligible(chore, profiles, profile_id):
    profile = profiles.get(profile_id, {})
    assigned = chore["assigned_profiles"]
    return (profile.get("role") == "child" and profile.get("enabled", True)
            and (assigned is None or profile_id in assigned))


def availability(chore, profile_id, current, next_at):
    own = None
    household = None
    for row in reversed(chore["history"]):
        status = row["status"]
        same_profile = row["profile_id"] == profile_id
        if same_profile and status == "pending":
            return {"status": "pending", "next_at": None}
        if row["occurrence"] != current or status not in ("pending", "approved"):
            continue
        if same_profile:
            own = status
        elif household is None:
            household = status
    mode = chore["claim_mode"]
    if mode != "repeatable" and own:
        return {"status": own, "next_at": next_at}
    if mode == "shared" and household:
        return {"status": "household_pending" if household == "pending" else "household_done", "next_at": next_at}
    return {"status": "available", "next_at": None}


def configure(chore, data, profiles, now):
    mode = data.get("claim_mode", chore.get("claim_mode", "shared"))
    recurrence = data.get("recurrence", chore.get("recurrence", "manual"))
    weekdays = sorted(set(data.get("weekdays", chore.get("weekdays", []))))
    interval = data.get("interval_days", chore.get("interval_days", 1))
    if recurrence != "weekdays":
        weekdays = []
    if recurrence != "interval":
        interval = 1
    assigned = data.get("assigned_profiles", chore.get("assigned_profiles"))
    if ((mode == "repeatable") != (recurrence == "immediate")
            or (recurrence == "weekdays" and not weekdays)):
        raise reward_engine.RewardError("invalid_recurrence", "Choose a reset schedule appropriate for this claim mode.")
    if assigned is not None and any(profiles.get(pid, {}).get("role") != "child" for pid in assigned):
        raise reward_engine.RewardError("invalid_profile", "Assign chores to child profiles.")
    if (chore.get("recurrence"), chore.get("weekdays", []), chore.get("interval_days", 1)) != (recurrence, weekdays, interval):
        chore["revision"] = chore.get("revision", 0) + int("recurrence" in chore)
        chore["interval_anchor"] = dt_util.as_local(now).date().isoformat()
    chore.update(claim_mode=mode, recurrence=recurrence, weekdays=weekdays, interval_days=interval,
                 revision=chore.get("revision", 0), assigned_profiles=assigned,
                 requires_approval=data.get("requires_approval", chore.get("requires_approval", True)))


def find_claim(chores, claim_id):
    # All claim IDs carry the owning chore ID as a prefix.
    chore = chores.get(claim_id.partition(":")[0], {})
    return next((row for row in reversed(chore.get("history", [])) if row["id"] == claim_id), None)


def review(rewards, claim, decision, actor, at, reason=""):
    expected = "approved" if decision == "reverse" else "pending"
    if claim["status"] != expected:
        return
    if decision == "reverse" and "transaction_id" not in claim:
        raise reward_engine.RewardError("legacy_award", "This older approval has no linked coin transaction.")
    profiles = rewards["dashboard_profiles"]
    parents = [pid for pid, profile in profiles.items()
               if actor and profile.get("ha_user_id") == actor and profile["role"] == "parent"]
    actor_profile = parents[0] if len(parents) == 1 else None
    activity = rewards.get("dashboard_pet_care", {}).get(claim["id"])
    if decision == "approve":
        reward_engine.add_stars(rewards, claim["profile_id"], claim["coins"], reason=claim["title"],
                                source=reward_engine.LEDGER_SOURCE_CHORE_APPROVED)
        transaction = rewards["ledger"][-1]
        transaction.update(claim_id=claim["id"], actor=actor)
        claim.update(status="approved", approved_at=at, approved_by=actor, approved_by_profile_id=actor_profile,
                     awarded_coins=claim["coins"], transaction_id=transaction["id"])
        if activity and activity["status"] == "pending":
            activity["status"] = "approved"
    elif decision == "reject":
        claim.update(status="declined", rejected_at=at, rejected_by=actor,
                     rejected_by_profile_id=actor_profile, rejection_reason=reason.strip())
        if activity and activity["status"] == "pending":
            activity["status"] = "declined"
    else:
        reward_engine.add_stars(rewards, claim["profile_id"], -claim["awarded_coins"],
                                reason=f"Approval undone: {claim['title']}", source="chore_approval_reversed")
        transaction = rewards["ledger"][-1]
        transaction.update(claim_id=claim["id"], actor=actor, reverses=claim["transaction_id"])
        claim.update(status="reversed", reversed_at=at, reversed_by=actor,
                     reversed_by_profile_id=actor_profile, reversal_id=transaction["id"])
        if activity:
            activity["status"] = "voided"


def submit(rewards, chore, chore_id, profile_ids, now, current, actor, request_id=None, manual=False):
    profiles = rewards["dashboard_profiles"]
    at = now.isoformat()
    if manual and chore["claim_mode"] == "shared" and len(profile_ids) > 1:
        raise reward_engine.RewardError("invalid_profile", "Shared Household awards credit to one child per occurrence.")
    claim_ids = [
        f"{chore_id}:{request_id}:{pid}" if manual else
        f"{chore_id}:{request_id}" if request_id else
        f"{chore_id}:{current}" if chore["claim_mode"] == "shared" and chore["recurrence"] == "manual" else
        f"{chore_id}:{uuid4().hex}"
        for pid in profile_ids
    ]
    existing = {row["id"]: row for row in chore["history"] if row["id"] in claim_ids}
    if existing and request_id:
        if all(existing.get(cid, {}).get("profile_id") == pid for cid, pid in zip(claim_ids, profile_ids)):
            return
        raise reward_engine.RewardError("chore_changed", "This chore request has already changed.")
    if existing or any(not eligible(chore, profiles, pid) or
                       availability(chore, pid, current, None)["status"] != "available" for pid in profile_ids):
        raise reward_engine.RewardError("chore_changed", "This chore is no longer available for the selected profile.")
    for claim_id, profile_id in zip(claim_ids, profile_ids):
        claim = {"id": claim_id, "chore_id": chore_id, "profile_id": profile_id, "occurrence": current,
                 "at": at, "status": "pending", "title": chore["title"], "coins": chore["coins"]}
        if chore["claim_mode"] == "repeatable":
            claim["occurrence"] = None
        if manual:
            claim["manual"] = True
            claim["submitted_by"] = actor
        chore["history"].append(claim)
        pet_id = chore.get("subject_profile_id")
        if pet_id and chore.get("care_type") and profiles.get(pet_id, {}).get("enabled", False):
            rewards.setdefault("dashboard_pet_care", {}).setdefault(claim_id, {
                "pet_id": pet_id, "chore_id": chore_id, "completion_id": claim_id,
                "care_type": chore["care_type"], "at": at, "profile_id": profile_id,
                "name": profiles[profile_id]["name"], "status": "pending",
            })
        if manual or not chore["requires_approval"]:
            review(rewards, claim, "approve", actor if manual else None, at)
    # A child submission creates exactly one claim. Replays return early above.
    if not manual and chore["requires_approval"]:
        return claim
