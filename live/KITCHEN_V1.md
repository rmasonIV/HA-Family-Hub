# Kitchen V1

Kitchen is a read-only Family Hub Live view for a wall tablet or phone. See the [setup guide](README.md#kitchen-view) and open the [interactive preview](../preview/live.html?kitchen) from a checkout.

## Prior work

[PR #9](https://github.com/rmasonIV/HA-Family-Hub/pull/9) introduced a fictional-data Kitchen dialog. [PR #11](https://github.com/rmasonIV/HA-Family-Hub/pull/11) recorded the original proposal. [PR #18](https://github.com/rmasonIV/HA-Family-Hub/pull/18) added the Mealie preview, and [PR #29](https://github.com/rmasonIV/HA-Family-Hub/pull/29) centralized Mealie configuration and introduced the shared recipe dialog. The previous Kitchen button was inserted by the preview harness. V1 replaces that preview-only dialog with the actual card view. Shopping, editing, pantry and AI planning are outside this release.

## Data and security review

- Kitchen uses the existing Home Assistant calendar API with the dashboard user’s session. It extends the configured Dinner calendar’s date range only when needed and merges overlapping ranges. Existing calendar filters affect Week and Month, while Kitchen reads the configured Dinner calendar independently.
- Tonight’s recipe metadata and details use the existing shared caches and authenticated Mealie read paths. The centralized backend checks the dashboard user’s Dinner calendar read permission and resolves the configured native Mealie connection. No API token enters card settings, a browser URL, or a preview fixture.
- The shortcut and image are direct browser requests to the administratively configured Mealie origin. Images use the existing validated recipe IDs, fixed media paths, and no-referrer policy. There is no new proxy or public media endpoint. With a LAN-only Mealie origin, a remote browser must have its own network route to reach that origin.
- Calendar and recipe strings render as text. The existing school lunch subscription supplies the optional lunch summary. Kitchen adds no refresh interval and makes no write calls.

The preview uses simulated Home Assistant data. Verify the configured LAN origin and calendar permissions with the actual kiosk account before rollout.

## Live verification

On a test Home Assistant instance, keep a copy of the original card YAML and
existing AI calendar selections. Under Family Hub Light → Configure, select the
native Mealie Dinner calendar and add writable Google Calendar and read-only
Remote Calendar and sports ICS entities. Enable the shared list and compare a
card that inherits it with a card that keeps an explicit calendars list.
Confirm the kiosk can read permitted events and open Kitchen recipes and images
over its LAN connection. Confirm Event Assistant offers the writable entity
only to a user with control permission. Restart Home Assistant and check that
the options persist. Disable shared calendar management and restore the saved
card configuration to confirm rollback.
