# Family Hub Live

Family Hub Live combines a Week or Month calendar, Quick Actions, and built-in Home Assistant widgets. It follows the active Home Assistant theme.

## Add it to your dashboard

1. Install or update the `rmasonIV/HA-Family-Hub` integration through HACS, then restart Home Assistant.
2. Open the dashboard in edit mode and add **Family Hub Live**. Choose a **Panel** view if this card should fill a dedicated wall display.
3. Set up the calendar list under **Settings → Devices & services → Family Hub Light → Configure → Calendars**. Use the visual card editor for Quick Actions, widgets, weather and legend pins. For full widget card options, switch to **Show code editor** and edit `widgets` as YAML.

The integration registers the resource automatically for UI-managed dashboards. For YAML-managed resources, load `/family_hub/family-hub-live.js` as a JavaScript module. Remove any older manual resource for the same card before loading the integration-managed copy.

To test a development checkout on a Home Assistant installation that already has Family Hub Live, copy the branch's `custom_components/family_hub/card/family-hub-live.js` to the Home Assistant `www` directory under a distinct filename. Temporarily replace the existing Family Hub Live dashboard resource with that file's `/local/…` URL, configured as a JavaScript module. Keep a copy of the original resource entry and restore it after testing. Reload the frontend after switching resources.

## Configure and migrate calendars

1. Open **Settings → Devices & services → Family Hub Light → Configure → Calendars**. Use **Add a calendar** or **Edit, reorder or remove a calendar**. The **Position** field is one-based and sets shared display order.
2. Set **Display in Family Hub Live**, **Include in AI Briefing context** and **Allow in Event Assistant** independently for each entity. Existing integration AI selections are prefilled in the shared list on first use with **Display** off. Copy your dashboard's display choices and colors from YAML, and turn **Display** on for the calendars you want shown. Calendar entries can serve an AI feature while hidden from the dashboard.
3. Once the shared list is ready, open **Choose calendar source** and turn on **Use the integration calendar list**. Leave the old dashboard YAML in place while checking AI scope and write targets. Then remove the card's `calendars` key to inherit the shared display list. Remove per-calendar YAML name/color overrides only where you want the shared values. Keep presentation settings such as `pinned_calendars`, widgets and layout.
4. For Mealie, use **Configure → Mealie** and select the existing Mealie Dinner entity. Keep its optional browser URL and group slug here, and include Dinner in the display list for the Tonight's Dinner widget and calendar recipe details. Remove the card's legacy `mealie` block after verifying the integration setup. The existing Home Assistant Mealie integration supplies the server-side connection and API token.

| Setting | Precedence |
| --- | --- |
| Dashboard calendar membership and order | Explicit card YAML `calendars` → enabled shared list with **Display** on → empty list |
| Dashboard names and colors | Per-entity YAML overrides → shared values → Home Assistant friendly name and rotating palette |
| AI Briefing and Event Assistant inputs | Enabled shared list, filtered by role → each feature's existing integration settings while shared management is off |
| Mealie recipe connection | Valid legacy card `mealie` block → **Configure → Mealie**, backed by Home Assistant's Mealie integration |

The shared list applies to Family Hub Live, integration-managed AI Briefing, and Event Assistant. Existing reminder settings, the original Family Hub calendar and any standalone YAML briefing package keep their own settings. Switching off **Use the integration calendar list** restores legacy AI selections and keeps your shared list saved. To roll back dashboard inheritance, restore your original `calendars` YAML. Reload the dashboard after changing configuration to see the update immediately.

Google Calendar, Remote Calendar, Mealie Dinner and sports ICS calendars all use the same Home Assistant `calendar.*` selector and read path. Remote or ICS calendars without event creation capability can be displayed and summarized. Event Assistant checks creation support, availability, and the signed-in user's read and control permissions each time it offers or confirms a write. The Mealie browser URL is optional and must contain no credentials. The shared calendar response contains only readable calendar entities and their display settings.

## Settings

