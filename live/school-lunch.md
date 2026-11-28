# School Lunch sensor schema

Family Hub reads existing Home Assistant sensor attributes. A provider can be an HA template, an automation, an existing REST sensor, or a workflow such as n8n. The provider supplies each calendar date explicitly. The integration starts disabled and currently configures one school's source.

## Structured sensor

Select **Structured sensor** and one `sensor.*` entity. The default attribute names are `menu`, `date`, and `entrees`. Replace them in the options form to match your provider. The sample attributes below use the weekday-keyed format.

```json
{
  "week_start": "2026-11-30",
  "week_end": "2026-12-04",
  "menu": {
    "monday": {"date": "2026-11-30", "entrees": ["Veggie wraps", "Garden salad"]},
    "tuesday": {"date": "2026-12-01", "entrees": ["Baked pasta", "Chicken wraps"]}
  }
}
```

Weekday keys and metadata such as `week_start`, `week_end`, `week_number`, and `source_updated` are optional. The date in each record determines where the menu appears. Publishing the new week on Friday is supported.

You can also use an array. For attributes like these, set **Menu attribute** to `days`, **Date field** to `on`, and **Items field** to `dishes`.

```json
{
  "days": [
    {"on": "2026-11-30", "dishes": ["Veggie wraps", "Garden salad"]},
    {"on": "2026-12-01", "dishes": ["Baked pasta", "Chicken wraps"]}
  ]
}
```

## Individual dated sensors

Select **Individual dated sensors** and up to 14 entities for the same school's menu. Each sensor supplies the date and items as top-level attributes, rather than under the structured menu attribute. The configured date and items field names apply to all sensors in this source. For example, `sensor.example_lunch_monday` could have the attributes below. Update the date and items together when the source rolls over.

```json
{
  "date": "2026-11-30",
  "entrees": ["Veggie wraps", "Garden salad"]
}
```

## Home Assistant REST example

For an existing endpoint that returns one JSON object like the structured example, this is a sample entry under `sensor:`. Put its URL in your local `secrets.yaml` as `example_school_menu_resource`.

```yaml
sensor:
  - platform: rest
    name: Example School Lunch
    resource: !secret example_school_menu_resource
    scan_interval: 3600
    value_template: "{{ value_json.week_start }}"
    json_attributes:
      - menu
      - week_start
      - week_end
```

Select the resulting sensor in Family Hub. The REST sensor controls how frequently Home Assistant reads your provider. Family Hub receives the resulting state changes through Home Assistant.

## n8n example

Use a Code node after your existing provider step. This sample expects each input item to have already supplied a `serviceDate` in `YYYY-MM-DD` format and an `options` array of meal names. Route its one output object through a **Respond to Webhook** node with the first incoming item as the response. For this example, configure the HA REST sensor to copy `menu` and use a constant state such as `"ready"`.

```javascript
const menu = $input.all().map(({json}) => ({
  date: json.serviceDate,
  entrees: json.options,
}));

return [{json: {menu}}];
```

## Validation and visibility

- Dates must be real Gregorian calendar dates written exactly as `YYYY-MM-DD`, including leading zeroes. Use the school’s civil dates. Timestamps and undated weekday labels are skipped.
- Items must be a list of meal-name strings. Blank and non-string entries are skipped. Duplicate labels for the same date within a source are combined in source order. Family Hub inspects up to 62 rows per sensor and displays up to 24 distinct items per date, with at most 160 characters per item.
- Missing or unavailable sensors, empty dates, and invalid records provide no menu. Past records cannot fill a later date. A selected past day can still display its exact record if it remains on the sensor. Family Hub does not retain a menu history or infer closures from gaps.
- Home Assistant entity read permissions apply to the dashboard and to briefings that use the menu. The optional briefing sends date-filtered food labels as data to your existing AI Task provider. If that provider is cloud-hosted, the selected labels go to that provider.
