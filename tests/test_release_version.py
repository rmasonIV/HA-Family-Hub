"""Regression coverage for Family Hub's release version preflight."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from scripts.check_release_version import validate_version


class ReleaseVersionTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.manifest = Path(temp.name) / "manifest.json"

    def set_version(self, version):
        self.manifest.write_text(json.dumps({"version": version}), encoding="utf-8")

    def test_manifest_only_accepts_a_base_version_or_patch(self):
        for version in ("2026.11.5", "2026.11.5.2"):
            with self.subTest(version=version):
                self.set_version(version)
                self.assertEqual(validate_version(self.manifest), version)

    def test_release_requires_exact_version(self):
        self.set_version("2026.11.5.2")
        self.assertEqual(validate_version(self.manifest, "2026.11.5.2"), "2026.11.5.2")
        for tag in ("2026.11.4.3", "v2026.11.5.2", ""):
            with self.subTest(tag=tag), self.assertRaisesRegex(ValueError, "does not match"):
                validate_version(self.manifest, tag)

    def test_invalid_and_missing_versions_fail(self):
        for version in (None, 2026, "latest", "2026.13.5.2", "2026.11.0.2"):
            self.set_version(version)
            with self.subTest(version=version), self.assertRaisesRegex(ValueError, "Invalid manifest"):
                validate_version(self.manifest)

    def test_invalid_json_fails(self):
        self.manifest.write_text("{", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Cannot read"):
            validate_version(self.manifest)