| Key | Default | Behavior |
| --- | --- | --- |
| `event_assistant_voice` | `false` | Show optional microphone dictation in the Event Assistant request field. |
| `event_assistant_pipeline` | Preferred HA pipeline | Optional Assist pipeline ID with speech-to-text configured. |
| `calendars` | Shared display list when enabled | Optional ordered list of Home Assistant `calendar.*` IDs for this dashboard. An explicit `[]` shows no calendars. |
| `calendar_names` | Shared names or Home Assistant friendly names | Map calendar IDs to display names for this dashboard. |
| `calendar_colors` | Shared colors or rotating palette | Map calendar IDs to quoted six-digit hex colors. The same color appears in the legend, cells, and event details. |
| `calendar_legend_max` | 4 | Maximum number of primary calendar pills. Use zero to put every calendar in **Other Calendars**. |
| `pinned_calendars` | All calendars eligible for the legend | List of calendar IDs to pin. Use `[]` to put every calendar in **Other Calendars**. |
| `show_legend` | `true` | Show the calendar legend and its overflow control. |
| `remember_calendar_filters` | `false` | Keep hidden calendar selections in this browser across reloads. |
| `calendar_filter_storage_id` | Card position | Optional YAML-only ID to keep the same preferences when moving the card within a view. Use a unique ID per card on the view. |
| `daily_briefing` | Integration setting | Set to `false` to hide AI Briefing on this card. Set to `true` to show status even before setup or to use an existing YAML package. |
| `weather_entity` | Off | A `weather.*` entity supporting daily forecasts. Select **None** or omit the key to turn calendar weather off. |
| `default_view` | `month` | Initial view. Use `week`, `month_details` for Month with today’s details open, or `kitchen` when Kitchen is enabled. |
| `kitchen` | `false` | Show Kitchen beside Week and Month. |
| `kitchen_mealie_link` | `true` | Show links to the Mealie meal planner and recipes in Kitchen when a Mealie URL is configured. |
| `kitchen_school_lunch` | `false` | Show the first available school menu from today through the next six days in Kitchen. |
| `date_format` | `auto` | Use Home Assistant regional preferences or choose `MM/DD/YYYY`, `DD/MM/YYYY` or `YYYY-MM-DD`. |
| `time_format` | `auto` | Use Home Assistant clock preferences or choose `"12"` or `"24"`. Calendar times remain in the Home Assistant time zone. |
| `week_height` | `auto` | Auto grows with content. Choose `compact` (300px), `balanced` (420px) or `spacious` (600px) to cap each Week row. Available viewport height below the card header can lower the cap to 180px. Day minimums (180px, 120px on phones), weather, headings and the **+N more** button take priority. Wrapped rows scroll with the page. Tap the count or day heading for the full schedule. |
| `week_event_time` | `range` | Week bubbles show start and end times, falling back to the start in narrow columns. Choose `start` or `hidden` for a more compact view. All-day events always come first. Open the day for full details. |
| `week_start` | `monday` | First column in both views. Choose `monday` or `sunday`. |
| `actions` | Empty list | Up to four unique supported entity IDs. Actions support lights, switches, input booleans, scripts, buttons, input buttons, covers, and climate entities. Covers only offer opening from the closed state and ask for confirmation. |
| `action_appearance` | Domain icon and theme fill | Map action IDs to an optional `name`, `icon`, `off_color`, and `on_color`. Use `off_color` for actions other than toggles. |
| `ribbon_default` | `expanded` | Starts Quick Actions `expanded` or `collapsed`. The header toggles it for the current visit. When collapsed, the ribbon shows an icon and label for each configured action. Tap any preview to expand the ribbon, then use the expanded control to operate the device. Swipe across the previews if they extend past the card edge. |
| `profiles_ribbon_default` | `expanded` | Starts the enabled Profiles ribbon `expanded` or `collapsed` independently of Quick Actions. Compact profile previews still open their profiles. |
| `widgets` | Empty list | Up to four built-in card configurations, entity IDs, or Family Hub widgets: `upcoming-event`, `countdown`, `tonights-dinner`, `school-lunch`. |
| `school_lunch_mode` | `automatic` | Choose `today`, `next`, or `automatic`. |
| `school_lunch_transition` | `"15:00"` | Automatic mode switches at this Home Assistant local time. Quote YAML values. |
| `school_lunch_day_panel` | `false` | Show School lunch in Week and Month day details. |
| `widget_layout` | `grid` | Responsive side-by-side cards. Use `wide` for a full-width stack at every size. |
| `appearance.frame` | `off` | `retro_tv` surrounds the calendar with a woodgrain TV frame. |
| `appearance.month_view_layout` | `standard` | Week row sizing in Month and Month with details. Choose `standard`, `compact` or `adaptive`. |
| `appearance.seasonal_accent` | `off` | `christmas_retro` adds static holly sprigs to the upper perimeter. |

In the visual editor, open **Calendars** and check **Pin to legend** for your most-used calendars. Use **Legend position** to order the pins independently of the calendar list. **Maximum primary calendars** defaults to four. Existing YAML pin lists are honored in their listed order. The legend keeps one row and places any pins that do not fit alongside unpinned calendars in **Other Calendars**. For example, **Other (8/10)** means eight of the ten calendars in the dialog are currently visible.

Tap a pinned label or use a checkbox in **Other Calendars** to show or hide events immediately. **Show All Calendars** and **Hide All Calendars** apply to every calendar, including the primary pills. **Done** closes it. Filters follow you between Week, Month and day details for the current visit. By default all calendars start visible on reload. Enable **Calendars → Remember calendar visibility** to restore hidden calendars on the same dashboard view, card and browser. Newly added calendars start visible and removed calendars are discarded from the saved filter. Choose **Show All Calendars** in Other Calendars (where available), or clear this site’s browser data, to reset saved visibility. The saved pins control placement; AI Briefing and Event Assistant still use their own calendar configuration.

Cards without `pinned_calendars` keep the existing quick-filter behavior, with overflow when the maximum is reached or the row runs out of space. Tap a label to isolate its calendar and tap it again to restore all calendars. Changing a checkbox or using a bulk action in the dialog switches to individual visibility toggles. Where you have no overflow and no Other Calendars button, you can also disable remembering and reload to reset the filter. Set ribbon startup preferences separately under **Startup defaults**; your open/close actions apply to the current visit.

```yaml
calendars:
  - calendar.family
  - calendar.school
  - calendar.community
pinned_calendars:
  - calendar.family
  - calendar.school
show_legend: true
```

In Week, use **‹** and **›** to move one week at a time. **This week** jumps back to the current week. The date range uses your configured Sunday or Monday start, and the card keeps the week you are browsing through a refresh or view switch. Forecast icons appear on dates with data from your provider. In Month, the current week has a slightly taller minimum row height, using the same configured week start and Home Assistant time zone.

In Month, today's date has its own marker and the selected date has a tinted cell. Forecast icons appear only for dates with data. Week, Month, and the detail pane use bundled static color icons from [Meteocons](https://github.com/basmilius/meteocons). Select a date to see its events and a full-width forecast panel with the condition, low, high, and temperature gradient. Close the pane with × or by selecting the same date again. The bar uses yellow for spans of at least 18°F or 10°C, and today's marker shows the current temperature when available. Week forecast icons open additional forecast details. Dates use Home Assistant's configured time zone, and temperature values and units come from Home Assistant.

Week outlines today in the theme's primary color. When precipitation is forecast, the small blue bar shows probability. The depth below it uses Home Assistant's accumulated precipitation unit (inches or millimeters). A provider can supply either value independently. Tap the forecast icon to check reported zero values on dry days.

![Week with today highlighted and precipitation on two days](../images/live/calendar-weather/week.png)

Calendar events refresh every five minutes while the card is open. The card also requests fresh events when it becomes visible again, the browser returns online, Home Assistant reconnects, or a configured calendar entity changes. These requests read Home Assistant’s calendar data. An upstream provider can still take longer to sync.

If a request stalls for 20 seconds, the other calendars can still update. The card names affected calendars and offers **Retry now**. Failed reads retry after 30 seconds, then 60 seconds, then every two minutes until recovery, alongside normal polling. On timeout only, the same account and date range may keep events from a successful read less than 15 minutes old. Explicit failures clear the affected range. If an event is missing, check the legend filters and compare the same date and calendar in Home Assistant’s built-in Calendar.

