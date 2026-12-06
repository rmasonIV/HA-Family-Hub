#!/usr/bin/env python3
"""Check Family Hub's manifest and optionally validate a proposed release tag."""

import argparse
import json
from pathlib import Path
import re

MANIFEST = Path(__file__).resolve().parents[1] / "custom_components/family_hub/manifest.json"
VERSION = re.compile(r"20[0-9]{2}\.(?:[1-9]|1[0-2])\.[1-6](?:\.(?:0|[1-9][0-9]*))?")


def validate_version(manifest: Path, tag: str | None = None) -> str:
    """Return the valid manifest version, or explain why it cannot be released."""
    try:
        record = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        raise ValueError(f"Cannot read {manifest}: {err}") from err
    version = record.get("version") if isinstance(record, dict) else None
    if not isinstance(version, str) or VERSION.fullmatch(version) is None:
        raise ValueError(
            f"Invalid manifest version {version!r}; expected YYYY.M.W or YYYY.M.W.P."
        )
    if tag is not None and tag != version:
        raise ValueError(f"Release tag {tag!r} does not match manifest version {version!r}.")
    return version


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", help="Expected tag (exactly as it will appear on GitHub)")
    args = parser.parse_args()
    try:
        version = validate_version(MANIFEST, args.tag)
    except ValueError as err:
        parser.exit(1, f"{err}\n")
    suffix = " matches the release tag" if args.tag is not None else " is valid"
    print(f"Family Hub manifest version {version}{suffix}.")


if __name__ == "__main__":
    main()
