# Release version checklist

The GitHub tag and the integration's `version` in
[`manifest.json`](custom_components/family_hub/manifest.json) must match exactly
on the commit being released. Use unprefixed `YYYY.M.W` or `YYYY.M.W.P` tags
(year, month, week, and optional patch).

1. Commit the intended version and release notes before creating the tag.
2. From the proposed release commit, run
   `python3 scripts/check_release_version.py --tag <proposed-tag>`, or run the
   **Family Hub release version** workflow manually on that ref and enter the
   proposed tag. Wait for the check to pass before publishing.
3. Create the tag on that checked commit and wait for its version check before
   publishing the GitHub release. A published-release check also reports
   mismatches if the preflight was skipped. These checks never create tags or
   publish releases.

The existing GitHub release tag `2026.11.5.2` contains a manifest reporting
`2026.11.4.3`. The source manifest was aligned in a later change. The published
tag and its downloads were not rewritten, so an installation of that exact
artifact may still display `2026.11.4.3` in the integration.

## Frontend asset updates

Home Assistant registers Family Hub Live as
`/family_hub/family-hub-live.js?v=<content-hash>`. The hash comes from the
JavaScript bytes, not the manifest or tag. No manual frontend version bump is
needed when card code changes, and a manifest-only edit doesn't invalidate
unchanged JavaScript. After updating, restart Home Assistant and reload the
dashboard on each device. For a saved-resource dashboard, verify that the
resource's `v` value changed when the card bytes changed. YAML-managed
resources cannot be rewritten by the integration; if you manually declared
the script, update its URL to the new hash or use the integration's frontend
fallback instead of keeping duplicate entries. If only the Companion app
shows the old layout, reset its frontend cache and reopen the dashboard.