A separate refresh at Home Assistant midnight updates today's highlight and advances an open pane that was showing today. A pane showing a different date stays on that date. Home Assistant sends daily forecast updates through its weather subscription, and entity updates move the current-temperature marker.


## Household Quick Widgets

Add these from the visual editor under **Quick Widgets**, or configure them in YAML. Each occupies one of the same four widget slots, and no extra service, model, or subscription is needed.

```yaml
widgets:
  - type: upcoming-event
  - type: countdown
    calendar: calendar.family_calendar
    event: Vacation
  - type: tonights-dinner
```

- **What's next** displays the earliest unfinished event in the calendar ranges already loaded, its title, and a time-remaining indication for timed events. It follows the current legend filter.
- **Countdown** provides an event selector directly within the widget. Optional `calendar` and `event` (case-insensitive title substring) narrow the eligible events; the selection lasts while the card is mounted. It follows the current legend filter. It is limited to the currently loaded calendar range, not a guaranteed search of every future month.
- **Tonight's dinner** shows today's entries from the configured Mealie Dinner calendar, and reuses the existing permission-checked Mealie meal-plan lookup to show a recipe link and image when available. Connect Mealie in Family Hub Light's integration settings. Dinner is independent of the legend filter.

Past events are lightly dimmed in the calendar, including day details, and retain their full titles and notes. The clock-driven display updates on the card's existing five-minute refresh and Home Assistant state updates; it is not a second-by-second timer. All titles and recipe descriptions render as text and the existing Mealie URL restrictions continue to apply.

## Family Assistant

1. Add or configure an **AI Task** in Home Assistant. For a local setup, start with the built-in Ollama integration and choose a model that supports structured output.
2. Open **Settings → Devices & services → Family Hub Light → Configure → Family Assistant**. Enable Assistant, select the AI Task, choose an optional default, and select writable calendars there or under **Calendars** when using the shared list. A calendar must support Home Assistant's **Create calendar event** action.
3. In Family Hub Live, select **Add event with Assistant**. Type a request such as “Soccer practice Friday at 6 PM for 90 minutes on Family.” Review the calendar, title, time, and any notes or location. Select **Create event** once the preview is correct.


### Optional microphone dictation

In the Live card editor, open **Event Assistant**, enable **Enable voice dictation**, and choose the preferred Home Assistant pipeline or a specific pipeline with speech-to-text. Or use these card YAML options:

```yaml
type: custom:family-hub-live
event_assistant_voice: true
# event_assistant_pipeline: YOUR_PIPELINE_ID
```

Configure and test speech-to-text in **Settings → Voice assistants** first (for example, existing Wyoming faster-whisper or Home Assistant Cloud). Open **Add event with Assistant**, tap **Dictate**, speak, then tap **Stop dictation** or wait for Assist to finish detecting speech. Transcription is appended to the editable description; repeated dictation preserves existing text up to the 1,000-character limit. You still select **Review event** and then **Create event** manually.

