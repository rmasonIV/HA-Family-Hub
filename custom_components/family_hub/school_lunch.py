"""Validate school lunch sources and filter menus by their supplied civil dates."""

from collections.abc import Mapping
from datetime import date, timedelta
import re

OPTION = "school_lunch"
BRIEFING_SCOPES = ("today", "next", "week")
SOURCE_TYPES = ("structured", "individual")
DEFAULT_FIELDS = {"menu_field": "menu", "date_field": "date", "items_field": "entrees"}
MAX_ENTITIES = 14
LOOKAHEAD = 7


def source_options(source):
    """Return a validated source. Each source represents one school's menu."""
    if not isinstance(source, Mapping):
        return None
    kind = source.get("type")
    entities = source.get("entities")
    if kind not in SOURCE_TYPES or not isinstance(entities, list):
        return None
    if not 1 <= len(entities) <= (1 if kind == "structured" else MAX_ENTITIES):
        return None
    if not all(isinstance(entity, str) and re.fullmatch(r"sensor\.[a-z0-9_]+", entity) for entity in entities):
        return None
    fields = {key: source.get(key, default) for key, default in DEFAULT_FIELDS.items()}
    if not all(isinstance(field, str) and 0 < len(field) <= 80 and field == field.strip() for field in fields.values()):
        return None
    return {"type": kind, "entities": list(dict.fromkeys(entities)), **fields}


def menu_date(value):
    """Accept only real calendar dates spelled YYYY-MM-DD."""
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def read_menu(source, get_state):
    """Normalize a single school's menu from HA state attributes."""
    if not source:
        return {}
    menu = {}
    for entity in source["entities"]:
        state = get_state(entity)
        if state is None or state.state in ("unavailable", "unknown"):
            continue
        if source["type"] == "structured":
            rows = state.attributes.get(source["menu_field"])
            if isinstance(rows, Mapping):
                rows = rows.values()
            elif not isinstance(rows, (list, tuple)):
                continue
        else:
            rows = (state.attributes,)
        for index, row in enumerate(rows):
            if index == 62:
                break
            if not isinstance(row, Mapping) or (day := menu_date(row.get(source["date_field"]))) is None:
                continue
            items = row.get(source["items_field"])
            if not isinstance(items, (list, tuple)):
                continue
            cleaned = [
                " ".join(item[:640].split())[:160].strip()
                for item in items[:48] if isinstance(item, str)
            ]
            previous = menu.get(day, [])
            combined = list(dict.fromkeys([*previous, *(item for item in cleaned if item)]))[:24]
            if combined:
                menu[day] = combined
    return dict(sorted(menu.items()))


def briefing_menu(menu, day, scope):
    """Return only the dated facts within the requested briefing scope."""
    if scope == "today":
        days = [day] if day in menu else []
    elif scope in ("next", "week"):
        upcoming = [
            candidate for candidate in sorted(menu)
            if 0 <= (candidate - day).days <= LOOKAHEAD
        ]
        if scope == "next":
            days = [candidate for candidate in upcoming if candidate > day][:1]
        elif upcoming:
            monday = upcoming[0] - timedelta(days=upcoming[0].weekday())
            days = [candidate for candidate in upcoming if 0 <= (candidate - monday).days < 7]
        else:
            days = []
    else:
        days = []
    return [{"date": candidate.isoformat(), "items": menu[candidate][:8]} for candidate in days]