The card uses the authenticated Home Assistant WebSocket and [Assist pipeline API](https://developers.home-assistant.io/docs/voice/pipelines/) with both stages set to speech-to-text. It does not invoke the Assist conversation agent or TTS. Audio is streamed as mono PCM using the browser's actual capture sample rate. The existing Family Assistant AI Task only receives the description when you review it. Audio is not stored by Family Hub; your configured STT provider and any enabled Home Assistant debug recording determine additional processing and retention.

Microphone access requires HTTPS or localhost and a browser permission grant. An ordinary HTTP LAN address may not work even if your USB microphone works in another application. Use a trusted local HTTPS setup; no public internet exposure is required. On denied permission, unavailable pipeline, lost connection, or a one-minute session timeout, continue typing normally. Closing the dialog or removing the card releases the microphone and ignores late results.

For manual validation on your Pi/Firefox: test the preferred and explicit faster-whisper pipelines, stop manually and via silence, repeat dictation, deny microphone permission, dismiss while recording, then review and create an event. Verify the browser's microphone indicator clears after each attempt. These live-hardware checks are separate from the automated simulated pipeline tests.


After Home Assistant confirms the save, Family Hub Live shows the event immediately if its calendar and date are visible. Home Assistant refreshes the target calendar in the background, and the card rechecks the calendar for up to a minute if the provider is slow to list the event. The calendar result replaces the temporary display when it arrives. Calendar filters still apply. If the event disappears after the refresh attempts, check the target calendar before submitting it again.

The Assistant uses Home Assistant's time zone and shows a 60-minute default when a timed request omits an end time or duration. Say “all day” for an all-day event. Use **Edit request** or choose another calendar if the preview needs correction. Other built-in providers can use the same integration when their AI Task supports structured data. Provider credentials stay in Home Assistant. The selected provider receives the typed request, eligible calendar labels, locale, and time zone. Cloud models process that data externally. [Home Assistant AI Task](https://www.home-assistant.io/actions/ai_task.generate_data/) · [Ollama setup](https://www.home-assistant.io/integrations/ollama/)

Assistant requires a signed-in Home Assistant account, Live creation access, and permission to read and control the chosen calendar. Users sharing the kiosk share its account identity. A write from the Pi appears under its account, such as **Onlooker**, in Home Assistant Activity when Logbook and Recorder are enabled and include the calendar. Family Hub's info logs record the account ID for requests and write outcomes without event text. For a gathering, clear **Create Live calendar events** for Onlooker or switch off **Enable Family Assistant**. Those controls govern Assistant access. Review the kiosk account's Home Assistant permissions separately for native calendar access.

This release creates one event at a time. If a save cannot be verified, check the target calendar before trying again. Follow-up ideas include a guest-mode calendar lock enforced on the server, direct editing in the review modal with a touch-friendly 15-minute duration picker, event updates with an exact before-and-after preview, and deletion of a single identified event with an extra confirmation. Invitations require separate provider support. Future voice input can fill the same modal and use the same on-screen confirmation.

## Calendar appearance

Choose **Month View Layout**, **Frame** and **Seasonal accent** under **Calendar appearance** in the visual editor, or edit the card YAML.

```yaml
type: custom:family-hub-live
calendars:
  - calendar.family
default_view: month
appearance:
  frame: retro_tv
  seasonal_accent: christmas_retro
  month_view_layout: adaptive
```

- **Standard** keeps the original row heights and shows up to three events per day.
- **Compact** uses shorter, equal rows in every month to make room for widgets.
- **Adaptive** gives the current week the most space, upcoming weeks less and completed weeks the least. It follows Home Assistant’s local date and `week_start`. Selecting a day keeps the same priorities. Other months use Standard until you return.

Compact and Adaptive show as many events as fit. Tap a day with **+N more** to see its full schedule. On small displays the dashboard can scroll to keep day buttons usable.

Set `seasonal_accent: off` to keep the TV frame year-round, or use `frame: off` for holly with a thin green outline. Omitting `appearance` turns both options off. Seasonal accents are selected manually. The decoration scales with the card width, and Quick Actions and Quick Widgets sit outside it.

In the pull request preview, append `?frame=retro_tv&seasonal_accent=christmas_retro` to the preview URL to see both options with sample events.

## AI daily briefing

Select a date in Week or Month to see its schedule. Day details show potential overlaps between timed events on visible calendars, even with AI disabled. Events that meet at an endpoint and all-day events are excluded from overlap checks. When enabled, the briefing and its generation time appear above the event list. The briefing uses its own calendar list, independent of the card's legend filter. Tap the dots beside **Generated** or use the keyboard to see which calendars a managed briefing used, including calendars with no events. Hover to see names. Dots match the legend, with gray for calendars absent from the card. Old results without source metadata have no dots. Refresh to generate a new result. Events outside the briefing scope trigger a warning. Date and time settings change dashboard labels. Shared AI text follows the integration language and region. With the YAML package, check the script's `calendar_ids` for the approved sources. Both modes use the selected date in Home Assistant's time zone. A verified empty schedule names the date. Failed calendar retrieval and AI responses that explicitly contradict a nonempty schedule show an error.

The integration formats dates and event times for the AI using Home Assistant's configured language and country. For example, US English uses Sunday, November 22, 2026 and 3:30 PM. If the region is unavailable, the integration uses the language's default formats, with English as a fallback. The card shows the generation timestamp in the Home Assistant server time zone using your profile's language and time format. An explicit 12-hour or 24-hour profile setting overrides the locale default. The card falls back to the browser locale if Home Assistant supplies no usable language. Stored dates and timestamps continue to use ISO format.

### Configure AI Briefing in Home Assistant

1. Set up a Home Assistant AI Task provider. In **Developer Tools → Actions**, test `ai_task.generate_data` with the provider's `ai_task.*` entity and a harmless prompt. Confirm that the response contains text in `data`. [Home Assistant Generate data action](https://www.home-assistant.io/actions/ai_task.generate_data/)
2. Open **Settings → Devices & services → Family Hub Light → Configure → AI Briefing**. Choose the AI Task and the calendars it can summarize. You can add or remove calendars here later.
3. Optionally select a weather entity that supports daily forecasts and change the scheduled time (default **05:00** in Home Assistant's time zone). Enable event titles or locations only if you want those fields included. Both start off.
4. Turn on **Enable AI Briefing** and submit. Open today's details on a Family Hub Live card and select **Generate briefing**, or **Refresh briefing** if today's run has already finished.

### Move from the YAML package

If you already use the [YAML package](packages/family_hub_briefing.yaml), turn off its `input_boolean.family_hub_briefing_enabled` helper before enabling the integration settings to avoid two scheduled runs. Select the AI Task, calendars and other settings in **Configure → AI Briefing**. Existing installations can continue using the package until they save integration settings. Once you have verified the new setup, you can remove the old package file at your next planned Home Assistant restart.

### AI Task providers

Add the provider through **Settings → Devices & services**, then add or select its data-generating AI Task. Choose the AI Task entity assigned by your installation in Family Hub's **AI Task** picker. API credentials belong in the provider integration setup.

#### Ollama on your local network

Give Home Assistant the address of your Ollama host. In the proof of concept on a Mac mini, `qwen3:8b` gave more useful summaries than `gemma3:4b`, with longer waits. Select the model in the Ollama AI Task settings. [Home Assistant Ollama integration](https://www.home-assistant.io/integrations/ollama/)

#### OpenAI

Set up the OpenAI integration with an OpenAI API key and API billing. A ChatGPT consumer or business subscription and OpenAI API access are billed separately. [Home Assistant OpenAI integration](https://www.home-assistant.io/integrations/openai_conversation/), [OpenAI billing](https://help.openai.com/en/articles/9039756-billing-settings-in-chatgpt-vs-platform)

#### Anthropic Claude

Use an Anthropic Console API key and API credits or billing. Claude subscriptions and Anthropic API billing are separate. Eligible plans may have API credits that can be claimed in Console. [Home Assistant Anthropic integration](https://www.home-assistant.io/integrations/anthropic/), [Anthropic billing](https://support.claude.com/en/articles/9876003-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan)

#### Google Gemini

Use a Gemini API key and check the API project's quota and billing. Google AI consumer subscriptions and Gemini API project billing are separate. [Home Assistant Google Gemini integration](https://www.home-assistant.io/integrations/google_generative_ai_conversation/), [Gemini AI Task implementation](https://github.com/home-assistant/core/blob/dev/homeassistant/components/google_generative_ai_conversation/ai_task.py), [Gemini API billing](https://ai.google.dev/gemini-api/docs/billing)

### Refresh, storage, and privacy

- The integration checks at the configured time, every 15 minutes after it, and when it starts after the scheduled time. An unchanged successful briefing is reused. **Refresh briefing** requests a new result, with a 30-second reuse window for matching requests.
- Today's last successful briefing survives a restart and appears on cards for users with read access to the selected calendars and forecast. Future briefings live in the open card's memory. An empty day with no forecast gets a fixed message without an AI call.
- The AI provider receives information from the selected calendars, including times and all-day flags. Titles and locations are optional. Event notes are omitted. If the provider is cloud-hosted, the included data leaves Home Assistant. Make calendar and privacy changes in **Configure → AI Briefing**.

## School lunch

Open **Settings → Devices & services → Family Hub Light → Configure → School Lunch**. Enable the integration and select an existing menu sensor or a group of dated sensors for one school. See the [sensor schema and provider examples](school-lunch.md).

In the Family Hub Live editor, add **School lunch** under **Quick Widgets**. It uses one of the four widget slots. Choose **Today**, **Next school day**, or **Automatic** under **School lunch**. The default automatic cutoff is 3 PM in Home Assistant's configured time zone. **Show in selected day details** is a separate option and works without the widget.

```yaml
widgets:
  - type: school-lunch
school_lunch_mode: automatic
school_lunch_transition: "15:00"
school_lunch_day_panel: true
```

**Today** uses only today's date. **Next school day** shows the earliest later date with menu items within seven days. In **Automatic**, today's menu takes priority before the cutoff when available. At and after the cutoff, the widget looks for the next dated menu. **View weekly menu** opens the Monday–Sunday week containing the previewed menu, or the next available menu if the preview date has none. Missing days display “Menu unavailable for this date.” The selected-day panel always uses the exact selected date.

For the optional AI summary, turn on **Include school lunch in managed AI Briefing** in the School Lunch options. The default scope is **Next school day**. **Briefing day** includes only the requested briefing date. **Full week** includes dated menus from the briefing day forward in the Monday–Sunday week containing the first available menu, within the same seven-day lookahead. If the provider publishes next week's menu early, that next week can become the available week. The integration filters dates before sending menu text to the configured AI Task. The managed briefing sees only the selected scope and up to eight items per date. A briefing reader must also have permission to read the configured sensors when lunch context is enabled.

Open [the local demo](../preview/live.html?lunch) with fictional menus to try the weekday selector and day panel. A development installation needs the updated integration and the Live card for school lunch.

## Profiles and Family Tasks

Enable **Show Profiles ribbon** in the Live card editor or add `profiles: true` to the card YAML. The ribbon sits above Quick Actions and opens independently.

1. Sign in to Home Assistant as an administrator, open **Profiles → Parent settings**, and add the household profiles. Choose each profile’s role, avatar and color. An optional Material Design icon takes precedence over the avatar in both the ribbon and profile dialog. Profiles without a usable avatar or icon use an account or paw icon. Use **More options** to link a Home Assistant account, set a custom icon, or archive a saved profile. For adults, **More options** also lets you select an existing Home Assistant `todo.*` list. Home Assistant handles access to that list.
2. For a shared display, select an active, non-admin Home Assistant user under **Profiles and shared display → Shared display account**, then sign the display into that account. Choose **None** to clear the assignment. Keep administrator sessions on a separate device. Give the kiosk account only the Home Assistant and Family Hub permissions it needs. It can switch between enabled child profiles and submit chores or reward requests without a PIN. Approvals, profile settings and coin adjustments require a real Home Assistant admin session. A linked Home Assistant account can also access its matching profile.
3. Add chores under **Chores** and prizes under **Reward catalog**. Choose a claim mode and reset schedule for each chore. Children use **Mark done** on their profile, where current availability and expandable completion history are shown separately.

Reward requests reserve coins at the submitted price. Approval spends them, declining releases them, and fulfillment is tracked separately. You can pause or retire an individual prize, or pause new requests for a child until a specified time. Successfully saved requests emit the Home Assistant event `family_hub_reward_requested` for optional notification automations. The pause rejects new requests before any reservation or event occurs.

Both ribbon states show the same profile identities. Select a name or avatar to open that profile. Only child profiles show a coin balance in the ribbon. Their chore status and rewards appear in the profile dialog.

The [local demo](../preview/live.html?profiles&lunch) starts as a fictional kiosk. Use **Simulate admin session** to see adults, children and Scout together. Use **Dark theme** and the **Profiles** toggle to try both themes and ribbon states. Demo changes reset on reload.

Family Tasks uses the integration’s reward storage and ledger code with a separate catalog and coin accounts. Existing standalone chores, rewards and balances stay in their original cards. Native to-do list access follows Home Assistant’s permissions for the linked entity.

### Chore claim modes and reset schedules

In **Profiles → Parent settings → Chores**, set the name, icon, expectation, and reward. Assign specific child profiles or use **All active children** to include future profiles automatically. Choose how often each child can submit a claim.

| Claim mode | What happens when a child marks it done |
| --- | --- |
| Shared Household | One pending claim holds the current occurrence. Approval completes it for everyone. Rejection releases it. |
| Individual | Each assigned child may submit and earn the full reward once per occurrence. Their claims are reviewed independently. |
| Repeatable | Each child can have one pending claim at a time and can submit again immediately after approval or rejection. There is no daily claim limit. |

Shared Household and Individual support **Manual**, **Daily**, **Weekly**, **Selected days**, or **Every N days**. Manual stays on the current occurrence until a parent selects **Open for next time** after an approval. Find that action beside the approved chore in **Approvals** or open the chore under **Chores**. Scheduled occurrences reset at midnight in Home Assistant’s configured time zone. Weekly resets on Monday. Selected days reset at the start of each checked weekday. Each occurrence remains available until completed or the next reset. Every N days counts local calendar days from the date the schedule was configured. Editing the effective reset schedule starts a fresh occurrence.

A pending claim stays in the approval queue across resets and blocks another claim from that child for the same chore until reviewed. Other eligible children can claim a new occurrence, subject to the claim mode. A late approval credits the original occurrence. Availability is derived from the schedule and saved claims, so restarts and missed midnights do not lose claims, erase history, or alter balances.

| Chore | Claim mode | Reset behavior |
| --- | --- | --- |
| Laundry | Repeatable | Immediately after approval or rejection |
| Load Dishes | Repeatable | Immediately after approval or rejection |
| Unload Dishes | Repeatable | Immediately after approval or rejection |
| Feed Pet | Shared Household | Scheduled occurrence, for example Daily |
| Water Plants | Shared Household | Configured recurrence, for example Selected days |
| Make Bed | Individual | Daily |
| Clean Bedroom | Individual | Weekly |

These are example configurations. With Laundry assigned to Kendall and Kamryn at four coins, both can submit independently and each approval awards four coins. After approval, that child can claim Laundry again and the previous approval remains in their history.

### Reviewing claims and awarding credit

A Home Assistant administrator can open **Approvals** to see the child, chore, submitted reward, and time. Approve a claim individually or confirm **Approve all** to approve the claims shown. Use **Reject…** to release the claim without awarding coins and optionally give the child a reason. Leave **Parent approval required** enabled for repeatable chores when a parent should check each claim. Turning it off approves eligible submissions and awards coins immediately.

To give chore credit directly, open the chore and choose **Award chore credit**. Select one or more eligible children for Individual or Repeatable chores, or one child for Shared Household. Existing pending claims can be approved from **Approvals**. Manual awards use the same claim history, coin ledger and pet care records as child submissions.

Use **Undo approval** in the chore’s **Completion history** to reverse the original award and void its associated pet care activity. The reversal keeps both ledger entries and uses the original award amount even if the configured reward changed. If the coins have already been spent, the reversal can leave a negative balance. That occurrence becomes available again if it is current and no other claim holds it.

### Upgrade from the original Family Tasks chores

The original Live workflow applied a single completion status to the household. Submission closed the chore for everyone, approval left it closed, and a parent reopened it manually. Rejecting a pending submission reopened it immediately. Live chores previously had no scheduled reset or per-profile assignments.

Existing Live chores upgrade automatically to **Shared Household**, **Manual**, and **Parent approval required**, with **All active children** assigned. The upgrade retains the current occurrence, saved history, pending approvals, balances, ledger entries and pet links. Newly approved claims and manual awards link directly to their coin transactions. Approvals that were already completed before the upgrade can be viewed in history and lack the transaction link required for **Undo approval**.

## Kitchen view

In the Family Hub Live card editor, open **Kitchen → Show Kitchen view**. The Kitchen button appears beside Week and Month. It is off by default. Select **Kitchen** under **Startup defaults → Dashboard opens in** if you want it to open first.

- **School lunch only:** Turn on **Show school lunch in Kitchen** and enable School Lunch in the integration. No Mealie connection, Dinner calendar, or Quick Widget is needed. The separate **School lunch** editor section controls selected-day display and the optional Quick Widget timing.
- **Mealie dinners:** Configure the Mealie connection under **Family Hub Light → Configure → Mealie** and include its Dinner calendar on the card. A browser-reachable Mealie URL and group allow recipe images and external links. Turn off **Show Mealie links in Kitchen** to hide both the Mealie shortcut and individual recipe links in Kitchen. **View recipe** still works inside the dashboard. The Event Assistant stays in the Week and Month views.
- **Kitchen button missing?** Confirm the dashboard card type is `custom:family-hub-live`, turn on **Show Kitchen view** (or set `kitchen: true`), then save the card and exit dashboard edit mode. If the Kitchen controls are missing from the editor, update the integration, restart Home Assistant, and reload the dashboard on that device. See [Frontend asset updates](../RELEASE.md#frontend-asset-updates) for manually configured resources or a stale Companion app cache.

```yaml
type: custom:family-hub-live
kitchen: true
# kitchen_mealie_link: false  # Hide outgoing Mealie links in Kitchen.
kitchen_school_lunch: true
# Optional. Month is the default.
# default_view: kitchen
```

Kitchen shows tonight’s dinner and planned dinners for the next six days in Home Assistant’s time zone. Recipe-linked dinners use the shared read-only recipe dialog. Freeform entries appear by name. The school lunch option uses the existing School Lunch integration and can run independently of the Quick Widget and calendar day panels.

The dashboard reads the Dinner calendar with the signed-in Home Assistant account. Mealie API credentials stay in Home Assistant. Images and shortcuts use the configured browser-reachable Mealie origin directly. For a LAN-only Mealie installation, use a dashboard device that can reach that LAN address. If an HTTPS dashboard blocks an HTTP image or an image fails to load, the dinner text and available recipe details still display. Kitchen uses the normal calendar refresh and the shared recipe cache.

## Mealie recipe details

Install Home Assistant's Mealie integration, then open **Settings → Devices & services → Family Hub Light → Configure → Mealie**. Enable Mealie and select its Dinner calendar. Keep the same entity under `calendars` in the card editor or YAML. The setup checks that Home Assistant can read the meal plan with its existing credentials. Dashboard accounts need read access to that calendar. Reload the dashboard after changing the connection.

Enter the optional browser-accessible Mealie URL and group slug together to enable thumbnails and **Open in Mealie** links. Preexisting cards continue to accept this connection block. Remove it when migrating the card to integration settings.

```yaml
mealie:
  calendar: calendar.mealie_dinner
  config_entry_id: YOUR_HOME_ASSISTANT_MEALIE_CONFIG_ENTRY_ID
  url: https://meals.example.com
  group: home
```

- **Calendar** is the same entity ID already listed under `calendars`.
- **Config entry ID** identifies the existing Home Assistant integration. In Home Assistant, select **Mealie: Get mealplan** in the automation editor, choose your Mealie instance, then switch that action to YAML to read its `config_entry_id`. Use the same instance that supplies the dinner calendar.
- **URL** is the browser-accessible Mealie base address without a recipe path. **Group** is the segment after `/g/` when you open a recipe in Mealie. For example, use `home` for a recipe URL containing `/g/home/r/`.
- The card reads only the selected date through Home Assistant’s `mealie.get_mealplan` action when a dinner event is visible. Week and Month share the preview lookup for five minutes. With browsing disabled, the server checks that the selected recipe belongs to the requested dinner date before returning its details. The action supplies the recipe description directly. Select **View recipe** in Tonight’s Dinner or in Month or Week day details for ingredients and instructions. Freeform meals stay read-only and use their calendar titles and notes. Ambiguous same-title meals stay as calendar entries. Family Hub screensavers wait while the recipe dialog is open. No additional Mealie token is needed.
- The dashboard browser loads thumbnails directly from the Mealie URL, so the tablet or computer must be able to reach that address on your LAN. Use a trusted HTTPS Mealie URL if you open Home Assistant over HTTPS, since the browser may block HTTP images on an HTTPS page. The recipe opens in a new tab using your normal Mealie login. If the shortcut works on another browser but not on the wall display or Companion app, open the exact Mealie base URL from the affected device and check local network reachability, HTTPS/certificate trust, and whether that client allows new tabs. Verify the group and any reverse-proxy path. Use **View recipe** for the in-dashboard alternative; do not put credentials into the URL. If the thumbnail fails, the card tries the full-size Mealie image. If both fail, the title, available description and recipe link remain visible. If Home Assistant cannot return the meal plan, check the instance ID and the **Get mealplan** action with the same Home Assistant account used on the dashboard.

### Optional recipe browser

Enable **Allow dinner-calendar readers to search recipes and see this Mealie account’s favorites** in the Mealie configuration. Then enable **Show recipe browser** in the card editor or set `recipe_browser: true` in its YAML. Use the integration connection for this feature. Cards with legacy Mealie YAML can migrate by removing the YAML connection block after configuring the integration.

The browser uses the Mealie account already connected to Home Assistant. Anyone with read permission on the selected Dinner calendar can see that account’s favorites and search the recipes it can access when browsing is enabled. Favorites are read-only, eight per page. Search pages through up to 100 matches from Home Assistant’s search action. Narrow the search to find recipes outside that result set. The card caches recent successful results for up to five minutes. No second Mealie token or direct server URL is required.

## Quick Action names and icons

In the Family Hub Live card editor, find the entity under **Quick Actions** and enter a **Display name** and an **Icon**. For example, set a porch switch to **Porch Lights** with `mdi:string-lights`. Choose a suggested icon or type any valid `mdi:` name. Both ribbon states use these settings. Clear the name to use the Home Assistant entity name, or clear the icon to use the action’s default icon. These settings apply only to this card.

## Thermostat Quick Actions

After installing a version with thermostat Quick Actions, select the thermostat in the visual editor or add its entity ID to the card's existing `actions` list.

```yaml
actions:
  - switch.living_room
  - climate.smart_thermostat_250721009116476012
action_appearance:
  climate.smart_thermostat_250721009116476012:
    name: Thermostat
    icon: mdi:thermostat
```

Quick Actions tiles size to their contents and wrap on narrow dashboards. The thermostat shows a smaller indoor reading beneath its name. Tap the name or the indoor reading to open Home Assistant’s climate details. Use the adjacent 44 × 44 px minus and plus buttons to adjust the target displayed between them. Heat and Cool use one stepper. Heat/Cool shows separate low and high steppers side by side when space allows and wraps them on narrow dashboards. The buttons use the entity's temperature limits and step, with a one-degree step if none is reported. The active HVAC mode stays as set in Home Assistant. The tile is read-only in other modes or when the entity lacks the required setpoint data. A failed service call appears on the tile, and the readings follow Home Assistant state updates.

## Quick Widgets

| Built-in card | Typical setup |
| --- | --- |
| `weather-forecast` | `entity: weather.home`, with optional `forecast_type: daily`. |
| `thermostat` | `entity: climate.downstairs`. |
| `gauge` | Numeric sensor with optional `min`, `max`, and severity thresholds. |
| `tile` | One entity, such as `binary_sensor.front_door`, with optional native tile settings. |
| `sensor` | `sensor.*` entity. |
| `entities` | An `entities` list of built-in rows. The entire card counts as one widget. |

Each YAML mapping is passed to the corresponding Home Assistant card. Use the card's standard options. Third-party cards and rows, nested cards, and layout containers are unsupported inside Quick Widgets. A separate dashboard card can sit below Family Hub Live. The calendar's `weather_entity` is independent of any optional weather widget, which manages its own Home Assistant display.

In `grid` mode, one card fills the row, two sit side by side, three use three columns, and four use two rows of two. Three columns reduce to two at 720 px of available layout width. At 480 px and below, cards stack. Quick Actions tiles wrap to fit the available width. Month moves its details below the calendar on narrow displays.

Family Hub uses Home Assistant's card helpers to create each widget and keeps the same instances through forecast updates, event refreshes, and view switches. Its CSS layout responds to the available width. Home Assistant's Grid card has a configured column count and defaults to square cells, so this layout uses CSS to give the native cards room to size themselves. [Home Assistant Grid card](https://www.home-assistant.io/dashboards/grid/)

### YAML presets

#### Compact week

```yaml
type: custom:family-hub-live
default_view: week
week_start: monday
ribbon_default: collapsed
calendars:
  - calendar.family
  - calendar.school
  - calendar.mealie_dinner
```

#### Wall display with month details

Replace the sample entity IDs with yours. Quote colors so YAML reads them as strings.

```yaml
type: custom:family-hub-live
calendars:
  - calendar.family
  - calendar.school
calendar_colors:
  calendar.family: "#4a90e2"
  calendar.school: "#2ba675"
weather_entity: weather.home
default_view: month_details
week_start: sunday
ribbon_default: collapsed
actions:
  - light.living_room
  - cover.garage
action_appearance:
  light.living_room:
    icon: mdi:lamps
    off_color: "#64748b"
    on_color: "#f59e0b"
widget_layout: grid
widgets:
  - type: weather-forecast
    entity: weather.home
    forecast_type: daily
  - type: thermostat
    entity: climate.downstairs
  - type: gauge
    entity: sensor.living_room_humidity
    min: 0
    max: 100
  - binary_sensor.front_door
```

This alternate widget list uses the other supported card formats. Replace the existing `widgets` block with it when testing these formats.

```yaml
widgets:
  - type: tile
    entity: light.living_room
    name: Living room
  - type: sensor
    entity: sensor.outdoor_temperature
  - type: entities
    title: Entry
    entities:
      - binary_sensor.front_door
      - sensor.hall_temperature
```

### Migration and troubleshooting

- Remove a legacy top-level `title:` from the Family Hub Live card YAML when convenient. Existing dashboards load with the key silently ignored, and saving a change through the visual editor drops it. Set the heading on the Home Assistant dashboard view. Widget-level titles, such as the **Entry** example above, still apply.

- Existing widget IDs can stay as strings. A `weather.*` ID opens a Weather Forecast card, a `climate.*` ID opens a Thermostat card, a `sensor.*` ID opens a Sensor card, and other IDs open a Tile card. Tiles and thermostats may provide native controls according to Home Assistant permissions. To require a particular presentation, specify the card type in YAML.
- Existing calendar colors, action appearance, ribbon defaults, and `wide` layouts continue to work. Existing `grid` layouts automatically use the new count-based layout.
- The card skips invalid list entries and duplicates before applying the four-item limits. The first four valid unique actions and widgets are used in YAML order. Equivalent widget mappings are deduplicated even when their key order differs. Two different card configurations may use the same entity. Check the card's configuration message for skipped entries or invalid settings.
- A missing or unavailable entity may appear as unavailable in its native card. If one widget cannot initialize, check its YAML in a standalone Home Assistant card, correct the entity or options, and save the dashboard. Reload the frontend if card loading failed across all slots.
- If weather is blank, check that the selected entity provides a **daily** forecast in Home Assistant. Days beyond that provider's forecast window have no weather display. A standalone widget's forecast mode is set on its own YAML mapping.
- If events seem missing, check the calendar legend and the **Other Calendars** dialog, the relevant calendar entity, and Home Assistant's configured time zone.

## Screenshots and test data

Open [the interactive preview](../preview/live.html) from a checkout to try the real card with fictional June 2026 data. The browser uses fake Home Assistant calendar, forecast, and state responses. Native Home Assistant icons and Quick Widget cards have lightweight stand-ins, so the captures verify the Live card layout and widget placement. The Kitchen button is hidden during captures unless Kitchen is explicitly selected.

From the repository root, install the pinned screenshot dependency and its Chromium build, then regenerate the seven preview images. Open the preview with `?briefing` to enable the fictional briefing fixture.

```sh
npm ci --prefix preview
npm --prefix preview exec -- playwright install chromium
npm run capture --prefix preview
```

Open `preview/live.html` for a local demo with dark theme, the Kitchen view, Tonight’s Dinner, recipe browsing, and a sample Add Event flow. Preview changes stay in the page. The harness checks Week and Month at desktop and phone widths, verifies the Mealie Dinner filter through a view switch, exercises current and future briefings, and writes PNGs to `images/live/`. The date, time zone, locale, viewport and device scale are fixed. Font rendering can differ by operating system. The harness opens a local file and blocks HTTP(S) requests.

With Home Assistant Core 2026.11 installed in a test environment, run `python tests/check_briefing_package.py` to exercise the package with a temporary Local Calendar, synthetic AI responses, and a restart. Install the Babel version listed in the integration manifest, then run `python -B -m unittest discover -s tests -p check_briefing_locale.py` to check the managed briefing's locale formatting.

Choose **Kitchen demo** to try the Kitchen view with a recipe, upcoming dinners, and school lunch. See the [Kitchen implementation and security notes](KITCHEN_V1.md).

### Pet-linked chores and care history

Open **Profiles → Parent settings → Chores**. Choose **Pet Care**,
select an active pet and choose the care activity. Existing household chores
stay as configured. If a chore already has a saved pet reference, open it
and save a care type to start logging future completions. Older completions
remain in ordinary chore history.

A new completion appears immediately in the pet profile as reported. Parent
approval verifies it and applies the existing coin rules. Rejecting a claim
marks the care entry rejected. A reset retains verified entries. Each repeatable
claim records its own care activity and completing profile. Archive a pet to preserve its history and remove it from
selection. Reactivate the same profile to bring the history back to the ribbon.

Use **View activity history** to filter by activity and dates in Home
Assistant's time zone. A signed-in Home Assistant administrator can log care
for an adult profile, correct the person, care type or completion time, or
void an entry. Manual and corrected care entries do not award or reverse coins.
When entering a time manually, use the time zone of the device running the
dashboard.

## Calendar permissions on a shared display

Sign in with your HA administrator account, open the gear beside the calendar views, and choose an active non-admin HA login. The list comes directly from Home Assistant's account roster. The old Week Calendar card stores profile preferences in its own settings. Live stores chore profiles separately in Family Tasks. The earlier Week Calendar permission step granted calendar editing to a login; it did not create or migrate chore profiles.

- **Create Live calendar events** enables Live's **Add event with Assistant** flow. Live currently has no separate manual creation form. Typing and dictation both require review and confirmation before saving.
- **Use all calendars configured for Assistant** follows the integration's configured Assistant targets. Clear it and check individual calendars to limit this login. Leaving every calendar unchecked blocks creation, including on the integration default. A chosen calendar must also support event creation and the login must have native HA read and control rights. The server checks again when confirming a preview.
- **Dictate Event Assistant requests** enables microphone input when the card's voice setting is also enabled. New non-admin logins start with dictation off. Dictation grants no create or calendar access by itself. This control applies to Live; native HA Assist and browser microphone permissions are managed separately.
- **Edit/move calendar events in Family Hub** controls the existing grant, which also permits creation in the older Week Calendar card. Delete remains a separate permission. Native HA calendar actions follow Home Assistant's own permissions.

Select **Save** and reopen the gear to verify. Before any explicit Live override, an existing edit grant retains its prior Assistant create access and configured calendar scope. Accounts without that grant start with creation off. New edit grants do not turn on Live creation. Saving the new panel records an explicit create choice. An explicit denial or empty calendar selection wins over the old grant.

Everyone using the kitchen screen shares Onlooker's calendar and microphone grants. If a dedicated kitchen calendar exists, enabling only that calendar lets everyone add household events there while keeping other calendars outside the kiosk's creation scope.

Keep the kitchen touchscreen signed in as its local-only, non-admin account. In **Parent settings**, use that account as the shared display login if it is not already selected. Enabled child profiles can then submit chores and request rewards there. Pet profiles can also appear on the display. An optional HA account link gives someone with their own login access to their matching profile. Children using the shared display do not need individual logins. Keep the existing profiles and balances. A parent profile can organize personal tasks; reviewing claims and approving rewards requires a signed-in HA administrator on the parent's own device.

### Chore approval notifications

In Home Assistant, open **Settings → Devices & services → Family Hub → Configure → Notifications → Chore approvals**.
Select each parent’s registered `notify.mobile_app_…` service once. Leave the list empty to disable pushes.
The test notification tool only tests delivery. It does not save a recipient.
A new pending claim sends a generic message without child or chore names. Review it in Parent Settings.
Calendar recipients and automatic approvals do not trigger these messages.
