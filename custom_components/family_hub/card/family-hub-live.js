const CARD = 'family-hub-live';
const BRIEFING_SENSOR = 'sensor.family_hub_daily_briefing';
const BRIEFING_SCRIPT = 'family_hub_generate_briefing';
const BRIEFING_ENABLED = 'input_boolean.family_hub_briefing_enabled';
const MAX_ITEMS = 4;
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const weekOffset = (date, firstDay) => (date.getUTCDay() - firstDay + DAYS.length) % DAYS.length;
function weatherCondition(condition) {
  if (typeof condition !== 'string' || !condition) return 'Daily forecast';
  const label = condition === 'partlycloudy' ? 'partly cloudy' : condition.replace(/[-_]/g, ' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function weatherIcon(forecast, decorative = false) {
  const condition = forecast.condition === 'clear_night' ? 'clear-night' : forecast.condition;
  const icon = WEATHER_ICONS.get(condition) ?? WEATHER_ICONS.get('unknown');
  const label = escapeText(weatherCondition(forecast.condition));
  return `<img class="forecast-icon" src="data:image/svg+xml;base64,${icon}" alt="${decorative ? '' : label}"${decorative ? '' : ` title="${label}"`}>`;
}
const temperaturePosition = (current, high, low) =>
  Number.isFinite(current) && Number.isFinite(high) && Number.isFinite(low) && high >= low
    ? (high === low ? 50 : Math.min(100, Math.max(0, 100 * (high-current)/(high-low))))
    : null;
const COMFORT_DEFAULTS = {cold:45, comfortable:70, hot:90};
function normalizeComfort(value, warnings = []) {
  const result = {...COMFORT_DEFAULTS};
  for (const key of Object.keys(result)) {
    if (value?.[key] == null) continue;
    const n = Number(value[key]);
    if (Number.isFinite(n) && n >= -40 && n <= 140) result[key] = n;
    else warnings.push('temperature_comfort.'+key+' must be between -40 and 140°F.');
  }
  if (!(result.cold < result.comfortable && result.comfortable < result.hot)) {
    warnings.push('Temperature comfort thresholds must increase.');
    return {...COMFORT_DEFAULTS};
  }
  return result;
}
function comfortStops(low, high, unit, settings) {
  const anchors = [[-40,'#143073'],[32,'#1c4ca5'],[settings.cold,'#3784d7'],
    [settings.comfortable,'#63b770'],[settings.hot,'#eb9136'],[100,'#9b2431'],[140,'#410e23']]
    .sort((a,b)=>a[0]-b[0]);
  const color = value => {
    const f = unit === '°C' ? value*9/5+32 : value;
    let i = 0;
    while (i < anchors.length-2 && f > anchors[i+1][0]) i++;
    const [a,ca] = anchors[i], [b,cb] = anchors[i+1];
    const t = Math.max(0,Math.min(1,(f-a)/(b-a||1)));
    return '#'+[1,3,5].map(k=>Math.round(parseInt(ca.slice(k,k+2),16)*(1-t)+parseInt(cb.slice(k,k+2),16)*t).toString(16).padStart(2,'0')).join('');
  };
  return Array.from({length:17},(_,i)=>color(low+(high-low)*i/16)+' '+(i*100/16)+'%').join(',');
}
const ACTION_ICONS = {
  light:'mdi:lightbulb', switch:'mdi:toggle-switch', input_boolean:'mdi:toggle-switch',
  script:'mdi:play-circle-outline', button:'mdi:gesture-tap-button',
  input_button:'mdi:gesture-tap-button', cover:'mdi:garage', climate:'mdi:thermostat'
};
const ACTION_ICON_CHOICES = [
  'mdi:lightbulb', 'mdi:lightbulb-on', 'mdi:lamps', 'mdi:string-lights', 'mdi:floor-lamp', 'mdi:led-strip-variant',
  'mdi:toggle-switch', 'mdi:garage', 'mdi:door', 'mdi:fan', 'mdi:power',
  'mdi:play-circle-outline', 'mdi:gesture-tap-button', 'mdi:thermostat'
];
const isHexColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
const isIcon = icon => typeof icon === 'string' && /^mdi:[a-z0-9-]+$/.test(icon);
const actionName = (appearance, entity, id) =>
  (typeof appearance.name === 'string' && appearance.name.trim()) || entity?.attributes.friendly_name || id;
const calendarInk = color => {
  const channels = [1,3,5].map(i => {
    const n = parseInt(color.slice(i,i+2),16)/255;
    return n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4;
  });
  return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722 > .179 ? '#172334' : '#ffffff';
};
const relativeCountdown = ms => {
  const minutes = Math.max(0,Math.ceil(ms/60000));
  return minutes < 60 ? 'In '+minutes+' min' : 'In '+Math.floor(minutes/60)+' hr'+(minutes%60?' '+minutes%60+' min':'');
};
const CALENDAR_COLORS = ['#4a90e2','#2ba675','#b47adc','#e68d38','#d96389','#28a8af','#8b9b36','#777fea'];
const calendarColor = (config, id, index) => {
  const color = config.calendar_colors?.[id];
  return isHexColor(color) ? color : CALENDAR_COLORS[index % CALENDAR_COLORS.length];
};
const ACTIONS = {
  light: 'toggle', switch: 'toggle', input_boolean: 'toggle',
  script: 'turn_on', button: 'press', input_button: 'press', cover: 'open_cover',
  climate: 'set_temperature'
};
const domainOf = id => typeof id === 'string' ? id.split('.')[0] : '';
const isEntityId = id => typeof id === 'string' && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(id);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const HOUSEHOLD_WIDGETS = new Set(['upcoming-event','countdown','tonights-dinner','school-lunch']);
const WIDGET_TYPES = new Set(['weather-forecast', 'thermostat', 'gauge', 'tile', 'sensor', 'entities']);

function widgetConfig(entry) {
  if (isEntityId(entry)) {
    const type = {weather:'weather-forecast', climate:'thermostat', sensor:'sensor'}[domainOf(entry)];
    return {type:typeof type === 'string' ? type : 'tile', entity:entry};
  }
  if (!isRecord(entry)) return null;
  if (HOUSEHOLD_WIDGETS.has(entry.type)) {
    if (entry.type !== 'countdown') return {type:entry.type};
    if (entry.calendar != null && (!isEntityId(entry.calendar) || domainOf(entry.calendar) !== 'calendar')) return null;
    if (entry.event != null && (typeof entry.event !== 'string' || !entry.event.trim() || entry.event.length > 160)) return null;
    return {type:entry.type,...(entry.calendar ? {calendar:entry.calendar} : {}),
      ...(entry.event ? {event:entry.event.trim()} : {})};
  }
  if (!WIDGET_TYPES.has(entry.type)) return null;
  if (entry.type === 'entities') {
    if (!Array.isArray(entry.entities) || !entry.entities.length) return null;
  } else if (!isEntityId(entry.entity)) return null;
  return entry;
}

function orderedWidgetValue(value) {
  if (Array.isArray(value)) return value.map(orderedWidgetValue);
  if (!isRecord(value)) return value;
  if ('card' in value || 'cards' in value || (typeof value.type === 'string' && /^custom:/i.test(value.type))) {
    throw new Error('Quick Widgets only support built-in cards and rows.');
  }
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, orderedWidgetValue(value[key])]));
}

const isPathSegment = value => typeof value === 'string' && /^[a-z0-9_-]+$/i.test(value);
function normalizeMealie(value, calendars, warnings) {
  if (value == null) return null;
  try {
    const {calendar, config_entry_id, url, group} = value;
    const base = new URL(url);
    if (!calendars.includes(calendar) || !isPathSegment(config_entry_id) || !isPathSegment(group)
        || !['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
      throw new Error('Invalid Mealie settings');
    }
    base.pathname = base.pathname.replace(/\/+$/, '')+'/';
    return {calendar, config_entry_id, base, group};
  } catch {
    warnings.push('Mealie recipe details need a configured dinner calendar, a Home Assistant config entry ID, a Mealie URL, and a group slug.');
    return null;
  }
}

const APPEARANCE_OPTIONS = {
  frame:{off:'Off',retro_tv:'Retro TV'},
  seasonal_accent:{off:'Off',christmas_retro:'Retro Christmas'},
  month_view_layout:{standard:'Standard',compact:'Compact',adaptive:'Adaptive'}
};

function normalizeAppearance(value, warnings) {
  if (value != null && !isRecord(value)) warnings.push('appearance must be a mapping.');
  const settings = isRecord(value) ? value : {};
  return Object.fromEntries(Object.entries(APPEARANCE_OPTIONS).map(([key, options]) => {
    // Some YAML loaders parse an unquoted off as false.
    const choice = settings[key] === false ? 'off' : settings[key];
    if (typeof choice === 'string' && Object.hasOwn(options, choice)) return [key, choice];
    if (choice != null) warnings.push('appearance.'+key+' must be '+Object.keys(options).join(' or ')+'.');
    return [key, key === 'month_view_layout' ? 'standard' : 'off'];
  }));
}

function withCalendarSettings(config, rows) {
  if (!Array.isArray(rows)) return config;
  return {
    ...config,
    calendars:config.calendars ?? rows.filter(row => row.display).map(row => row.entity),
    calendar_names:{
      ...Object.fromEntries(rows.filter(row => row.name).map(row => [row.entity, row.name])),
      ...config.calendar_names
    },
    calendar_colors:{
      ...Object.fromEntries(rows.filter(row => row.color).map(row => [row.entity, row.color])),
      ...config.calendar_colors
    }
  };
}

const calendarName = (config, hass, id) => config.calendar_names?.[id] || hass?.states[id]?.attributes.friendly_name || id;

function normalizeConfig(input, warnings = []) {
  const {title: _legacyTitle, ...config} = isRecord(input) ? input : {};
  const list = (key, validate, limit = Infinity) => {
    const values = config[key];
    if (values == null) return [];
    if (!Array.isArray(values)) {
      warnings.push(key+' must be a list.');
      return [];
    }
    const seen = new Set();
    const accepted = [];
    let invalid = 0;
    let extra = 0;
    for (const entry of values) {
      const identity = validate(entry);
      if (!identity) {
        invalid++;
      } else if (!seen.has(identity)) {
        seen.add(identity);
        if (accepted.length < limit) accepted.push(entry);
        else extra++;
      }
    }
    if (invalid) warnings.push(`${key}: skipped ${invalid} invalid or unsupported ${invalid === 1 ? 'entry' : 'entries'}.`);
    if (extra) warnings.push(`${key}: only the first ${limit} unique valid entries are shown.`);
    return accepted;
  };
  const option = (key, choices) => {
    const value = config[key];
    if (choices.includes(value)) return value;
    if (value != null) warnings.push(key+' must be '+choices.join(' or ')+'.');
    return choices[0];
  };
  const weather = config.weather_entity;
  const weatherEntity = isEntityId(weather) && domainOf(weather) === 'weather' ? weather : '';
  if (weather != null && weather !== '' && !weatherEntity) warnings.push('weather_entity must be a weather entity.');
  const transition = config.school_lunch_transition;
  const validTransition = typeof transition === 'string' && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(transition);
  if (transition != null && !validTransition) warnings.push('school_lunch_transition must be a time in HH:MM format.');
  const calendars = list('calendars', id => isEntityId(id) && domainOf(id) === 'calendar' && id);
  const pins = Array.isArray(config.pinned_calendars) ? [...new Set(config.pinned_calendars)] : null;
  const maximum = config.calendar_legend_max;
  if (maximum != null && !(Number.isSafeInteger(maximum) && maximum >= 0)) {
    warnings.push('calendar_legend_max must be a nonnegative whole number.');
  }
  return {
    ...config,
    calendars,
    pinned_calendars:pins?.filter(id => calendars.includes(id)),
    calendar_legend_max:Number.isSafeInteger(maximum) && maximum >= 0 ? maximum : 4,
    show_legend:config.show_legend !== false,
    remember_calendar_filters:config.remember_calendar_filters === true,
    daily_briefing:typeof config.daily_briefing === "boolean" ? config.daily_briefing : undefined,
    appearance:normalizeAppearance(config.appearance, warnings),
    temperature_comfort:normalizeComfort(config.temperature_comfort, warnings),
    mealie:normalizeMealie(config.mealie, calendars, warnings),
    recipe_browser:config.recipe_browser === true,
    school_lunch_mode:option('school_lunch_mode', ['automatic','today','next']),
    school_lunch_transition:validTransition ? transition : '15:00',
    school_lunch_day_panel:config.school_lunch_day_panel === true,
    event_assistant_voice:config.event_assistant_voice === true,
    event_assistant_pipeline:typeof config.event_assistant_pipeline === "string" ? config.event_assistant_pipeline.trim() : "",
    profiles:config.profiles === true,
    actions:list('actions', id => isEntityId(id) && Object.hasOwn(ACTIONS,domainOf(id)) && id, MAX_ITEMS),
    widgets:list('widgets', widgetKey, MAX_ITEMS),
    weather_entity:weatherEntity,
    kitchen:config.kitchen === true,
    kitchen_mealie_link:config.kitchen_mealie_link !== false,
    kitchen_school_lunch:config.kitchen === true && config.kitchen_school_lunch === true,
    default_view:option('default_view', ['month','week','month_details', ...(config.kitchen === true ? ['kitchen'] : [])]),
    date_format:option('date_format', ['auto','MM/DD/YYYY','DD/MM/YYYY','YYYY-MM-DD']),
    time_format:[12,24].includes(config.time_format) ? String(config.time_format) : option('time_format', ['auto','12','24']),
    week_height:option('week_height', ['auto','compact','balanced','spacious']),
    week_event_time:option('week_event_time', ['range','start','hidden']),
    week_start:option('week_start', ['monday','sunday']),
    ribbon_default:option('ribbon_default', ['expanded','collapsed']),
    profiles_ribbon_default:option('profiles_ribbon_default', ['expanded','collapsed']),
    widget_layout:option('widget_layout', ['grid','wide'])
  };
}

function widgetKey(entry) {
  const config = widgetConfig(entry);
  if (!config) return null;
  try {
    return JSON.stringify(orderedWidgetValue(config));
  } catch {
    return null;
  }
}

// HA cards may live inside several open shadow roots. Use their position on the
// current view (not the calendar list), so editing calendars doesn't reset filters.
function calendarFilterStorageKey(card) {
  if (!card.isConnected) return null;
  const explicit = card.cardConfig?.calendar_filter_storage_id;
  const position = [];
  if (typeof explicit !== 'string' || !explicit.trim()) {
    for (let node = card; node && node !== card.ownerDocument.body;) {
      const parent = node.parentNode;
      if (!parent) return null;
      const siblings = [...parent.children].filter(child => child.localName === node.localName);
      position.push([node.localName, siblings.indexOf(node)]);
      node = parent.host || node.parentElement;
    }
  }
  return 'family-hub-live:calendar-visibility:v1:' + JSON.stringify([
    card.ownerDocument.defaultView.location.pathname,
    position.length ? position.reverse() : explicit.trim()
  ]);
}

function readCalendarFilter(card, key) {
  if (!key) return null;
  try {
    const value = JSON.parse(card.ownerDocument.defaultView.localStorage.getItem(key));
    return Array.isArray(value?.hidden) ? value : null;
  } catch {
    return null;
  }
}

let cardHelpers;
function getCardHelpers() {
  cardHelpers ??= Promise.resolve().then(() => window.loadCardHelpers()).catch(error => {
    cardHelpers = undefined;
    throw error;
  });
  return cardHelpers;
}

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[character]);
// Calendar dates are wall dates carried in UTC fields, so day arithmetic is independent of the browser zone.
const addDays = (date, count) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + count));
const monthDate = (date, offset = 0, day = 1) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+offset, day));
const dateKey = date => date.toISOString().slice(0, 10);
// Date-only calendar keys are UTC wall dates. Real instants use the HA zone.
function displayDate(host, date, options, timeZone = 'UTC') {
  const pattern = host.config.date_format;
  if (pattern === 'auto' || !options.day) {
    return regionalFormatter(host, {...options,timeZone}).format(date);
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({type,value}) => [type,value]));
  const value = pattern.replace('YYYY',fields.year).replace('MM',fields.month).replace('DD',fields.day);
  if (!options.weekday) return value;
  return regionalFormatter(host,{weekday:options.weekday,timeZone}).format(date) + ' ' + value;
}

function displayTimestamp(host, instant, timeZone, dateStyle = 'short') {
  if (host.config.date_format === 'auto') {
    return regionalFormatter(host, {dateStyle,timeStyle:'short',timeZone}).format(instant);
  }
  const clock = regionalFormatter(host, {hour:'numeric',minute:'2-digit',timeZone});
  return displayDate(host,instant,{day:'numeric'},timeZone) + ', ' + clock.format(instant);
}

function regionalFormatter(host, options) {
  const hass = host.hass;
  const timeFormat = host.config.time_format === 'auto' ? hass?.locale?.time_format : host.config.time_format;
  if (timeFormat === '12' || timeFormat === '24') options.hourCycle = timeFormat === '12' ? 'h12' : 'h23';
  if (timeFormat === 'system') {
    options.hourCycle = new Intl.DateTimeFormat(undefined, {hour:'numeric'}).resolvedOptions().hourCycle;
  }
  for (const language of [hass?.locale?.language, hass?.language, hass?.config?.language]) {
    if (!language) continue;
    try {
      const locale = new Intl.Locale(language.replaceAll('_', '-'));
      const country = hass?.config?.country;
      const regional = !locale.region && /^[a-z]{2}$/i.test(country ?? '')
        ? new Intl.Locale(locale, {region:country}) : locale;
      const supported = Intl.DateTimeFormat.supportedLocalesOf([regional.toString(), locale.toString()]);
      if (supported.length) return new Intl.DateTimeFormat(supported, options);
    } catch {
      // Try the next language if a saved locale is invalid.
    }
  }
  return new Intl.DateTimeFormat(undefined, options);
}

function calendarTime(zone, host) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
    });
  } catch {
    return calendarTime(undefined, host);
  }
  const timeZone = parts.resolvedOptions().timeZone;
  const wallTime = instant => {
    const fields = Object.fromEntries(parts.formatToParts(instant).map(({type,value}) => [type, Number(value)]));
    return Date.UTC(fields.year, fields.month-1, fields.day, fields.hour, fields.minute, fields.second);
  };
  const dayAt = instant => new Date(Math.floor(wallTime(instant)/86400000)*86400000);
  const midnights = new Map();
  const midnight = date => {
    const wall = date.getTime();
    if (midnights.has(wall)) return midnights.get(wall);
    const estimate = 2*wall - wallTime(wall);
    const adjusted = estimate + wall - wallTime(estimate);
    // If a clock change skipped midnight, use the later side of the gap.
    const instant = new Date(adjusted + wall - wallTime(adjusted) === estimate ? Math.max(estimate, adjusted) : adjusted);
    if (midnights.size >= 100) midnights.clear();
    midnights.set(wall, instant);
    return instant;
  };
  const time = regionalFormatter(host, {timeZone,hour:'numeric',minute:'2-digit'});
  const datetime = regionalFormatter(host, {timeZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  return {timeZone,dayAt,midnight,wallTime,weekLabel({start,end,allDay},date,mode) {
    if (mode === 'hidden') return '';
    if (allDay) return '<span class="week-time">All day</span>';
    const before = +dayAt(start) < +date;
    const after = +dayAt(end) > +date;
    const short = before ? 'Continues' : time.format(start) + (after ? ' →' : '');
    let full = short;
    if (mode === 'range' && end > start) {
      if (before && !after) full = 'Until ' + time.format(end);
      else if (!before && !after) {
        // Repeated wall-clock times during a fall-back can collapse to one label.
        full = wallTime(end) <= wallTime(start) || !time.formatRange
          ? time.format(start) + ' – ' + time.format(end) : time.formatRange(start,end);
      }
    }
    if (full === short) return '<span class="week-time">'+escapeText(short)+'</span>';
    return '<span class="week-time"><span class="week-range">'+escapeText(full)+
      '</span><span class="week-start">'+escapeText(short)+'</span></span>';
  },when(start,end,date,allDay) {
    if (allDay) return 'All day';
    const sameDay = +dayAt(start) === +date && +dayAt(end) === +date;
    if (!sameDay && host.config.date_format !== 'auto') {
      return displayTimestamp(host,start,timeZone) + ' – ' + displayTimestamp(host,end,timeZone);
    }
    const format = sameDay ? time : datetime;
    return format.format(start)+' – '+format.format(end);
  }};
}

const daySummaryMarkup = `
  <section class="briefing" aria-label="AI briefing" hidden>
    <div class="detail-header">
      <strong>AI briefing</strong>
      <button type="button" class="action-button briefing-refresh"></button>
    </div>
    <small class="briefing-scope" hidden></small>
    <p class="briefing-text" role="status"></p>
    <div class="briefing-footer">
      <time class="briefing-time" hidden></time>
      <details class="briefing-sources" hidden>
        <summary aria-label="Briefing calendars"></summary>
        <ul></ul>
      </details>
    </div>
  </section>
  <section class="overlaps" aria-label="Potential overlaps" hidden>
    <strong>Potential overlaps</strong>
    <ul></ul>
  </section>`;

const lunchDayMarkup = `
  <section class="lunch-day" aria-label="School lunch" hidden>
    <strong>School lunch</strong><p class="lunch-empty">Menu unavailable for this date.</p>
    <ul class="lunch-items"></ul>
  </section>`;

const tvAntenna = `<svg class="tv-antenna" viewBox="0 0 100 36" aria-hidden="true" focusable="false">
  <path d="M50 33L12 5m38 28L87 5" fill="none" stroke="#9b7950" stroke-width="2" stroke-linecap="round"/>
  <path d="M50 31L13 5m37 26L86 5" fill="none" stroke="#dfc697" stroke-width="1"/>
  <circle cx="12" cy="5" r="3" fill="#c1a06b"/>
  <circle cx="87" cy="5" r="3" fill="#c1a06b"/>
  <path d="M39 36a11 8 0 0 1 22 0Z" fill="#a38253"/>
</svg>`;

const christmasHolly = `<svg class="christmas-holly" viewBox="0 0 54 18" aria-hidden="true" focusable="false">
  <path d="M29 12C22 4 15 2 5 3c3 2 4 4 2 6 4-1 7 0 7 3 5-1 10 0 15 0Z" fill="#38604d"/>
  <path d="M24 12C32 5 39 2 50 4c-4 2-4 4-2 6-5-1-7 0-8 3-5-2-10-1-16-1Z" fill="#597857"/>
  <path d="M11 6l16 6L44 7" fill="none" stroke="#99a67a" stroke-width=".8"/>
  <g fill="#a64840"><circle cx="23" cy="11" r="3"/><circle cx="30" cy="10" r="3"/><circle cx="27" cy="15" r="2.8"/></g>
</svg>`;

const markup = ({frame, seasonal_accent:accent}) => {
  const decorated = frame !== 'off' || accent !== 'off';
  return `<style>
:host{font-family:system-ui,sans-serif;color:#223047;background:#f1f4f8}
*{box-sizing:border-box}main{width:100%;padding:clamp(6px,1vw,14px);container-type:inline-size}
header{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
small,.muted{color:#627083}.notice{padding:10px 14px;background:#e6f3ff;border-radius:9px;margin:14px 0}
.layout{display:grid;gap:14px;margin-top:16px}
.quick-actions{background:white;border:1px solid #dce2e9;border-radius:12px}
.quick-header{display:flex;align-items:center;gap:8px;padding:0 10px}
.quick-header:has(#quick-toggle[aria-expanded="false"]){cursor:pointer}
.quick-header button{min-height:44px;border:0;background:transparent;color:inherit}
#quick-toggle{flex:none;text-align:left;font-weight:600}
#quick-toggle[aria-expanded="true"],#quick-toggle:has(+ .quick-previews[hidden]){flex:1}
.quick-previews{display:flex;gap:4px;min-width:0;overflow-x:auto}
.quick-previews[hidden]{display:none}
.quick-preview{display:flex;align-items:center;gap:6px;padding:0 8px;white-space:nowrap;font:inherit;cursor:pointer}
.quick-preview ha-icon{flex:none;--mdc-icon-size:20px}
.quick-header button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
#profiles {margin-bottom:8px}
#profiles-toggle {flex:none;min-width:0;text-align:left;font-weight:600;cursor:pointer}
#profiles-toggle[aria-expanded=true] {flex:1}
#profiles-toggle::after {margin-left:8px}
#profile-previews {display:flex;min-width:0;overflow-x:auto}
#profile-previews[hidden] {display:none}
#profile-previews button {display:inline-flex;align-items:center;gap:4px;padding:0 6px;white-space:nowrap;cursor:pointer}
.profile-identity {
  --profile-identity-size:34px;
  display:inline-grid;place-items:center;flex:none;overflow:hidden;vertical-align:middle;
  width:var(--profile-identity-size);height:var(--profile-identity-size);border-radius:6px;
}
.profile-identity:has(ha-icon) {
  background:color-mix(in srgb,var(--profile-color) 25%,var(--fh-surface));
}
.profile-identity ha-icon {--mdc-icon-size:18px}
[data-action=profile] .profile-identity {--profile-identity-size:22px}
[data-action=profile] .block-avatar {zoom:.647}
#profile-buttons [data-action=profile] {padding:6px 9px;flex-wrap:wrap;overflow-wrap:anywhere}
#profile-buttons [data-action=profile]:focus-visible,.profile-nav button:focus-visible {
  outline:2px solid currentColor;outline-offset:-2px;
}
.profile-balance {font-size:.8em;color:var(--secondary-text-color,inherit);white-space:nowrap}
#profiles-toggle::after {content:'⌃';float:right}
#profiles-toggle[aria-expanded=false]::after {content:'⌄'}
#profile-buttons[hidden] {display:none}
#profile-buttons button,.profile-nav button {display:inline-flex;align-items:center;gap:6px;min-height:44px}
#profile-dialog {width:min(620px,calc(100% - 24px));max-height:calc(100dvh - 24px);overflow:auto}
#profile-dialog h3 {margin:0}
#profile-dialog .action-button {min-height:44px}
#profile-notice:empty {display:none}
.profile-list {display:grid;gap:8px;list-style:none;padding:0}
.profile-row {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;border:1px solid var(--fh-border);border-radius:8px;padding:10px;overflow-wrap:anywhere}
.profile-row p {margin:4px 0}
.profile-row ha-icon {vertical-align:middle;--mdc-icon-size:20px}
.profile-nav {display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
.chore-quest {background:#252831;color:#f6f7fb;border-top:4px solid var(--profile-color);border-radius:8px;padding:12px}
.chore-quest .profile-row {background:#30343f;border-color:#555c69}
.chore-quest .action-button {background:color-mix(in srgb,var(--profile-color) 65%,white);color:#202631}
.chore-quest .action-button[aria-pressed=false] {background:#30343f;color:#fff}
.reward-shortfall {color:#ffafac;font-weight:650}
#profile-body details {margin:6px 0}
#profile-body summary {cursor:pointer;padding:5px 0}
.profile-form {display:grid;gap:8px;border:1px solid var(--fh-border);border-radius:8px;padding:10px;margin:8px 0}
.profile-form label {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.profile-form :is(input,select,textarea) {max-width:100%;font:inherit}
.profile-settings {display:grid;gap:12px}
.profile-fields {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px}
.profile-settings .profile-fields label {display:grid;align-content:start;gap:5px;min-width:0}
.profile-settings :is(input:not([type=checkbox]),select) {
  box-sizing:border-box;width:100%;min-height:44px;padding:8px;border:1px solid var(--fh-border);
  border-radius:6px;background:var(--fh-surface);color:inherit
}
.profile-settings input[type=color] {padding:4px;cursor:pointer}
.profile-avatar-fields:not([hidden]) {display:contents}
.profile-settings > .action-button {justify-self:start}
.profile-settings label:has(input[type=checkbox]) {min-height:44px}
#profile-body .profile-settings details {margin:0;padding-block-start:4px;border-top:1px solid var(--fh-border)}
#profile-body .profile-entry {padding:4px 8px;border-block-end:1px solid var(--fh-border)}
#profile-body .profile-entry > summary {min-height:44px;box-sizing:border-box;overflow-wrap:anywhere}
.profile-entry .profile-identity {margin-inline:4px 6px}
.profile-role {margin-inline-start:6px;font-size:.875em;color:var(--secondary-text-color,inherit)}
@container (max-width:410px) {.profile-row {grid-template-columns:minmax(0,1fr)}.profile-row .action-button {justify-self:start}}
.block-avatar {
  --hair:#403027;--skin:#e3af84;
  position:relative;display:inline-block;flex:none;width:34px;height:34px;overflow:hidden;
  background:color-mix(in srgb,var(--profile-color) 54%,var(--fh-surface));border-radius:8px;
  vertical-align:middle;
}
.block-avatar[data-avatar=mom] {--hair:#5d342d;--skin:#dca27c}
.block-avatar[data-avatar=girl] {--hair:#36252e;--skin:#b77c55}
.block-avatar[data-avatar=boy] {--hair:#4c3223;--skin:#edb98f}
.avatar-head {
  position:absolute;z-index:1;top:6px;left:9px;width:16px;height:16px;border-radius:2px;
  background:linear-gradient(to right,transparent 80%,#0002 80%),var(--skin);
  box-shadow:0 -3px var(--hair),0 1px #0002;
}
.avatar-head::before {
  content:"";position:absolute;top:6px;left:4px;width:2px;height:3px;background:#28222a;
  box-shadow:6px 0 #28222a;
}
.avatar-head::after {
  content:"";position:absolute;top:11px;left:6px;width:5px;height:2px;
  border-radius:0 0 3px 3px;background:#743c36;
}
[data-avatar=mom] .avatar-head {box-shadow:-3px 2px var(--hair),3px 2px var(--hair),0 -3px var(--hair)}
[data-avatar=girl] .avatar-head {box-shadow:-4px 4px var(--hair),4px 4px var(--hair),0 -3px var(--hair)}
[data-avatar=boy] .avatar-head {border-top:3px solid var(--hair);box-sizing:border-box}
[data-avatar=dad] .avatar-head::after {box-shadow:0 1px 0 1px var(--hair)}
.avatar-shirt {
  position:absolute;top:23px;left:10px;width:14px;height:11px;border-radius:2px 2px 0 0;background:var(--profile-color);
  box-shadow:-5px 2px color-mix(in srgb,var(--profile-color) 80%,#233041),5px 2px color-mix(in srgb,var(--profile-color) 80%,#233041);
}
.profile-coins {display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-variant-numeric:tabular-nums}
.profile-coins i {
  position:relative;display:inline-block;width:15px;height:15px;flex:none;background:#e4bb54;
  clip-path:polygon(25% 0,75% 0,100% 25%,100% 75%,75% 100%,25% 100%,0 75%,0 25%);
}
.profile-coins i::after {
  content:"";position:absolute;inset:5px;background:#6b4b12;transform:rotate(20deg);
}

.widget-grid{display:grid;gap:12px}
.widget-grid{grid-template-columns:minmax(0,1fr)}
.widget-grid[data-count="2"],.widget-grid[data-count="4"]{grid-template-columns:repeat(2,minmax(0,1fr))}
.widget-grid[data-count="3"]{grid-template-columns:repeat(3,minmax(0,1fr))}
.widget-slot{min-width:0}
.widget-status{margin:0;padding:10px;border:1px solid var(--fh-border);border-radius:9px;overflow-wrap:anywhere}
.household-widget{border:1px solid var(--fh-border);border-radius:10px;padding:12px;background:var(--fh-surface);min-height:100px;overflow-wrap:anywhere}
.household-widget h4{margin:0 0 8px;font-size:.95rem}.household-widget strong{display:block;margin:4px 0;font-size:1.12rem}
.household-widget p{margin:5px 0}.household-widget small{color:var(--secondary-text-color,#627083)}
.household-widget .meal-recipe{margin-top:8px}
.lunch-day{margin-block-start:12px;padding:8px;border:1px solid var(--fh-border);border-radius:8px}
.lunch-day p,.lunch-items{margin-block:4px 0;overflow-wrap:anywhere}
#school-lunch-menu{box-sizing:border-box;width:min(36rem,calc(100% - 28px));max-height:85dvh}
#school-lunch-menu h3{margin-block:12px 4px}
.lunch-dates{display:flex;flex-wrap:wrap;gap:6px}
.lunch-dates button,.lunch-widget button,#school-lunch-menu button{min-height:44px;min-width:44px}
.lunch-dates [aria-pressed="true"]{box-shadow:inset 0 0 0 2px var(--primary-color,#3675ad)}
.action-grid{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;padding:8px;border-top:1px solid #dce2e9}
#quick-controls{align-items:stretch}
.quick-control{display:flex;align-items:center;gap:8px;min-width:0;max-width:min(100%,24rem);min-height:62px;padding:8px;border:1px solid #cbd5e1;border-radius:9px;background:#f4f7fb;text-align:left;color:inherit}
.quick-control[aria-pressed="true"]{background:#fff1bf}
.quick-control small,.device strong{display:block}
.quick-climate{flex-wrap:wrap;column-gap:12px;max-width:100%}
.quick-climate-heading{display:flex;max-width:100%;align-items:center;gap:8px;min-height:44px;min-width:0;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.quick-climate-heading:hover strong{text-decoration:underline}
.quick-climate-heading:disabled{cursor:default}
.quick-climate-steppers{display:flex;flex-wrap:wrap;gap:4px 8px;max-width:100%}
.quick-climate-setpoint{display:grid;grid-template-columns:44px minmax(4rem,max-content) 44px;align-items:center;gap:4px;text-align:center}
.quick-climate-value{font-variant-numeric:tabular-nums;font-weight:700}
.quick-climate-value small{font-weight:400;line-height:1}
.quick-climate [role="status"]{flex-basis:100%}
.quick-climate [hidden]{display:none}
.quick-climate-setpoint button{width:44px;height:44px;padding:0;border:1px solid var(--fh-border);border-radius:6px;background:var(--fh-surface);color:inherit;font:inherit;font-size:1.25rem;touch-action:manipulation}
.quick-climate-setpoint button:disabled{opacity:.5}
.toolbar-top{display:flex;align-items:center;justify-content:flex-end;margin:14px 0 8px}
.settings-button,.action-button{border:1px solid #cbd5e1;border-radius:9px;background:white;padding:10px 14px;min-height:44px}
.settings-button{display:flex;align-items:center;gap:8px}
.settings{background:white;border:1px solid #cbd5e1;border-radius:12px;padding:18px;margin:12px 0}
.settings[hidden],.device[hidden],.side[hidden],.action-grid[hidden],.quick-control[hidden]{display:none!important}
.settings-head{display:flex;align-items:center;justify-content:space-between}
.settings-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
.settings fieldset{border:1px solid #dbe2ea;border-radius:9px;padding:14px}
.settings label{display:flex;align-items:center;gap:8px;margin:10px 0}
.settings select{max-width:100%;padding:8px;border-radius:6px}
.settings .helper{font-size:.85rem;color:#627083}

.calendar,.side{background:white;border-radius:12px;padding:clamp(8px,1cqi,14px);box-shadow:0 1px 4px #0001}
.days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:7px}
.day{border:1px solid #dce2e9;border-radius:9px;min-height:180px;padding:8px;overflow-wrap:anywhere}
.day,.month-day{box-shadow:0 2px 4px #22304714,0 1px 1px #2230470a}
.day[aria-current="date"]{outline:2px solid var(--primary-color,#4a90e2);outline-offset:-2px;background:color-mix(in srgb,var(--primary-color,#4a90e2) 9%,var(--fh-surface))}
.day[aria-current="date"] .day-heading{font-weight:800;text-decoration:underline;text-underline-offset:3px}
.day-heading{display:block;width:100%;min-height:44px;margin-bottom:4px;border:0;border-radius:6px;background:transparent;color:inherit;font-weight:700;text-align:center}
.day-heading:hover,.day-heading:focus-visible{background:#eaf1fa}
#week-day-details{width:min(540px,calc(100% - 32px));max-height:calc(100dvh - 32px);overflow-y:auto;overscroll-behavior:contain}
.day.has-weather{--forecast-width:44px;display:grid;grid-template-columns:var(--forecast-width) minmax(0,1fr) var(--forecast-width);grid-template-rows:auto 1fr;align-items:start}
.day.has-weather .day-heading{grid-area:1 / 2}
.day.has-weather .weather{grid-area:1 / 1 / 3}
.day.has-weather .events{grid-area:2 / 2 / 3 / -1;margin-inline-start:6px}
.events{text-align:left}
.days.bounded .events{display:flex;flex-direction:column;gap:6px;min-width:0}
.days.bounded .event{margin:0;flex:none}
.days.bounded .event[hidden],.week-more[hidden]{display:none}
.week-more{min-height:44px;min-width:0;padding:2px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;font-weight:600;overflow-wrap:anywhere}
.week-more:hover,.week-more:focus-visible{background:var(--fh-forecast-surface);text-decoration:underline}
.events .event{padding-inline:4px;container-type:inline-size}
.week-time{display:block;font-size:.78rem;line-height:1.3;font-weight:600;margin-bottom:2px}
.week-start{display:none}
@container (max-width:9rem){
  .week-range{display:none}
  .week-start{display:inline}
}
.weather{display:grid;justify-items:center;gap:3px;font-size:.75rem;font-variant-numeric:tabular-nums}
.forecast-icon{display:block;inline-size:32px;block-size:32px;object-fit:contain}
.weather-button{display:grid;place-items:center;border:0;background:transparent;padding:0;width:var(--forecast-width);height:44px;font-size:1.25rem}
.range{position:relative;width:6px;height:42px;border-radius:4px;background:linear-gradient(to top,#3b82f6,#ef4444)}
.day .range{height:90px}
.weather.horizontal{display:grid;justify-items:stretch;gap:8px;margin:10px 0 8px;padding:10px 12px;border-radius:8px;background:var(--fh-forecast-surface);font-size:.9rem}
.precip{display:flex;align-items:center;gap:4px;color:inherit;line-height:1.25}
.precip i{width:5px;height:24px;border-radius:4px;background:linear-gradient(to top,var(--primary-color,#4a90e2) var(--chance),var(--fh-border) var(--chance))}
.day .precip{flex-direction:column;gap:2px;max-width:44px;font-size:11px}
.precip-chance{display:flex;align-items:center;gap:3px}
.weather.horizontal .precip{flex-wrap:wrap;gap:8px}
.forecast-condition{display:flex;align-items:center;gap:8px;font-weight:600}
.forecast-condition .forecast-icon{inline-size:40px;block-size:40px;flex:none}
.forecast-temperatures{display:flex;align-items:center;gap:8px;font-weight:600}
.weather.horizontal .range{flex:1;min-width:12px;height:8px;background:linear-gradient(to right,#3b82f6,#ef4444)}
.weather.horizontal .wide-range{background:linear-gradient(to right,#3b82f6,#facc15,#ef4444)}
.weather.horizontal .current{top:50%;left:calc(100% - var(--position))}
#day-weather:empty{display:none}
.range.wide-range{background:linear-gradient(to top,#3b82f6,#facc15,#ef4444)}
.current[hidden]{display:none}
.quick-control ha-icon{flex:none;--mdc-icon-size:24px}
.current{position:absolute;top:var(--position);left:50%;width:9px;height:9px;transform:translate(-50%,-50%);border:1px solid #304459;border-radius:50%;background:white}
.calendar-header,.period-header,.detail-header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.period-header h3,.detail-header h3{margin:0}
.calendar-header{margin-bottom:8px}
#calendar-permissions{box-sizing:border-box;width:min(34rem,calc(100% - 24px))}
#calendar-permissions fieldset{min-inline-size:0;margin:12px 0}
#calendar-permissions select{max-inline-size:100%;min-block-size:44px}
#calendar-permissions nav{display:flex;flex-wrap:wrap;gap:6px;margin-block-end:16px}
#calendar-permissions nav [aria-pressed=true]{background:var(--fh-tint)}
#calendar-permissions fieldset[hidden],#calendar-permissions section[hidden]{display:none}
#calendar-permissions [data-calendars] label{padding-block:6px}
#calendar-permissions [data-calendars] label{display:block;overflow-wrap:anywhere}
.view-toggle{display:flex;gap:4px;margin-inline-start:auto}
.view-toggle [aria-pressed="true"],.month-day[aria-expanded="true"]{background:#dceafb}
#calendar-permissions-open{min-width:48px;min-height:48px;padding:8px}
#calendar-permissions-open svg{width:28px;height:28px;display:block;margin:auto;fill:currentColor}
.period-header{margin-bottom:10px}.period-navigation{display:flex;gap:6px;flex-wrap:wrap}
.month-content{display:grid;gap:12px}
.month-content.has-details{grid-template-columns:minmax(0,1fr) minmax(220px,32%)}
.month-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.weekday{text-align:center;font-size:.75rem}
.month-day{display:grid;align-content:start;gap:3px;min-width:0;min-height:calc(66px + var(--current-week-extra,0px));text-align:left;border:1px solid #dce2e9;border-radius:7px;background:white;padding:5px;color:inherit}
.month-content:not(.has-details) .month-day{min-height:calc(clamp(64px,9dvh,112px) + var(--current-week-extra,0px))}
.day-details{display:flex;flex-direction:column;min-height:0;contain:size}
.day-details[hidden]{display:none}
#day-scroll{min-height:0;overflow-y:auto;overscroll-behavior:contain}
.briefing,.overlaps{padding:8px;margin-bottom:8px;border:1px solid var(--divider-color,#c8d0d9);border-radius:8px}
.briefing[hidden],.overlaps[hidden]{display:none}
.briefing-text{margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.briefing-footer{display:flex;align-items:center;flex-wrap:wrap;gap:0 8px;overflow-wrap:anywhere}
.briefing-sources{min-width:0;max-width:100%}
.briefing-sources[open]{flex-basis:100%}
.briefing-sources summary{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-height:44px;min-width:44px;cursor:pointer}
.briefing-sources summary::after{content:"▾";font-size:.8rem}
.briefing-sources[open] summary::after{content:"▴"}
.briefing-sources ul{list-style:none;margin:0;padding:0;font-size:.85rem}
.briefing-dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--source-color);box-shadow:0 0 0 1px #8886}
.briefing-time{font-size:.8rem;color:var(--secondary-text-color,#526273)}
.overlaps ul{margin:4px 0;padding-inline-start:1.25em;overflow-wrap:anywhere}
.day-event{margin:6px 0;padding:10px}
.day-event p{margin:4px 0;overflow-wrap:anywhere}
.meal-recipe{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px}
.meal-recipe-copy{flex:1 1 160px;min-width:0}
.day-event .meal-recipe-description{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;white-space:normal}
.meal-recipe img{inline-size:112px;block-size:84px;max-inline-size:100%;border-radius:6px;object-fit:cover}
.meal-recipe a{color:var(--link-text-color,var(--primary-text-color,inherit));font-weight:600;padding-block:8px}
.meal-recipe:empty{display:none}
.meal-recipe button,#recipe-details button,#recipe-browser button,#open-recipe-browser{min-height:44px}
#recipe-browser{inline-size:min(36rem,calc(100% - 32px));max-block-size:85dvh}
#recipe-browser form,#recipe-browser nav{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
#recipe-browser nav[hidden],#open-recipe-browser[hidden]{display:none}
#recipe-browser input{min-height:44px;max-inline-size:100%;box-sizing:border-box;font:inherit}
#recipe-browser ul{list-style:none;padding:0}
#recipe-browser li button{text-align:start;overflow-wrap:anywhere}
#pet-care-history{inline-size:min(36rem,calc(100% - 32px));height:min(32rem,75dvh);overflow:auto}
#pet-care-history label{display:block}
#recipe-details{box-sizing:border-box;inline-size:min(36rem,calc(100% - 32px));max-block-size:85dvh;overflow:auto}
#recipe-details .detail-header{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start}
#recipe-title{margin:0;overflow-wrap:anywhere}
#recipe-details .detail-header button{min-inline-size:44px;grid-column:2;grid-row:1}
#recipe-details li{margin-block:6px;white-space:pre-line;overflow-wrap:anywhere}
.recipe-time{display:block;margin-block:4px}
.dinner-entry + .dinner-entry{margin-top:8px}
.event-meta{display:flex;align-items:baseline;gap:6px}
.event-icon{flex:0 0 1.2em;text-align:center}
.day-event details{margin-top:6px}
.day-event summary{cursor:pointer;min-height:32px}
.day-event summary .description-preview{margin-inline-start:1.2em;color:#4a596b}
.day-event .description-full{margin-inline-start:1.2em}
.description-preview{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.day-event details[open] .description-preview{display:none}
.settings-list{list-style:none;padding:0}
.settings-list li{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}

.month-day.is-current-week{--current-week-extra:6px}
.month-day .event{padding:3px;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.72rem}
.month-day-top{display:flex;justify-content:space-between;align-items:center;gap:1px;width:100%;min-width:0}
.month-day-top .forecast-icon{inline-size:clamp(14px,4cqi,24px);block-size:clamp(14px,4cqi,24px);flex:none}
.month-day[aria-current="date"] .month-date{background:var(--primary-color,#4a90e2);color:var(--text-primary-color,#fff);border-radius:6px;padding-inline:2px;font-weight:700}
.day-details{border:1px solid #dce2e9;border-radius:9px;padding:10px;align-self:stretch}
.detail-header h3{font-size:1rem}
dialog{width:min(380px,calc(100% - 32px));border:1px solid #cbd5e1;border-radius:12px;padding:22px;color:inherit}
dialog::backdrop{background:#22304770}
@container (max-width:760px){
  .month-content.has-details{grid-template-columns:minmax(0,1fr)}
  .day-details{contain:none;max-height:360px}
  .month-grid{gap:3px}
  .month-day,.month-content:not(.has-details) .month-day{min-height:calc(52px + var(--current-week-extra,0px));padding:4px}
  .month-day .event{font-size:0;min-height:4px;padding:0}
  .month-day small{font-size:.65rem}
}
#month-grid[data-layout="compact"]{grid-template-rows:auto;grid-auto-rows:clamp(60px,6dvh,62px)}
#month-grid[data-layout="adaptive"]{height:clamp(calc(var(--weeks) * 84px),56dvh,calc(var(--weeks) * 128px))}
#month-grid[data-layout] .month-day{min-height:0;grid-template-rows:auto minmax(0,1fr);padding:4px}
#month-grid[data-layout="compact"] .month-day{padding-block:2px;gap:2px}
#month-grid[data-layout="compact"] .forecast-icon{inline-size:18px;block-size:18px}
.month-events{display:grid;align-content:start;gap:2px;overflow:hidden}
.month-events .event{box-sizing:border-box;height:1rem;line-height:1rem;padding:0 3px}
.month-events small{height:.875rem;line-height:.875rem;white-space:nowrap}
.month-events [hidden]{display:none}
@container (max-width:760px){
  #month-grid[data-layout="compact"]{grid-auto-rows:48px}
  #month-grid[data-layout] .month-day{padding:2px}
  #month-grid[data-layout] .month-day-top .forecast-icon{inline-size:min(45%,18px);block-size:auto}
  .month-events .event{height:4px;padding:0}
  .month-events small{font-size:min(.65rem,2.5cqi)}
}
.event{display:block;background:#dceafb;border-radius:6px;padding:7px;margin:6px 0;font-size:.85rem}
.event.alt{background:#e8f4dc}.event.third{background:#fae8dd}
.side h3{margin-top:0}.device{padding:12px;border:1px solid #e2e6eb;border-radius:9px;margin:10px 0}
button{font:inherit;cursor:pointer}.device button{border:0;border-radius:8px;background:#e4ebf6;padding:8px 12px}
@container (max-width:1050px){.days{grid-template-columns:repeat(4,minmax(0,1fr))}}
@container (max-width:680px){.days{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:460px){.days{grid-template-columns:minmax(0,1fr)}.day{min-height:120px}}

#assistant-dialog{width:min(36rem,calc(100% - 36px));box-sizing:border-box}
#assistant-dialog label{display:grid;gap:5px;margin-block:12px}
#assistant-dialog textarea,#assistant-dialog select{font:inherit;padding:8px;min-width:0}
#assistant-dialog [hidden]{display:none!important}
#assistant-voice{display:flex;align-items:center;gap:8px;margin-block:8px;flex-wrap:wrap}
#assistant-mic{min-height:44px;display:inline-flex;align-items:center;gap:6px}
#assistant-mic[aria-pressed="true"]{color:var(--error-color,#b91c1c)}
#assistant-preview{white-space:pre-wrap;overflow-wrap:anywhere;margin-block:12px}
.assistant-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
#calendar-status:empty{display:none} button:disabled{cursor:default;opacity:.55}

:host {
  display:block;
  color:var(--primary-text-color,#223047);
  background:transparent;
  --fh-surface:var(--ha-card-background,var(--card-background-color,#fff));
  --fh-forecast-surface:color-mix(in srgb,var(--secondary-background-color,var(--fh-border)) 65%,var(--fh-surface));
  --fh-border:var(--divider-color,#dce2e9);
  --fh-tint:color-mix(in srgb,var(--primary-color,#4a90e2) 18%,var(--fh-surface));
}
.quick-actions,.calendar,.side,.month-day,.action-button,dialog {
  background:var(--fh-surface);color:inherit;
}
.quick-actions,.month-day,.day,.day-details,.device,.quick-control,.action-button,.action-grid,dialog {
  border-color:var(--fh-border);
}
small,.muted,.day-event summary .description-preview {color:var(--secondary-text-color,#627083)}
.quick-control {background:color-mix(in srgb,currentColor 5%,var(--fh-surface));overflow-wrap:anywhere}
.quick-control[aria-pressed="true"],.view-toggle [aria-pressed="true"],
.month-day[aria-expanded="true"],.day-heading:hover,.day-heading:focus-visible {background:var(--fh-tint)}
.quick-control[data-custom-fill] {
  background:color-mix(in srgb,var(--action-fill) 28%,var(--fh-surface));
}
.month-day[aria-expanded="true"] {border-color:var(--primary-color,#4a90e2)}
.event,.event.alt,.event.third {
  background:color-mix(in srgb,var(--event-color,#4a90e2) 20%,var(--fh-surface));
  border-inline-start:3px solid var(--event-color,#4a90e2);
}
.calendar-legend {display:flex;flex:1 1 0;contain:inline-size;gap:6px;padding:0;margin:0;min-inline-size:min(120px,100%);list-style:none;font-size:.85rem}
.calendar-legend[hidden],#kitchen-view[hidden],#kitchen [hidden]{display:none}
#layout.kitchen-hide-mealie .meal-recipe a{display:none}
.calendar-header.kitchen-active{justify-content:flex-end}
.kitchen-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-block-end:12px}
.kitchen-header h3,.kitchen-grid h4{margin:0}
.kitchen-header a{display:inline-flex;align-items:center;min-height:44px}
.kitchen-grid{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:12px}
.kitchen-grid[data-lunch-only]{grid-template-columns:minmax(0,1fr)}
.kitchen-grid section{border:1px solid var(--divider-color,#cbd5e1);border-radius:10px;padding:12px;overflow-wrap:anywhere}
.kitchen-grid section + section{margin-block-start:12px}
.kitchen-grid ul{padding-inline-start:1.25em;margin-block-end:0}
.kitchen-grid li + li{margin-block-start:8px}
#kitchen-dinner article{margin-block:12px}
#kitchen-dinner article > strong{font-size:1.2rem}
#kitchen-dinner .meal-recipe{flex-wrap:wrap}
#kitchen-dinner .meal-recipe img{width:min(100%,320px);height:auto;aspect-ratio:16/10;object-fit:cover}
@media(max-width:650px){.kitchen-grid{grid-template-columns:minmax(0,1fr)}}
.calendar-legend > li {flex:none}
.calendar-legend > li[hidden],#other-calendar-list label[hidden] {display:none}
#other-calendars-button .legend-label{background:var(--fh-tint);color:inherit;font-variant-numeric:tabular-nums}
#other-calendars {box-sizing:border-box;width:min(380px,calc(100% - 24px));max-height:calc(100dvh - 24px);overflow:hidden}
#other-calendars[open] {display:grid;grid-template-rows:auto auto minmax(0,1fr) auto}
#other-calendars h2 {margin:0 0 8px;font-size:1.15rem}
#other-calendars .calendar-filter-actions {display:flex;flex-wrap:wrap;gap:8px}
#other-calendars .action-button {min-height:44px;padding-inline:12px}
#other-calendar-list {margin-block:8px;overflow-y:auto;overscroll-behavior:contain}
#other-calendar-list label {display:flex;align-items:center;gap:10px;min-height:44px;overflow-wrap:anywhere}
#other-calendar-list input {margin:0;width:20px;height:20px;flex:none}
#other-calendar-list .calendar-swatch {width:12px;height:12px;border-radius:4px;background:var(--event-color);flex:none}

.calendar-legend button{display:flex;align-items:center;border:0;border-radius:6px;padding:0 2px;min-height:44px;min-width:44px;background:transparent;text-align:start}
.calendar-legend .legend-label{border-radius:6px;padding:3px 5px;background:var(--event-color);color:var(--legend-ink);font-size:.72rem;font-weight:650;white-space:nowrap}
.calendar-legend button[data-isolated] .legend-label{outline:2px solid var(--event-color);outline-offset:2px}
.calendar-legend button[data-inactive] .legend-label{opacity:.5}
.calendar-legend button:focus-visible{outline:3px solid var(--primary-color,#4a90e2);outline-offset:-2px}
.event.is-past{opacity:.55}
@container (max-width:720px) {.widget-grid[data-count="3"]{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:480px) {.widget-grid[data-count]{grid-template-columns:minmax(0,1fr)}}
.widget-grid.wide[data-count]{grid-template-columns:minmax(0,1fr)}
/* The bezel uses the card width. The existing calendar adapts to the space inside it. */
.calendar-surround {
  position:relative;
  min-inline-size:0;
  container-type:inline-size;
  --rim:clamp(4px,1.1cqi,16px);
}
.calendar-surround > svg {position:absolute;display:block;pointer-events:none}
.calendar-surround[data-frame="retro_tv"] {
  --antenna-height:clamp(18px,3.2cqi,36px);
  margin-block-start:var(--antenna-height);
  padding:var(--rim);
  border:1px solid #4c3025;
  border-radius:clamp(12px,2cqi,25px);
  background:
    repeating-linear-gradient(2deg,#341a101c 0 1px,transparent 2px 5px,#e8af741a 6px,transparent 8px 11px),
    linear-gradient(112deg,#67402e,#986344 35%,#784b34 67%,#563527);
  box-shadow:inset 0 1px #cc97676e,0 2px 4px #0003;
}
.calendar-surround[data-frame="retro_tv"] > .calendar {
  border:clamp(2px,.45cqi,6px) solid #eee0c1;
  box-shadow:0 0 0 1px #bb9964;
}
.tv-antenna {
  inset-block-end:100%;
  inset-inline:0;
  margin-inline:auto;
  block-size:var(--antenna-height);
}
.calendar-surround[data-seasonal-accent="christmas_retro"] {
  --accent-rail:clamp(12px,1.8cqi,22px);
  padding-block-start:var(--accent-rail);
}
.calendar-surround[data-frame="off"][data-seasonal-accent="christmas_retro"] {
  border:1px solid #54735f;
  border-radius:13px;
}
.christmas-holly {
  inset-block-start:1px;
  inset-inline-start:max(10px,var(--rim));
  block-size:calc(var(--accent-rail) - 2px);
}
.christmas-holly + .christmas-holly {
  inset-inline-start:auto;
  inset-inline-end:max(10px,var(--rim));
  transform:scaleX(-1);
}
@container (max-width:380px) {
  .calendar-surround .month-day-top .forecast-icon {inline-size:12px;block-size:12px}
}
</style><main><p id="config-status" class="muted" role="status" hidden></p><section class="quick-actions" aria-label="Profiles" id="profiles" hidden>
  <div class="quick-header"><button type="button" id="profiles-toggle" aria-label="Profiles" aria-expanded="true" aria-controls="profile-buttons">Profiles</button><div id="profile-previews" hidden></div></div>
  <div class="action-grid" id="profile-buttons" aria-live="polite"></div>
  <dialog id="profile-dialog" aria-labelledby="profile-dialog-title">
    <header><h3 id="profile-dialog-title">Family Tasks</h3><form method="dialog"><button class="action-button" aria-label="Close Family Tasks">×</button></form></header>
    <p id="profile-notice" role="status" aria-live="polite"></p><div id="profile-body"></div>
  </dialog>
</section><section class="quick-actions" aria-label="Quick Actions" id="quick-actions">
  <div class="quick-header">
    <button type="button" id="quick-toggle" aria-controls="quick-controls" aria-expanded="true">Quick Actions</button>
    <div class="quick-previews" id="quick-previews" hidden></div>
  </div>
  <div class="action-grid" id="quick-controls"></div></section>
<div class="layout" id="layout">
${decorated ? `<div class="calendar-surround" data-frame="${frame}" data-seasonal-accent="${accent}">
  ${frame === 'retro_tv' ? tvAntenna : ''}
  ${accent === 'christmas_retro' ? christmasHolly.repeat(2) : ''}` : ''}
<section class="calendar" aria-label="Family calendar">
<div class="calendar-header">
  <ul class="calendar-legend" id="calendar-legend" aria-label="Filter by calendar"></ul>
  <button class="action-button" id="calendar-permissions-open" type="button" aria-label="Settings" title="Settings" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M19.43 12.98a7.8 7.8 0 0 0 0-1.96l2.11-1.64-2-3.46-2.49 1a7.5 7.5 0 0 0-1.7-.98L15 3.27h-4l-.38 2.67a7.5 7.5 0 0 0-1.7.98l-2.49-1-2 3.46 2.11 1.64a7.8 7.8 0 0 0 0 1.96l-2.11 1.64 2 3.46 2.49-1c.52.4 1.09.73 1.7.98l.38 2.67h4l.35-2.67a7.5 7.5 0 0 0 1.7-.98l2.49 1 2-3.46zM13 15.3a3.3 3.3 0 1 1 0-6.6 3.3 3.3 0 0 1 0 6.6z"/></svg></button>
  <dialog id="calendar-permissions" aria-labelledby="calendar-permissions-title">
    <h3 id="calendar-permissions-title">Family Hub Settings</h3>
    <nav aria-label="Settings categories">
      <button class="action-button" type="button" data-category="calendars" aria-controls="settings-calendars" aria-pressed="true">Calendars</button>
      <button class="action-button" type="button" data-category="ai" aria-controls="settings-ai" aria-pressed="false">AI &amp; Dictation</button>
      <button class="action-button" type="button" data-category="profiles" aria-controls="settings-profiles" aria-pressed="false">Profiles</button>
    </nav>
    <section data-account>
      <label>Home Assistant account <select disabled></select></label>
      <p>On a shared display, calendar access follows the account signed in to Home Assistant.</p>
    </section>
    <fieldset id="settings-calendars" disabled><legend>Calendar access</legend>
      <p><label><input type="checkbox" name="create"> Create Live calendar events</label></p>
      <label><input type="checkbox" name="inherit"> Use all calendars configured for Assistant</label>
      <div data-calendars></div>
      <p><label><input type="checkbox" name="edit"> Edit/move calendar events in Family Hub</label></p>
      <small>The older calendar card also uses Edit/move for creation. Live uses the separate create control above.</small>
    </fieldset>
    <fieldset id="settings-ai" data-ai hidden disabled><legend>AI &amp; Dictation</legend>
      <label><input type="checkbox" name="dictate"> Allow Event Assistant dictation</label>
    </fieldset>
    <section id="settings-profiles" hidden>
      <p>Manage family profiles, linked Home Assistant accounts, and the shared display account.</p>
      <button class="action-button" type="button" data-manage-profiles>Open profile settings</button>
      <p data-profile-status role="status"></p>
    </section>
    <p role="status"></p>
    <button class="action-button" type="button" data-save disabled>Save</button>
    <button class="action-button" type="button" data-close>Close</button>
  </dialog>
  <div class="view-toggle" role="group" aria-label="Calendar view">
    <button class="action-button" id="week-view" type="button" aria-pressed="true">Week</button>
    <button class="action-button" id="month-view" type="button" aria-pressed="false">Month</button>
    <button class="action-button" id="kitchen-view" type="button" aria-controls="kitchen" aria-pressed="false" hidden>Kitchen</button>
  </div>
</div>
<div id="calendar-assistant">
<button class="action-button" id="assistant-open" type="button" hidden>Add event with Assistant</button>
<dialog id="assistant-dialog" aria-labelledby="assistant-title">
  <h3 id="assistant-title">Add a calendar event</h3>
  <label id="assistant-request-label">Describe the event
    <textarea id="assistant-request" rows="3" maxlength="1000" placeholder="Soccer practice Thursday at 6 PM for 90 minutes"></textarea>
  </label>
  <div id="assistant-voice" hidden><button class="action-button" type="button" id="assistant-mic" aria-pressed="false"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11Z"/></svg><span>Dictate</span></button><span id="assistant-voice-status" role="status" aria-live="polite"></span></div>
  <label id="assistant-calendar-label">Calendar<select id="assistant-calendar"></select></label>
  <div id="assistant-preview" hidden></div>
  <p id="assistant-status" role="status" aria-live="polite"></p>
  <div class="assistant-actions">
    <button class="action-button" id="assistant-close" type="button">Cancel</button>
    <button class="action-button" id="assistant-edit" type="button" hidden>Edit request</button>
    <button class="action-button" id="assistant-propose" type="button">Review event</button>
    <button class="action-button" id="assistant-confirm" type="button" hidden>Create event</button>
  </div>
</dialog>
<p id="assistant-notice" role="status" hidden></p>
</div>
<p class="muted" id="calendar-status" role="status"></p><p id="weather-status" class="muted" role="status" hidden></p>
<section id="kitchen" aria-labelledby="kitchen-title" hidden>
  <div class="kitchen-header">
    <h3 id="kitchen-title">Kitchen</h3>
    <a id="kitchen-mealie" target="_blank" rel="noopener noreferrer" hidden>Open Mealie ↗</a>
  </div>
  <p id="kitchen-status" class="muted" role="status" hidden></p>
  <div class="kitchen-grid">
    <section id="kitchen-dinner-panel" aria-labelledby="kitchen-dinner-title" hidden>
      <h4 id="kitchen-dinner-title">Tonight’s dinner</h4>
      <div id="kitchen-dinner"></div>
    </section>
    <div>
      <section id="kitchen-upcoming-panel" aria-labelledby="kitchen-upcoming-title" hidden>
        <h4 id="kitchen-upcoming-title">Upcoming dinners</h4>
        <div id="kitchen-upcoming"></div>
      </section>
      <section id="kitchen-lunch" aria-labelledby="kitchen-lunch-title" hidden>
        <h4 id="kitchen-lunch-title">School lunch</h4>
        <p class="lunch-date-title"></p>
        <p class="lunch-empty muted">Menu unavailable.</p>
        <ul class="lunch-items"></ul>
      </section>
    </div>
  </div>
</section>
<div id="week">
  <div class="period-header">
    <h3 id="week-title" aria-live="polite"></h3>
    <div class="period-navigation" aria-label="Week navigation" role="group">
      <button class="action-button" id="previous-week" type="button" aria-label="Previous week">‹</button>
      <button class="action-button" id="current-week" type="button">This week</button>
      <button class="action-button" id="next-week" type="button" aria-label="Next week">›</button>
    </div>
  </div>
  <div class="days" id="week-days" aria-labelledby="week-title"></div>
</div>
<div id="month" hidden>
  <div class="period-header">
    <h3 id="month-title"></h3>
    <div class="period-navigation">
      <button class="action-button" id="previous-month" type="button" aria-label="Previous month">‹</button>
      <button class="action-button" id="month-today" type="button">Today</button>
      <button class="action-button" id="next-month" type="button" aria-label="Next month">›</button>
    </div>
  </div>
  <div class="month-content" id="month-content">
    <div class="month-grid" id="month-grid" aria-labelledby="month-title"></div>
    <aside class="day-details" id="day-details" aria-labelledby="day-title" hidden>
      <div class="detail-header">
        <h3 id="day-title"></h3>
        <button class="action-button" type="button" id="close-day" aria-label="Close day details">×</button>
      </div>
      <div id="day-weather"></div>
      <div id="day-scroll" tabindex="0" role="region" aria-label="Schedule for selected day">
        ${daySummaryMarkup}<div id="day-events"></div>${lunchDayMarkup}
      </div>
    </aside>
  </div>
</div>
</section>
${decorated ? '</div>' : ''}
<section class="side" id="widget-panel" aria-labelledby="widgets-title">
<h3 id="widgets-title">Quick Widgets</h3>
<button type="button" class="action-button" id="open-recipe-browser" hidden>Browse recipes</button>
<div class="widget-grid"></div></section>
</div><p class="muted" id="status" role="status" hidden></p>
<dialog id="other-calendars" aria-labelledby="other-calendars-title">
  <h2 id="other-calendars-title">Other Calendars</h2>
  <div class="calendar-filter-actions">
    <button type="button" class="action-button" id="show-all-calendars">Show All Calendars</button>
    <button type="button" class="action-button" id="hide-all-calendars">Hide All Calendars</button>
  </div>
  <div id="other-calendar-list"></div>
  <form method="dialog"><button class="action-button">Done</button></form>
</dialog>
<dialog id="week-day-details" aria-labelledby="week-day-title">
  <div class="detail-header">
    <h2 id="week-day-title"></h2>
    <form method="dialog"><button class="action-button" aria-label="Close day details">×</button></form>
  </div>
  <div id="week-day-weather"></div>
  ${daySummaryMarkup}<div id="week-day-events"></div>${lunchDayMarkup}
</dialog>
<dialog id="school-lunch-menu" aria-labelledby="school-lunch-title">
  <div class="detail-header">
    <h2 id="school-lunch-title">Weekly school lunch</h2>
    <form method="dialog"><button class="action-button" aria-label="Close weekly menu">×</button></form>
  </div>
  <div class="lunch-dates" role="group" aria-label="Menu dates"></div>
  <div aria-live="polite">
    <h3 class="lunch-date-title"></h3>
    <p class="lunch-empty">Menu unavailable for this date.</p>
    <ul class="lunch-items"></ul>
  </div>
</dialog>
<dialog id="recipe-browser" aria-labelledby="recipe-browser-title">
  <div class="detail-header">
    <h2 id="recipe-browser-title">Recipes</h2>
    <button type="button" class="action-button" aria-label="Close recipe browser">×</button>
  </div>
  <form role="search">
    <input type="search" aria-label="Search Mealie recipes" maxlength="120" required>
    <button class="action-button">Search</button>
    <button type="button" class="action-button recipe-favorites">Favorites</button>
  </form>
  <p role="status"></p>
  <ul></ul>
  <nav aria-label="Recipe results pages" hidden>
    <button type="button" class="action-button recipe-previous">Previous</button>
    <button type="button" class="action-button recipe-next">Next</button>
  </nav>
</dialog>
<dialog id="recipe-details" aria-labelledby="recipe-title">
  <div class="detail-header">
    <h2 id="recipe-title"></h2>
    <button type="button" class="action-button" aria-label="Close recipe">×</button>
  </div>
  <div class="recipe-content"></div>
</dialog>
<dialog id="forecast-details" aria-labelledby="forecast-title">
  <div class="detail-header">
    <h2 id="forecast-title"></h2>
    <form method="dialog"><button class="action-button" aria-label="Close forecast">×</button></form>
  </div>
  <p id="forecast-summary"></p>
</dialog>
</main>`;
};

// Shared STT-only session: no conversation or TTS, no new credentials.
// HA's native frontend prefixes each PCM chunk with the assigned binary handler ID.
function assistAudioFrame(handler, samples = []) {
  const bytes = new Uint8Array(1 + samples.length * 2);
  bytes[0] = handler;
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(1 + 2 * i, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}

class AssistDictation {
  constructor(connection, pipeline, onState, onText) {
    Object.assign(this, {connection, pipeline, onState, onText});
    this.active = true;
    this.pending = [];
  }

  async start() {
    try {
      if (!window.isSecureContext) throw new Error('Microphone requires HTTPS or localhost.');
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext)
        throw new Error('Microphone capture is unavailable in this browser.');
      this.socket = this.connection?.socket;
      if (!this.socket || this.socket.readyState !== 1 || !this.connection.subscribeMessage)
        throw new Error('Home Assistant connection is unavailable.');
      this.connectionLost = () => this.finish('Home Assistant connection lost. Try again.');
      this.connection.addEventListener?.('disconnected', this.connectionLost);
      this.onState('starting', 'Allow microphone access…');
      this.timer = setTimeout(() => this.finish('Microphone or transcription timed out.'), 60000);
      this.context = new AudioContext();
      const stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
      if (!this.active) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      stream.getTracks().forEach(track => track.addEventListener('ended', () => {
        if (this.active && !this.stopping) this.finish('Microphone disconnected.');
      }));
      this.source = this.context.createMediaStreamSource(stream);
      // Use the standard AudioWorklet path when available. The inline module keeps the
      // HACS card self-contained; older browsers/CSP may require the Web Audio fallback.
      const capture = samples => {
        if (!this.active || this.stopping) return;
        try {
          if (this.ready) this.send(samples);
          else if (this.pending.length < 1500) this.pending.push(new Float32Array(samples));
          else this.finish('Speech-to-text did not start in time.');
        } catch { this.finish('Audio connection lost. Try again.'); }
      };
      if (this.context.audioWorklet && window.AudioWorkletNode) {
        const url = URL.createObjectURL(new Blob([`
          class FamilyHubCapture extends AudioWorkletProcessor {
            process(inputs) {
              const channel = inputs[0]?.[0];
              if (channel) this.port.postMessage(channel);
              return true;
            }
          }
          registerProcessor('family-hub-capture', FamilyHubCapture);
        `], {type:'text/javascript'}));
        try {
          await this.context.audioWorklet.addModule(url);
          if (!this.active) return;
          this.node = new AudioWorkletNode(this.context, 'family-hub-capture');
          this.node.port.onmessage = event => capture(event.data);
        } catch {
          if (!this.active) return;
        } finally { URL.revokeObjectURL(url); }
      }
      if (!this.node) {
        this.node = this.context.createScriptProcessor(2048, 1, 1);
        this.node.onaudioprocess = event => capture(event.inputBuffer.getChannelData(0));
      }
      this.source.connect(this.node);
      this.node.connect(this.context.destination); // silent output, no microphone playback
      await this.context.resume();
      if (!this.active) return;
      const unsubscribe = await this.connection.subscribeMessage(event => this.event(event), {
        type:'assist_pipeline/run', start_stage:'stt', end_stage:'stt',
        input:{sample_rate:this.context.sampleRate},
        ...(this.pipeline ? {pipeline:this.pipeline} : {})
      }, {resubscribe:false});
      if (!this.active) this.unsubscribeSafely(unsubscribe);
      else this.unsubscribe = unsubscribe;
    } catch (error) {
      const messages = {NotAllowedError:'Microphone permission denied.', NotFoundError:'No microphone found.',
        NotReadableError:'Microphone is unavailable or in use.', SecurityError:'Microphone permission denied.'};
      this.finish(messages[error?.name] || error?.message || 'Could not start speech-to-text.');
    }
  }

  send(samples) {
    if (this.socket.readyState !== 1 || this.connection.socket !== this.socket)
      throw new Error('Connection lost');
    this.socket.send(assistAudioFrame(this.handler, samples));
  }

  event(event) {
    if (!this.active) return;
    try {
      switch (event.type) {
        case 'run-start':
          this.handler = event.data?.runner_data?.stt_binary_handler_id;
          if (!Number.isInteger(this.handler) || this.handler < 0 || this.handler > 255)
            this.finish('Speech-to-text is unavailable for this pipeline.');
          break;
        case 'stt-start':
          if (!Number.isInteger(this.handler)) throw new Error('Missing audio handler');
          this.ready = true;
          for (const samples of this.pending) this.send(samples);
          this.pending = [];
          if (this.stopping) this.endStream();
          else this.onState('listening', 'Listening… tap to stop.');
          break;
        case 'stt-end': {
          const text = event.data?.stt_output?.text?.trim();
          this.handler = undefined;
          this.finish(text ? 'Transcription complete.' : 'No speech recognized. Try again.');
          if (text) this.onText(text);
          break;
        }
        case 'error':
          this.finish(event.data?.message || 'Speech-to-text failed. Check your Assist pipeline.');
          break;
        case 'run-end':
          this.finish('No speech recognized. Try again.');
          break;
      }
    } catch { this.finish('Audio connection lost. Try again.'); }
  }

  stop() {
    if (!this.active || this.stopping) return;
    this.stopping = true;
    this.releaseAudio();
    this.onState('processing', 'Transcribing…');
    if (this.ready) {
      try { this.endStream(); } catch { this.finish('Audio connection lost. Try again.'); }
    }
  }

  endStream() {
    if (Number.isInteger(this.handler)) {
      this.send([]);
      this.handler = undefined;
    }
  }

  releaseAudio() {
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    if (this.node?.port) this.node.port.onmessage = null;
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.source?.disconnect();
    if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
    this.node = this.source = this.context = undefined;
  }

  unsubscribeSafely(unsubscribe) {
    Promise.resolve().then(() => unsubscribe?.()).catch(() => {});
  }

  finish(message = '') {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.timer);
    if (this.connectionLost) this.connection.removeEventListener?.('disconnected', this.connectionLost);
    try { this.endStream(); } catch { /* connection already closed */ }
    this.releaseAudio();
    this.pending = [];
    this.unsubscribeSafely(this.unsubscribe);
    this.onState('idle', message);
  }
}

function mountAssistant(root, host, reloadCalendar) {
  const el = id => root.getElementById('assistant-' + id);
  const dialog = el('dialog');
  const request = el('request');
  const calendar = el('calendar');
  const status = el('status');
  const preview = el('preview');
  const propose = el('propose');
  const confirm = el('confirm');
  const edit = el('edit');
  let availability;
  let proposal;
  let session = 0;
  let statusRequest = 0;
  let saving = false;
  let dictation;
  const mic = el('mic');
  const voiceStatus = el('voice-status');
  let voiceState = 'idle';
  function voiceUI(state, message) {
    voiceState = state;
    mic.disabled = state === 'processing' || state === 'starting';
    mic.setAttribute('aria-pressed', String(state === 'listening'));
    mic.querySelector('path').setAttribute('d', state === 'listening' ? 'M6 6h12v12H6z' : 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11Z');
    mic.querySelector('span').textContent = state === 'listening' ? 'Stop dictation' : 'Dictate';
    voiceStatus.textContent = message;
    propose.disabled = state !== 'idle';
  }
  function cancelVoice() {
    dictation?.finish();
    dictation = undefined;
  }
  mic.addEventListener('click', async () => {
    if (voiceState === 'listening') { dictation.stop(); return; }
    if (voiceState !== 'idle' || !dialog.open || !host.config.event_assistant_voice || !availability?.dictate) return;
    const current = session;
    voiceUI('starting', 'Checking dictation access…');
    let fresh;
    try { fresh = await call('status'); } catch { /* Fail closed until the next refresh. */ }
    if (current !== session || !dialog.open) return;
    if (!fresh?.dictate || !fresh.configured || !Object.keys(fresh.calendars ?? {}).length) {
      voiceUI('idle', 'Dictation is unavailable for this login.');
      el('voice').hidden = true;
      return;
    }
    cancelVoice();
    dictation = new AssistDictation(host.hass?.connection, host.config.event_assistant_pipeline,
      (state, message) => { if (session === current && dialog.open) voiceUI(state, message); },
      text => {
        if (session !== current || !dialog.open) return;
        const combined = [request.value.trimEnd(), text].filter(Boolean).join(' ');
        request.value = combined.slice(0, request.maxLength);
        if (combined.length > request.maxLength) voiceStatus.textContent = 'Description limit reached; transcription shortened.';
        request.dispatchEvent(new Event('input', {bubbles:true}));
        request.focus();
      });
    dictation.start();
  });

  const call = (action, data = {}) => host.hass.callWS({type:'family_hub/assistant/' + action, ...data});
  const messages = {
    unavailable:'Assistant or this calendar is unavailable for your account.',
    provider_error:'The AI Task could not prepare an event. Check the provider settings and try again.',
    invalid_output:'The AI Task returned an invalid event. Try a shorter request with a specific date and time.',
    clarify:'Enter a clear title, date and start time, or specify that the event is all day.',
    unsupported:'Assistant can create one non-repeating event at a time.',
    choose_calendar:'Choose an available calendar below and remove any conflicting calendar name from the request.',
    expired:'This preview expired. Review the request again.',
    busy:'Assistant is busy or a recent save is unverified. Check your calendar before trying again.',
    saving:'Home Assistant is still saving this event. Check the calendar before trying again.',
    uncertain:'The save could not be verified. Check your calendar before trying again.',
  };

  async function refresh() {
    if (!host.hass?.callWS) return;
    const current = ++statusRequest;
    try {
      const result = await call('status');
      if (current !== statusRequest) return;
      availability = result;
      el('open').hidden = !result?.visible;
    } catch {
      if (current !== statusRequest) return;
      availability = undefined;
      el('open').hidden = true;
    }
  }

  function setPreview(active) {
    preview.hidden = confirm.hidden = edit.hidden = !active;
    el('request-label').hidden = el('calendar-label').hidden = propose.hidden = active;
    el('voice').hidden = active || !host.config.event_assistant_voice || !availability?.dictate;
    if (!active) preview.textContent = '';
  }

  function discard() {
    if (!proposal) return;
    call('cancel', {proposal_id:proposal.id}).catch(() => {});
    proposal = undefined;
  }

  el('open').addEventListener('click', () => {
    session++;
    el('notice').hidden = true;
    request.value = '';
    setPreview(false);
    const calendars = Object.entries(availability?.calendars ?? {});
    calendar.replaceChildren();
    for (const [id, label] of [['', 'Use default'], ...calendars]) {
      const option = window.document.createElement('option');
      option.value = id;
      option.textContent = label;
      calendar.append(option);
    }
    const ready = calendars.length > 0 && availability?.configured;
    voiceUI('idle', '');
    el('voice').hidden = !ready || !host.config.event_assistant_voice || !availability?.dictate;
    propose.disabled = !ready;
    confirm.disabled = false;
    el('request-label').hidden = el('calendar-label').hidden = propose.hidden = !ready;
    status.textContent = ready ? '' : 'Set up Family Assistant in Home Assistant → Settings → Devices & services → Family Hub Light → Configure.';
    dialog.showModal();
    if (ready) request.focus();
  });

  propose.addEventListener('click', async () => {
    if (voiceState !== 'idle') return;
    if (!request.value.trim()) {
      status.textContent = 'Describe the event first.';
      request.focus();
      return;
    }
    const current = session;
    propose.disabled = request.disabled = calendar.disabled = mic.disabled = true;
    status.textContent = 'Preparing event…';
    try {
      const result = await call('propose', {text:request.value, calendar:calendar.value});
      if (current !== session || !dialog.open) {
        if (result.status === 'proposal') call('cancel', {proposal_id:result.id}).catch(() => {});
        return;
      }
      if (result.status !== 'proposal') {
        status.textContent = messages[result.status] ?? messages.invalid_output;
        return;
      }
      proposal = result;
      const {event} = result;
      const format = value => displayTimestamp(host,new Date(value),result.timezone,'medium');
      const allDayLabel = key => displayDate(host,new Date(key),{year:'numeric',month:'short',day:'numeric'});
      let interval;
      let duration;
      if (event.start_date) {
        const lastDay = new Date(Date.parse(event.end_date) - 86400000).toISOString().slice(0, 10);
        interval = lastDay === event.start_date
          ? `${allDayLabel(event.start_date)} · All day`
          : `${allDayLabel(event.start_date)} through ${allDayLabel(lastDay)} · All day`;
      } else {
        interval = `${format(event.start_date_time)} to ${format(event.end_date_time)} (${result.timezone})`;
        const minutes = (Date.parse(event.end_date_time) - Date.parse(event.start_date_time)) / 60000;
        duration = result.default_minutes ? `Default duration: ${minutes} minutes` : `Duration: ${minutes} minutes`;
      }
      preview.textContent = [
        event.summary, result.calendar, interval,
        duration, event.location, event.description,
      ].filter(Boolean).join('\n');
      setPreview(true);
      status.textContent = 'Review the event before creating it.';
      confirm.focus();
    } catch {
      if (current === session && dialog.open) status.textContent = messages.unavailable;
    } finally {
      if (current === session) propose.disabled = request.disabled = calendar.disabled = mic.disabled = false;
    }
  });

  edit.addEventListener('click', () => {
    discard();
    setPreview(false);
    status.textContent = '';
    request.focus();
  });

  confirm.addEventListener('click', async () => {
    if (!proposal || saving) return;
    const current = session;
    saving = confirm.disabled = edit.disabled = el('close').disabled = true;
    status.textContent = 'Creating event…';
    try {
      const result = await call('confirm', {proposal_id:proposal.id});
      if (current !== session) return;
      if (result.status === 'created') {
        proposal = undefined;
        dialog.close();
        el('notice').textContent = 'Event created.';
        el('notice').hidden = false;
        reloadCalendar(result);
        return;
      }
      status.textContent = messages[result.status] ?? messages.uncertain;
    } catch {
      status.textContent = messages.uncertain;
    } finally {
      saving = edit.disabled = el('close').disabled = false;
      confirm.disabled = true;
    }
  });

  el('close').addEventListener('click', () => { cancelVoice(); dialog.close(); });
  dialog.addEventListener('cancel', event => {
    if (saving) event.preventDefault();
    else cancelVoice();
  });
  dialog.addEventListener('close', () => {
    session++;
    cancelVoice();
    discard();
    request.value = '';
    request.disabled = calendar.disabled = confirm.disabled = false;
    el('open').focus();
  });
  return {refresh, stop() {
    session++;
    statusRequest++;
    cancelVoice();
    if (dialog.open && !saving) dialog.close();
  }};
}

const CLIMATE_SETPOINTS = {temperature:'Target', target_temp_low:'Low target', target_temp_high:'High target'};

function climateTarget(entity) {
  const {state:mode, attributes:a} = entity ?? {};
  if (!a || (a.hvac_modes != null && (!Array.isArray(a.hvac_modes) || !a.hvac_modes.includes(mode)))) return;
  const single = (a.supported_features & 1) && Number.isFinite(a.temperature);
  const range = (a.supported_features & 2) && Number.isFinite(a.target_temp_low) && Number.isFinite(a.target_temp_high);
  if (mode === 'heat' || mode === 'cool') return single ? 'single' : undefined;
  if (mode === 'heat_cool') return range ? 'range' : undefined;
  // Auto can schedule a single target or a range. Never guess between two live targets.
  if (mode === 'auto' && Boolean(single) !== Boolean(range)) return single ? 'single' : 'range';
}

function climateAdjustment(entity, key, direction) {
  const kind = climateTarget(entity);
  const range = kind === 'range';
  if (!kind || range === (key === 'temperature')) return;
  const {attributes} = entity;
  const {min_temp:min, max_temp:max, target_temp_step:reportedStep} = attributes;
  const target = attributes[key];
  if (![min, max, target].every(Number.isFinite)) return;
  const step = reportedStep ?? 1;
  if (!Number.isFinite(step) || step <= 0) return;
  const next = Number((target + direction * step).toFixed(8));
  if (next === target || next < min || next > max) return;
  if (!range) return {temperature:next};
  const low = key === 'target_temp_low' ? next : attributes.target_temp_low;
  const high = key === 'target_temp_high' ? next : attributes.target_temp_high;
  if (!Number.isFinite(low) || !Number.isFinite(high) || low < min || high > max || low >= high) return;
  if (Number.isFinite(attributes.min_temp_diff) && high - low + 1e-8 < attributes.min_temp_diff) return;
  return {target_temp_low:low, target_temp_high:high};
}

function mountClimateAction(controls, host, id) {
  const document = window.document;
  const appearance = host.config.action_appearance?.[id] ?? {};
  const tile = document.createElement('div');
  tile.className = 'quick-control quick-climate';
  tile.setAttribute('role', 'group');
  if (isHexColor(appearance.off_color)) {
    tile.setAttribute('data-custom-fill', '');
    tile.style.setProperty('--action-fill', appearance.off_color);
  }
  const heading = document.createElement('button');
  heading.className = 'quick-climate-heading';
  heading.type = 'button';
  heading.setAttribute('aria-haspopup', 'dialog');
  heading.onclick = () => heading.dispatchEvent(new CustomEvent('hass-more-info', {
    detail:{entityId:id}, bubbles:true, composed:true
  }));
  const icon = document.createElement('ha-icon');
  icon.setAttribute('aria-hidden', 'true');
  icon.icon = isIcon(appearance.icon) ? appearance.icon : ACTION_ICONS.climate;
  const label = document.createElement('strong');
  const summary = document.createElement('span');
  const indoor = document.createElement('small');
  summary.append(label, indoor);
  heading.append(icon, summary);
  const steppers = document.createElement('div');
  steppers.className = 'quick-climate-steppers';
  const status = document.createElement('small');
  status.setAttribute('role', 'status');
  status.hidden = true;
  tile.append(heading, steppers);
  let pending = false;
  const rows = Object.entries(CLIMATE_SETPOINTS).map(([key, title]) => {
    const row = document.createElement('div');
    row.className = 'quick-climate-setpoint';
    const value = document.createElement('strong');
    const caption = document.createElement('small');
    caption.textContent = title;
    const reading = document.createElement('span');
    reading.className = 'quick-climate-value';
    reading.append(caption, value);
    const buttons = [-1, 1].map((direction, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = index ? '+' : '−';
      const verb = index ? 'Increase' : 'Decrease';
      button.onclick = async () => {
        const hass = host.hass;
        const targets = climateAdjustment(hass?.states[id], key, direction);
        if (pending || !targets) return;
        pending = true;
        status.hidden = true;
        status.textContent = '';
        update(hass);
        try {
          await hass.callService('climate', ACTIONS.climate, {entity_id:id, ...targets});
        } catch {
          status.hidden = false;
          status.textContent = 'Could not set the temperature.';
        } finally {
          pending = false;
          update(host.hass);
        }
      };
      return {button, verb, direction};
    });
    row.append(buttons[0].button, reading, buttons[1].button);
    steppers.append(row);
    return {key, title, row, value, buttons};
  });
  tile.append(status);
  controls.append(tile);

  function update(hass) {
    const entity = hass.states[id];
    const attributes = entity?.attributes ?? {};
    const available = entity && !['unknown','unavailable'].includes(entity.state);
    const name = actionName(appearance, entity, id);
    label.textContent = name;
    tile.setAttribute('aria-label', name);
    heading.disabled = !entity;
    const unit = attributes.temperature_unit ?? hass.config?.unit_system?.temperature ?? '';
    const format = value => available && Number.isFinite(value) ? value + unit : '—';
    indoor.textContent = available ? 'Indoor ' + format(attributes.current_temperature) : 'Unavailable';
    heading.setAttribute('aria-label', `Open ${name} details. ${indoor.textContent}`);
    const kind = climateTarget(entity);
    const disabled = !kind || ![attributes.min_temp, attributes.max_temp].every(Number.isFinite)
      || !(Number.isFinite(attributes.target_temp_step ?? 1) && (attributes.target_temp_step ?? 1) > 0);
    if (disabled || status.dataset.mode !== entity?.state) {
      status.dataset.mode = entity?.state ?? '';
      status.hidden = !disabled || !available;
      status.textContent = disabled && available ? 'No adjustable target in this mode. Open thermostat details.' : '';
    }
    for (const {key, title, row, value, buttons} of rows) {
      row.hidden = (key !== 'temperature') !== (kind === 'range');
      value.textContent = format(attributes[key]);
      for (const {button, verb, direction} of buttons) {
        button.setAttribute('aria-label', verb + ' ' + name + ' ' + title.toLowerCase());
        button.disabled = row.hidden || pending || !climateAdjustment(entity, key, direction);
      }
    }
  }
  return update;
}

function mountProfiles(root, host) {
  const ribbon = root.getElementById('profiles');
  if (!host.config.profiles) return {refresh(){}, stop(){}};
  ribbon.hidden = false;
  const buttons = root.getElementById('profile-buttons');
  const previews = root.getElementById('profile-previews');
  const dialog = root.getElementById('profile-dialog');
  const body = root.getElementById('profile-body');
  const notice = root.getElementById('profile-notice');
  const label = root.getElementById('profile-dialog-title');
  const toggle = root.getElementById('profiles-toggle');
  const money = (amount, prefix = '', suffix = '') => `<span class="profile-coins"><i aria-hidden="true"></i>${prefix}${amount} ${amount === 1 ? 'coin' : 'coins'}${suffix}</span>`;
  const button = (action, text, id = '') => `<button type="button" class="action-button" data-action="${action}" data-key="${escapeText(id)}">${text}</button>`;
  const names = {parent:'Adult', child:'Child', pet:'Pet', dad:'Dad', mom:'Mom', girl:'Girl', boy:'Boy'};
  const options = (items, selected) => items.map(([id, name]) =>
    `<option value="${escapeText(id)}" ${id === selected ? 'selected' : ''}>${escapeText(name)}</option>`).join('');
  const careTypes = {feeding:'Feeding', water:'Fresh water', walking:'Walking', litter:'Litter box cleaning',
    grooming:'Grooming', medication:'Medication', other:'Other'};
  const careStatus = {pending:'Reported · pending verification', approved:'Verified', declined:'Rejected', voided:'Voided'};
  const petSpecies = {dog:'Dog', cat:'Cat', other:'Other'};
  const petIcons = {dog:'mdi:dog', cat:'mdi:cat', paw:'mdi:paw', other:'mdi:paw'};
  const petAvatars = [['pet','Match pet type'], ['dog','Dog'], ['cat','Cat'], ['paw','Paw']];
  const humanAvatars = ['dad','mom','girl','boy'];
  const profileIdentity = profile => {
    const color = /^#[0-9a-f]{6}$/i.test(profile.color) ? profile.color : '#9acdf5';
    const isPet = profile.role === 'pet' || profile.avatar === 'pet';
    const icon = /^mdi:[a-z0-9-]{1,64}$/.test(profile.icon) ? profile.icon : '';
    const petIcon = Object.hasOwn(petIcons, profile.avatar) ? petIcons[profile.avatar] :
      Object.hasOwn(petIcons, profile.species) ? petIcons[profile.species] : petIcons.other;
    const face = !icon && !isPet && humanAvatars.includes(profile.avatar)
      ? `<span class="block-avatar" data-avatar="${profile.avatar}"><i class="avatar-head"></i><i class="avatar-shirt"></i></span>`
      : `<ha-icon icon="${icon || (isPet ? petIcon : 'mdi:account-circle-outline')}"></ha-icon>`;
    return `<span class="profile-identity" style="--profile-color:${color}" aria-hidden="true">${face}</span>`;
  };
  const status = {pending:'Waiting for approval', approved:'Approved', declined:'Declined', reversed:'Approval undone', fulfilled:'Fulfilled'};
  const availabilityLabels = {pending:'Pending approval', approved:'Approved for this occurrence',
    household_pending:'Another household member submitted this chore', household_done:'Completed by another household member'};
  const weekdays = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const newRequestId = () => Array.from(window.crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2,'0')).join('');
  const time = value => displayTimestamp(host,new Date(value),host.hass?.config?.time_zone,'medium');
  const row = (text, action = '') => `<li class="profile-row"><div>${text}</div>${action}</li>`;
  const list = rows => `<ul class="profile-list">${rows.join('')}</ul>`;
  const send = message => host.hass.callWS(message);
  let state, selected, identity, pending, loaded = false, stopped = false, busy = false;
  let tab = 'chores';
  let historyFilters = {type:'', from:'', through:''};
  let users = [];
  let kioskUsers;
  let todos = [];

  function setProfilesExpanded(expanded) {
    buttons.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    previews.hidden = expanded;
  }
  setProfilesExpanded(host.config.profiles_ribbon_default !== 'collapsed');
  toggle.onclick = () => setProfilesExpanded(buttons.hidden);

  function drawRibbon() {
    const summaries = (state?.profiles || []).filter(profile => profile.enabled).map(profile => {
      const balance = profile.role === 'child' && Number.isFinite(profile.coins)
        ? ` <span class="profile-balance">${profile.coins} coins</span>` : '';
      return button('profile', `${profileIdentity(profile)}<span>${escapeText(profile.name)}</span>${balance}`, profile.id);
    }).join('');
    buttons.innerHTML = summaries;
    previews.innerHTML = summaries;
    if (state?.parent) buttons.insertAdjacentHTML('beforeend', button('settings','Parent settings'));
    if (!buttons.children.length) buttons.textContent = 'No profiles are available for this account.';
  }

  async function refresh(force = false) {
    const userId = host.hass?.user?.id;
    if (stopped || !userId) return;
    if (identity !== userId) {
      identity = userId;
      loaded = false;
      state = undefined;
      pending = undefined;
      users = [];
      kioskUsers = undefined;
      previews.replaceChildren();
      if (dialog.open) dialog.close();
      buttons.textContent = 'Loading profiles…';
    }
    if (pending || (loaded && !force)) return pending;
    const request = (async () => {
      try {
        const next = await send({type:'family_hub/dashboard_tasks/get_state'});
        if (stopped || identity !== userId) return;
        const changed = !loaded || JSON.stringify(state) !== JSON.stringify(next);
        state = next;
        loaded = true;
        if (changed) {
          drawRibbon();
          if (dialog.open && selected !== 'settings' && !busy) drawPreservingDetails();
        }
        if (dialog.open && selected === 'settings' && !busy) {
          const approvals = body.querySelector('[data-claim-approvals]');
          if (approvals && !approvals.matches(':focus-within') && !approvals.querySelector('details[open]')) {
            const markup = claimApprovals();
            if (approvals.dataset.rendered !== markup) {
              approvals.innerHTML = markup;
              approvals.dataset.rendered = markup;
            }
          }
        }
      } catch (error) {
        if (!stopped && identity === userId && !loaded) buttons.textContent = error.message || 'Could not load profiles.';
      }
    })();
    pending = request;
    try { await request; } finally { if (pending === request) pending = undefined; }
  }

  function childView(profile) {
    const chores = () => list(state.chores.map(chore => {
      const claims = (chore.claims || (chore.last ? [chore.last] : [])).filter(claim => claim.profile_id === profile.id);
      const availability = chore.availability ? chore.availability[profile.id] :
        {status:chore.open ? 'available' : chore.last.status};
      if (!availability) return '';
      const available = availability.status === 'available';
      const last = claims.find(claim => claim.status === 'approved');
      return row(`<strong><ha-icon icon="${chore.icon}"></ha-icon> ${escapeText(chore.title)} ${money(chore.coins,'+')}</strong>
        ${chore.expectation ? `<details><summary>Expectation</summary>${escapeText(chore.expectation)}</details>` : ''}
        ${last ? `<p>Last completed · ${time(last.at)}</p>` : ''}
        ${claims.length ? `<details><summary>Completion history</summary>${list(claims.map(claim =>
          row(`${time(claim.at)} · ${status[claim.status]}${claim.rejection_reason ? ` · ${escapeText(claim.rejection_reason)}` : ''}`,
            (claim.awarded_coins == null ? '' : money(claim.awarded_coins,'+')))))}</details>` : ''}`,
        available ? `<span>${last && chore.claim_mode === 'repeatable' ? 'Available again ' : ''}${button('submit','Mark done',chore.id)}</span>` :
          `<span>${availabilityLabels[availability.status] || status[availability.status]}${availability.next_at ? `<br>Next scheduled reset ${time(availability.next_at)}` : ''}</span>`);
    }));
    const rewards = () => {
      const requests = state.requests.filter(item => item.user_id === profile.id);
      const waiting = state.chores.flatMap(item => item.claims || (item.last ? [item.last] : []))
        .filter(claim => claim.profile_id === profile.id && claim.status === 'pending')
        .reduce((sum, claim) => sum + claim.coins, 0);
      const paused = profile.paused_until > Date.now()/1000;
      return `${paused ? `<p>Reward requests paused until ${time(profile.paused_until * 1000)}.</p>` : ''}
        ${waiting ? `<p>${money(waiting)} waiting for chore approval</p>` : ''}
        ${list(state.catalog.filter(item => !item.paused).map(item => {
          const shortfall = item.cost_stars - profile.coins;
          const requested = requests.some(request => request.catalog_item_id === item.id && request.status === 'pending');
          return row(`<strong>${escapeText(item.title)}</strong><p>${money(item.cost_stars)}</p>`,
            requested ? status.pending : paused ? '' : shortfall > 0 ?
              `<span class="reward-shortfall">${shortfall} more ${shortfall === 1 ? 'coin' : 'coins'} to go</span>` : button('request','Request reward',item.id));
        }))}
        ${requests.length ? `<h4>My requests</h4>${list(requests.map(item => row(escapeText(item.title),status[item.status]))) }` : ''}`;
    };
    const activity = () => {
      const history = state.history[profile.id] || [];
      return history.length ? list(history.map(item => row(`<strong>${escapeText(item.title)}</strong><p>${time(item.at)}</p>`,status[item.status]))) : '<p>No chores completed yet.</p>';
    };
    return `<section class="chore-quest" style="--profile-color:${profile.color}"><header><strong>${profileIdentity(profile)} Chore Quest</strong>${money(profile.coins,'',' available')}</header>
      <nav class="profile-nav" aria-label="Family Tasks section">${['chores','rewards','activity'].map(key =>
        `<button type="button" class="action-button" data-action="tab" data-key="${key}" aria-pressed="${tab === key}">${key[0].toUpperCase()+key.slice(1)}</button>`).join('')}</nav>
      ${({chores,rewards,activity})[tab]()}</section>`;
  }

  const fields = (operation, value, content, caption = 'Save', layout = '') =>
    `<form class="profile-form ${layout}" data-operation="${operation}" data-key="${escapeText(value || '')}">${content}<button class="action-button">${caption}</button></form>`;
  const input = (name, title, value = '', type = 'text', extra = '') =>
    `<label>${title}<input name="${name}" type="${type}" value="${escapeText(value)}" ${extra}></label>`;
  const select = (name, title, values, value) =>
    `<label>${title}<select name="${name}">${options(values,value)}</select></label>`;
  const userOptions = () => [['','None'], ...users.map(user => [user.id,user.name])];
  const coinsInput = (value = 0) => input('coins','Coins',value,'number','min="0" max="9999" required');
  const titleInput = value => input('title','Name',value,'text','maxlength="240" required');

  const childChoices = (name, selected) => state.profiles.filter(profile => profile.role === 'child' &&
    (profile.enabled || selected.includes(profile.id))).map(profile =>
      `<label><input type="checkbox" name="${name}" value="${escapeText(profile.id)}" ${selected.includes(profile.id) ? 'checked' : ''}>
        ${escapeText(profile.name)}${profile.enabled ? '' : ' · Archived'}</label>`).join('');

  function resetSelection() {
    const pending = state.chores.filter(chore => chore.claims?.some(row => row.status === 'pending'));
    const occurrences = state.chores.filter(chore => chore.can_reset && !pending.includes(chore))
      .map(({id,occurrence}) => ({item_id:id,occurrence}));
    return {occurrences, excluded:pending.length};
  }

  function claimApprovals() {
    const pending = state.chores.flatMap(chore => chore.claims || []).filter(claim => claim.status === 'pending')
      .sort((first,second) => first.at.localeCompare(second.at));
    const queue = pending.length ? button('approve-all-claims','Approve all') + list(pending.map(claim =>
      row(`<strong>${escapeText(claim.name)} · ${escapeText(claim.title)}</strong>
        <p>${money(claim.coins)} · ${time(claim.at)}</p>
        <details><summary>Reject…</summary>${fields('reject_claim',claim.id,
          input('reason','Reason (optional)','','text','maxlength="240"'),'Reject claim')}</details>`,
      button('approve-claim','Approve',claim.id)))) : '<p>No chores waiting for approval.</p>';
    const completed = state.chores.filter(chore => chore.can_reset);
    const reset = resetSelection().occurrences.length ? button('reopen-all','Reset All Chores') : '';
    return queue + reset + (completed.length ? list(completed.map(chore =>
      row(`<strong>${escapeText(chore.title)}</strong><p>Approved · Manual reset</p>`,
        button('reopen','Open for next time',chore.id)))) : '');
  }

  function parentView() {
    const kioskOptions = [['','None'], ...(kioskUsers ?? []).map(user => [user.id,user.name])];
    const savedKiosk = state.kiosk_user || '';
    const kioskMessage = !kioskUsers ? 'Could not load eligible shared display accounts.' :
      !kioskUsers.length ? 'Add an active, non-admin Home Assistant user to use as the shared display account.' : '';
    const staleKiosk = kioskUsers && savedKiosk && !kioskUsers.some(user => user.id === savedKiosk);
    const profileForm = (profile = {}) => {
      const role = profile.role || 'parent';
      const pet = role === 'pet';
      const todoOptions = [['','None'], ...Object.keys(host.hass.states).filter(id => id.startsWith('todo.')).map(id =>
        [id,host.hass.states[id].attributes.friendly_name || id])];
      if (profile.todo_entity && !todoOptions.some(([id]) => id === profile.todo_entity)) {
        todoOptions.push([profile.todo_entity,profile.todo_entity]);
      }
      const linkedAccounts = userOptions();
      if (profile.ha_user_id && !linkedAccounts.some(([id]) => id === profile.ha_user_id)) {
        linkedAccounts.push([profile.ha_user_id,'Previously linked account']);
      }
      const roleField = profile.id ? `<input type="hidden" name="role" value="${escapeText(role)}">` :
        select('role','Profile type',Object.entries(names).slice(0,3),role);
      return fields('save_profile',profile.id,
        `<div class="profile-fields">${input('name','Name',profile.name,'text','maxlength="240" required autocomplete="off"')}
          ${roleField}
        </div>
        <div class="profile-fields">
          <div class="profile-avatar-fields" data-pet-fields ${pet ? '' : 'hidden'}>
            ${select('species','Pet type',Object.entries(petSpecies),profile.species || 'other')}
            ${select('pet_avatar','Avatar',petAvatars,profile.avatar || 'pet')}
          </div>
          <div class="profile-avatar-fields" data-human-fields ${pet ? 'hidden' : ''}>
            ${select('avatar','Avatar',[...humanAvatars,...(profile.avatar === 'pet' ? ['pet'] : [])]
              .map(key => [key,names[key]]),profile.avatar)}
          </div>
          ${input('color','Profile color',profile.color || '#9acdf5','color')}
        </div>
        <details data-disclosure="profile-options:${escapeText(profile.id || 'new')}"><summary>More options</summary>
          <div class="profile-fields">
            ${input('icon','Custom icon',profile.icon || '','text','placeholder="mdi:account" pattern="mdi:[a-z0-9-]{1,64}"')}
            ${select('ha_user_id','Linked Home Assistant account',linkedAccounts,profile.ha_user_id || '')}
          </div>
          <div data-adult-fields ${role === 'parent' ? '' : 'hidden'}><div class="profile-fields">
            ${select('todo_entity','To-do list',todoOptions,profile.todo_entity || '')}
          </div></div>
          ${profile.id ? `<label><input name="archived" type="checkbox" ${profile.enabled === false ? 'checked' : ''}> Archive profile</label>` : ''}
        </details>`, profile.id ? 'Save profile' : 'Create profile', 'profile-settings');
    };
    const choreForm = (chore = {}) => {
      const pet = Boolean(chore.subject_profile_id);
      const available = state.profiles.filter(profile => profile.role === 'pet' && profile.enabled)
        .map(profile => [profile.id,profile.name]);
      if (pet && !available.some(([id]) => id === chore.subject_profile_id)) {
        available.push([chore.subject_profile_id,'Archived pet']);
      }
      return fields('save_chore',chore.id,
      titleInput(chore.title) + coinsInput(chore.coins) +
      input('icon','Home Assistant icon',chore.icon || 'mdi:checkbox-marked-outline','text','pattern="mdi:[a-z0-9-]+" required') +
      `<label>Expectation<textarea name="expectation" maxlength="240">${escapeText(chore.expectation || '')}</textarea></label>` +
      `<fieldset><legend>Assigned profiles</legend>
        <label><input type="checkbox" name="all_children" ${chore.assigned_profiles == null ? 'checked' : ''}> All active children</label>
        <div data-assigned-profiles ${chore.assigned_profiles == null ? 'hidden' : ''}>${childChoices('assigned_profiles',chore.assigned_profiles || [])}</div></fieldset>` +
      select('claim_mode','Claim mode',[['shared','Shared Household'],['individual','Individual'],['repeatable','Repeatable']],chore.claim_mode || 'shared') +
      '<p class="muted">Shared Household allows one claim per occurrence. Individual allows one per assigned child. Repeatable reopens for each child as soon as their claim is reviewed.</p>' +
      `<div data-repeatable ${chore.claim_mode === 'repeatable' ? '' : 'hidden'}>Resets immediately after approval or rejection.</div>
      <div data-recurrence ${chore.claim_mode === 'repeatable' ? 'hidden' : ''}>
        ${select('recurrence','Reset schedule',[['manual','Manual'],['daily','Daily'],['weekly','Weekly (Monday)'],
          ['weekdays','Selected days'],['interval','Every N days']],chore.recurrence || 'manual')}
        <fieldset data-weekdays ${chore.recurrence === 'weekdays' ? '' : 'hidden'}><legend>Reset days</legend>
          ${weekdays.map((day,index) => `<label><input type="checkbox" name="weekdays" value="${index}" ${chore.weekdays?.includes(index) ? 'checked' : ''}> ${day}</label>`).join('')}</fieldset>
        <div data-interval ${chore.recurrence === 'interval' ? '' : 'hidden'}>
          ${input('interval_days','Days between resets',chore.interval_days || 1,'number','min="1" max="365"' + (chore.recurrence === 'interval' ? '' : ' disabled'))}</div>
      </div>
      <label><input type="checkbox" name="requires_approval" ${chore.requires_approval !== false ? 'checked' : ''}> Parent approval required</label>` +
      select('category','Category',[['general','Household'],['pet','Pet Care']],pet ? 'pet' : 'general') +
      `<div data-care-fields ${pet ? '' : 'hidden'}>
        ${select('subject_profile_id','Pet',[['','Select a pet'],...available],chore.subject_profile_id)}
        ${select('care_type','Care activity',Object.entries(careTypes),chore.care_type || 'other')}
      </div>`);
    };
    const rewardForm = (item = {}) => fields('save_reward',item.id,titleInput(item.title) + coinsInput(item.cost_stars));
    const pendingRewards = state.requests.filter(request => ['pending','approved'].includes(request.status));
    const profileName = id => escapeText(state.profiles.find(profile => profile.id === id)?.name || id);
    return `<details open><summary>Approvals</summary>
      <div data-claim-approvals>${claimApprovals()}</div>
      ${list(pendingRewards.map(item => row(`${profileName(item.user_id)} · ${escapeText(item.title)} · ${money(item.cost_stars)}`,
        `<span>${item.status === 'pending' ? button('approve','Approve',item.id) + button('decline','Decline',item.id) : button('fulfill','Mark fulfilled',item.id)}</span>`)))}</details>
      <details><summary>Profiles and shared display</summary>
        ${kioskMessage ? `<p class="muted">${kioskMessage}</p>` : ''}
        ${staleKiosk ? '<p>The saved shared display account is no longer eligible. Choose another account or save None to clear it.</p>' : ''}
        ${kioskUsers ? fields('set_kiosk','',`<div class="profile-fields">${select('user_id','Shared display account',kioskOptions,savedKiosk)}</div>`,
          'Save shared display','profile-settings') : ''}
        <details class="profile-entry" data-disclosure="new-profile"><summary>Add profile</summary>${profileForm()}</details>
        ${state.profiles.map(profile => `<details class="profile-entry" data-disclosure="profile:${escapeText(profile.id)}">
          <summary>${profileIdentity(profile)}${escapeText(profile.name)}
            <span class="profile-role">${names[profile.role]}${profile.enabled ? '' : ' · Archived'}</span></summary>
          ${profileForm(profile)}
          ${profile.role === 'child' ? `<details data-disclosure="profile-coins:${escapeText(profile.id)}"><summary>Coins and reward requests</summary>
            ${fields('pause_requests',profile.id,
              `<div class="profile-fields">${input('until','Pause requests until',profile.paused_until ? localDate(profile.paused_until) : '', 'datetime-local')}</div>`,
              'Save pause','profile-settings')}
            ${profile.paused_until > Date.now()/1000 ? button('resume','Resume reward requests',profile.id) : ''}
            ${fields('adjust',profile.id,`<div class="profile-fields">
              ${input('delta','Coin adjustment',0,'number','min="-9999" max="9999" required')}
              ${input('reason','Reason','','text','maxlength="240" required')}</div>`,'Adjust coins','profile-settings')}</details>` : ''}
        </details>`).join('')}</details>
      <details><summary>Chores</summary>${state.chores.map(chore => {
        const available = Object.entries(chore.availability || {}).filter(([,entry]) => entry.status === 'available').map(([id]) => id);
        const awardOptions = state.profiles.filter(profile => available.includes(profile.id)).map(profile =>
          `<label><input type="${chore.claim_mode === 'shared' ? 'radio' : 'checkbox'}" name="profile_ids" value="${escapeText(profile.id)}"> ${escapeText(profile.name)}</label>`).join('');
        const claims = chore.claims || [];
        return `<details><summary>${escapeText(chore.title)}</summary>${choreForm(chore)}
          ${chore.can_reset ? button('reopen','Open for next time',chore.id) : ''}
          ${awardOptions ? `<details><summary>Award chore credit</summary>${fields('manual_award',chore.id,awardOptions,'Award credit')}</details>` : ''}
          ${claims.length ? `<details><summary>Completion history</summary>${list(claims.map(claim =>
            row(`${escapeText(claim.name)} · ${time(claim.at)} · ${status[claim.status]} · ${money(claim.awarded_coins ?? claim.coins)}
              ${claim.rejection_reason ? `<p>${escapeText(claim.rejection_reason)}</p>` : ''}`,
              claim.status === 'approved' && claim.transaction_id ? button('reverse-claim','Undo approval',claim.id) : '')))}</details>` : ''}
          </details>`;
      }).join('')}
        <details><summary>Add chore</summary>${choreForm()}</details></details>
      <details><summary>Reward catalog</summary>${state.catalog.map(item =>
        `<details><summary>${escapeText(item.title)}${item.paused ? ' · Paused' : ''}</summary>${rewardForm(item)}
          ${button(item.paused ? 'unpause' : 'pause',item.paused ? 'Resume reward' : 'Pause reward',item.id)}
          ${button('retire','Retire reward',item.id)}</details>`).join('')}
        <details><summary>Add reward</summary>${rewardForm()}</details></details>`;
  }

  function localDate(seconds) {
    const date = new Date(seconds * 1000);
    return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
  }

  const careLabel = activity => `<strong>${careTypes[activity.care_type]}</strong>
    <p>${escapeText(activity.name)} · ${time(activity.at)} · ${careStatus[activity.status]}</p>`;

  function careForm(pet, activity) {
    const people = state.profiles.filter(profile => profile.role === 'parent' && profile.enabled ||
      activity && profile.role !== 'pet' && (profile.enabled || profile.id === activity.profile_id));
    if (!people.length) return '<p>Add an active adult profile to log care.</p>';
    const id = activity?.id || 'manual_' + [...crypto.getRandomValues(new Uint8Array(16))]
      .map(byte => byte.toString(16).padStart(2,'0')).join('');
    return fields(activity ? 'correct_pet_care' : 'save_pet_care', id,
      `<input type="hidden" name="pet_id" value="${escapeText(pet.id)}">` +
      select('profile_id','Care provided by',people.map(profile => [profile.id,profile.name]),activity?.profile_id) +
      select('care_type','Care activity',Object.entries(careTypes),activity?.care_type || 'feeding') +
      input('at',activity ? 'New completion time (optional, device time zone)' : 'Completion time (optional, device time zone)',
        '', 'datetime-local'), activity ? 'Save correction' : 'Record care');
  }

  function renderCareHistory() {
    const history = body.querySelector('#pet-care-history');
    if (!history) return;
    const profile = state.profiles.find(item => item.id === selected);
    const careDay = new Intl.DateTimeFormat('en-CA', {
      year:'numeric', month:'2-digit', day:'2-digit', timeZone:host.hass?.config?.time_zone || undefined
    });
    const records = (state.pet_care?.[selected] || []).filter(activity => {
      const parts = Object.fromEntries(careDay.formatToParts(new Date(activity.at))
        .map(({type,value}) => [type,value]));
      const day = [parts.year,parts.month,parts.day].join('-');
      return (!historyFilters.type || activity.care_type === historyFilters.type) &&
        (!historyFilters.from || day >= historyFilters.from) &&
        (!historyFilters.through || day <= historyFilters.through);
    });
    history.querySelector('.pet-care-results').innerHTML = records.length ? list(records.map(activity =>
      row(careLabel(activity),state.parent && activity.status !== 'voided'
        ? `<details><summary>Correct entry</summary>${careForm(profile,activity)}
            ${button('void-care','Void care entry',activity.id)}</details>` : ''))) : '<p>No matching care activity.</p>';
  }

  function petView(profile) {
    const species = Object.hasOwn(petSpecies, profile.species) ? petSpecies[profile.species] : petSpecies.other;
    const activities = state.pet_care?.[profile.id] || [];
    const current = activities.filter(activity => ['pending','approved'].includes(activity.status));
    const latest = new Map();
    for (const activity of current) {
      if (!latest.has(activity.care_type)) latest.set(activity.care_type,activity);
    }
    return `<section aria-label="Pet care">
      <p class="muted">${species} profile</p>
      <h4>Care summary</h4>${latest.size ? list([...latest.values()].map(activity => row(careLabel(activity)))) : '<p>No care has been recorded.</p>'}
      <h4>Recent activity</h4>${activities.length ? list(activities.slice(0,5).map(activity => row(careLabel(activity)))) : '<p>No recent pet care activity.</p>'}
      ${button('care-history','View activity history')}
      ${state.parent ? `<details><summary>Log care</summary>${careForm(profile)}</details>` : ''}
      <dialog id="pet-care-history" aria-labelledby="pet-care-history-title">
        <h4 id="pet-care-history-title">Care activity history</h4>
        <p>Filter dates use Home Assistant’s time zone.</p>
        ${select('type','Filter by activity',[['','All activities'],...Object.entries(careTypes)],historyFilters.type)}
        ${input('from','From date',historyFilters.from,'date')}
        ${input('through','Through date',historyFilters.through,'date')}
        <p class="pet-care-notice" role="status"></p>
        <div class="pet-care-results"></div>
        ${button('close-care-history','Close history')}
      </dialog>
    </section>`;
  }

  function draw() {
    const restoreHistory = body.querySelector('#pet-care-history')?.open;
    const profile = state?.profiles.find(item => item.id === selected && item.enabled);
    label.textContent = selected === 'settings' ? 'Parent settings' : profile?.name || 'Family Tasks';
    if (selected === 'settings') {
      body.innerHTML = state?.parent ? parentView() : '<p>Parent access required.</p>';
      return;
    }
    const switcher = `<nav class="profile-nav" aria-label="Switch profile">${state.profiles.filter(item => item.enabled).map(item =>
      button('profile',`${profileIdentity(item)}${escapeText(item.name)}`,item.id)).join('')}</nav>`;
    const taskView = profile?.role === 'child' ? childView(profile) : profile?.role === 'parent' ?
      `<h4>To-do</h4>${profile.todo_entity ? fields('add_todo','',input('summary','New item','','text','maxlength="240" required'),'Add item') + list(todos.map(item => row(
        `<label><input type="checkbox" data-todo="${escapeText(item.uid)}" ${item.status === 'completed' ? 'checked' : ''}> ${escapeText(item.summary)}</label>`))) : '<p>No Home Assistant to-do list is linked.</p>'}` : profile?.role === 'pet' ? petView(profile) : '';
    body.innerHTML = switcher + taskView;
    const history = body.querySelector('#pet-care-history');
    if (restoreHistory && history) {
      renderCareHistory();
      history.showModal();
    }
  }

  async function loadTodos(profile) {
    todos = [];
    if (profile?.role !== 'parent' || !profile.todo_entity) return;
    const result = await send({type:'call_service',domain:'todo',service:'get_items',
      target:{entity_id:profile.todo_entity},service_data:{status:['needs_action','completed']},return_response:true});
    todos = result?.response?.[profile.todo_entity]?.items || [];
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    const historyNotice = body.querySelector('#pet-care-history[open] .pet-care-notice');
    notice.textContent = '';
    if (historyNotice) historyNotice.textContent = '';
    dialog.setAttribute('aria-busy','true');
    try { await task(); }
    catch (error) { (historyNotice || notice).textContent = error.message || 'The change could not be saved.'; }
    finally { busy = false; dialog.removeAttribute('aria-busy'); }
  }

  function drawPreservingDetails() {
    const details = [...body.querySelectorAll('details')];
    const disclosure = item => item.dataset.disclosure || item.firstElementChild.textContent;
    const expanded = details.map(item => [disclosure(item), item.open]);
    draw();
    const remaining = [...expanded];
    for (const item of body.querySelectorAll('details')) {
      const index = remaining.findIndex(([title]) => title === disclosure(item));
      if (index >= 0) item.open = remaining.splice(index,1)[0][1];
    }
  }

  async function act(op, data) {
    await pending;
    const userId = identity;
    const next = await send({type:'family_hub/dashboard_tasks/act',op,data});
    if (stopped || userId !== identity) return;
    state = next;
    drawRibbon();
    drawPreservingDetails();
    notice.textContent = 'Saved.';
  }

  async function useButton(target) {
    const {action,key} = target.dataset;
    if (action === 'profile' || action === 'settings') {
      body.querySelector('#pet-care-history[open]')?.close();
      historyFilters = {type:'', from:'', through:''};
      selected = action === 'settings' ? 'settings' : key;
      tab = 'chores';
      todos = [];
      if (!dialog.open) dialog.showModal();
      await refresh(true);
      if (!state) throw new Error('Could not load Family Tasks.');
      if (selected === 'settings' && state.parent) {
        const account = identity;
        const [profileAccounts, displayAccounts] = await Promise.allSettled([
          send({type:'family_hub/list_users'}),
          send({type:'family_hub/dashboard_tasks/kiosk_users'})
        ]);
        if (stopped || account !== identity) return;
        if (profileAccounts.status === 'rejected') throw new Error('Could not load profile-linking accounts.');
        users = profileAccounts.value.users;
        kioskUsers = displayAccounts.status === 'fulfilled' ? displayAccounts.value.users : undefined;
      } else {
        draw();
        await loadTodos(state.profiles.find(item => item.id === selected));
      }
      draw();
    } else if (action === 'care-history') {
      renderCareHistory();
      body.querySelector('#pet-care-history').showModal();
    } else if (action === 'close-care-history') {
      body.querySelector('#pet-care-history').close();
    } else if (action === 'void-care') {
      if (window.confirm('Void this care entry? The chore and its points will stay as recorded.')) {
        await act('void_pet_care',{pet_id:selected,item_id:key});
      }
    } else if (action === 'tab') {
      tab = key;
      draw();
      body.querySelector('[data-action="tab"][aria-pressed="true"]')?.focus();
    } else if (action === 'retire') {
      if (window.confirm('Remove this reward from the catalog? Existing requests will stay in history.')) {
        await act('retire_reward',{item_id:key});
      }
    } else if (action === 'reopen-all') {
      const {occurrences,excluded} = resetSelection();
      const count = occurrences.length;
      const message = `Reset ${count} approved manual ${count === 1 ? 'chore' : 'chores'}? Points and history will stay. ` +
        `Excluded due to pending approvals: ${excluded}. Automatic schedules will stay unchanged.`;
      if (count && window.confirm(message)) await act('reopen_all',{occurrences});
    } else if (action === 'approve-all-claims') {
      const claim_ids = [...body.querySelectorAll('[data-action="approve-claim"]')].map(item => item.dataset.key);
      if (claim_ids.length && window.confirm(`Approve ${claim_ids.length} pending ${claim_ids.length === 1 ? 'claim' : 'claims'}?`)) {
        await act('review_claims',{claim_ids,decision:'approve'});
      }
    } else if (action === 'reverse-claim') {
      if (window.confirm('Undo this approval and remove its coin award?')) {
        await act('review_claims',{claim_ids:[key],decision:'reverse'});
      }
    } else {
      const chore = state.chores.find(item => item.id === key);
      const ops = {
        submit:['submit',{profile_id:selected,item_id:key,occurrence:chore?.occurrence ?? 0,
          ...(action === 'submit' && chore?.claim_mode ? {request_id:newRequestId()} : {})}],
        'approve-claim':['review_claims',{claim_ids:[key],decision:'approve'}],
        request:['request',{profile_id:selected,item_id:key}],
        reopen:['reopen',{item_id:key,occurrence:state.chores.find(item => item.id === key)?.occurrence ?? 0}],
        approve:['review_reward',{item_id:key,decision:'approve'}],
        decline:['review_reward',{item_id:key,decision:'decline'}],
        fulfill:['review_reward',{item_id:key,decision:'fulfill'}],
        pause:['pause_reward',{item_id:key,paused:true}],
        unpause:['pause_reward',{item_id:key,paused:false}],
        resume:['pause_requests',{profile_id:key,until:null}]
      };
      if (ops[action]) await act(...ops[action]);
    }
  }

  const onClick = event => {
    const target = event.target.closest('[data-action]');
    if (target) run(() => useButton(target));
  };
  buttons.onclick = previews.onclick = body.onclick = onClick;
  body.onchange = event => {
    const box = event.target;
    if (box.name === 'role' && box.form?.dataset.operation === 'save_profile') {
      const pet = box.value === 'pet';
      box.form.querySelector('[data-pet-fields]').hidden = !pet;
      box.form.querySelector('[data-human-fields]').hidden = pet;
      box.form.querySelector('[data-adult-fields]').hidden = box.value !== 'parent';
      return;
    }
    if (box.form?.dataset.operation === 'save_chore') {
      const form = box.form;
      if (box.name === 'claim_mode') {
        const repeatable = box.value === 'repeatable';
        form.querySelector('[data-repeatable]').hidden = !repeatable;
        form.querySelector('[data-recurrence]').hidden = repeatable;
        form.elements.interval_days.disabled = repeatable || form.elements.recurrence.value !== 'interval';
      }
      if (box.name === 'recurrence') {
        form.querySelector('[data-weekdays]').hidden = box.value !== 'weekdays';
        form.querySelector('[data-interval]').hidden = box.value !== 'interval';
        form.elements.interval_days.disabled = box.value !== 'interval';
      }
      if (box.name === 'all_children') form.querySelector('[data-assigned-profiles]').hidden = box.checked;
    }
    if (box.name === 'category' && box.form?.dataset.operation === 'save_chore') {
      box.form.querySelector('[data-care-fields]').hidden = box.value !== 'pet';
      return;
    }
    if (box.closest('#pet-care-history') && !box.form && Object.hasOwn(historyFilters,box.name)) {
      historyFilters[box.name] = box.value;
      renderCareHistory();
      return;
    }
    if (!box.dataset.todo) return;
    if (busy) { box.checked = !box.checked; return; }
    const profile = state.profiles.find(item => item.id === selected);
    const checked = box.checked;
    run(async () => {
      try {
        await send({type:'call_service',domain:'todo',service:'update_item',target:{entity_id:profile.todo_entity},
          service_data:{item:box.dataset.todo,status:checked ? 'completed' : 'needs_action'}});
        await loadTodos(profile);
        draw();
      } catch (error) {
        box.checked = !checked;
        throw error;
      }
    });
  };
  body.onsubmit = event => {
    event.preventDefault();
    const form = event.target;
    const op = form.dataset.operation;
    if (!op) return;
    const data = Object.fromEntries(new FormData(form));
    if (op === 'add_todo') {
      const profile = state.profiles.find(item => item.id === selected);
      const summary = data.summary.trim();
      if (!summary) return;
      run(async () => {
        await send({type:'call_service',domain:'todo',service:'add_item',target:{entity_id:profile.todo_entity},
          service_data:{item:summary}});
        await loadTodos(profile);
        draw();
      });
      return;
    }
    if (form.dataset.key) data[['save_profile','pause_requests','adjust'].includes(op) ? 'profile_id' : 'item_id'] = form.dataset.key;
    for (const field of ['coins','delta']) if (field in data) data[field] = Number(data[field]);
    if (op === 'save_profile') {
      data.enabled = !form.elements.archived?.checked;
      delete data.archived;
      if (data.role === 'pet') {
        data.avatar = data.pet_avatar;
        delete data.todo_entity;
      } else {
        delete data.species;
        if (data.role === 'child' && !form.dataset.key) delete data.todo_entity;
      }
      delete data.pet_avatar;
      for (const key of ['ha_user_id','todo_entity','icon']) if (!data[key]) delete data[key];
    }
    if (op === 'save_chore') {
      if (data.category === 'pet' && !data.subject_profile_id) {
        notice.textContent = 'Choose an active pet for this chore.';
        return;
      }
      if (data.category !== 'pet') data.subject_profile_id = data.care_type = null;
      data.assigned_profiles = form.elements.all_children.checked ? null : new FormData(form).getAll('assigned_profiles');
      data.requires_approval = form.elements.requires_approval.checked;
      if (data.claim_mode === 'repeatable') data.recurrence = 'immediate';
      data.weekdays = data.recurrence === 'weekdays' ? new FormData(form).getAll('weekdays').map(Number) : [];
      data.interval_days = data.recurrence === 'interval' ? Number(data.interval_days) : 1;
      delete data.all_children;
      delete data.category;
    }
    if (op === 'save_pet_care' || op === 'correct_pet_care') {
      if (data.at) data.at = new Date(data.at).toISOString();
      else delete data.at;
    }
    if (op === 'pause_requests') data.until = data.until ? Math.floor(new Date(data.until).getTime()/1000) : null;
    if (op === 'set_kiosk') data.user_id ||= null;
    if (op === 'reject_claim') {
      run(() => act('review_claims',{claim_ids:[data.item_id],decision:'reject',reason:data.reason}));
      return;
    }
    if (op === 'manual_award') {
      const chore = state.chores.find(item => item.id === data.item_id);
      data.profile_ids = new FormData(form).getAll('profile_ids');
      if (!data.profile_ids.length) {
        notice.textContent = 'Select at least one child to award credit.';
        return;
      }
      if (!window.confirm(`Award ${chore.coins} ${chore.coins === 1 ? 'coin' : 'coins'} each to ${data.profile_ids.length} selected?`)) return;
      data.occurrence = chore.occurrence;
      data.request_id = newRequestId();
    }
    run(() => act(op,data));
  };
  const timer = window.setInterval(() => { if (!busy) refresh(true); }, 20000);
  return {refresh, stop() { stopped = true; window.clearInterval(timer); }};
}

// Keep a chronological prefix. Reserve a button only if the full list cannot fit.
function visibleWeekEvents(heights, available, buttonHeight, gap) {
  let used = 0, withButton = 0;
  for (let i = 0; i < heights.length; i++) {
    used += heights[i] + (i ? gap : 0);
    if (used > available) return withButton;
    if (used + gap + buttonHeight <= available) withButton = i + 1;
  }
  return heights.length;
}

function mount(root, host) {
  const document = {getElementById: id => root.getElementById(id)};
  const configStatus = document.getElementById('config-status');
  configStatus.textContent = host.configWarnings.join(' ');
  configStatus.hidden = !host.configWarnings.length;
  const weekDays = document.getElementById('week-days');
  const weekLimit = {compact:300, balanced:420, spacious:600}[host.config.week_height];
  weekDays.classList.toggle('bounded', Boolean(weekLimit));
  const monthGrid = document.getElementById('month-grid');
  const dayDetails = document.getElementById('day-details');
  const weekDetails = document.getElementById('week-day-details');
  const recipeDialog = document.getElementById('recipe-details');
  const recipeContent = recipeDialog.querySelector('.recipe-content');
  const closeRecipe = recipeDialog.querySelector('button');
  const recipeDetailsCache = new Map();
  let recipeRequest = 0;
  let recipeTrigger;
  const pauseIdle = () => {
    (window.familyHubRecipeDialogs ??= new Set()).add(recipeDialog);
  };
  function resumeIdle() {
    window.familyHubRecipeDialogs?.delete(recipeDialog);
  }
  closeRecipe.onclick = () => recipeDialog.close();
  recipeDialog.addEventListener('close', () => {
    if (recipeDialog.open) return;
    recipeRequest++;
    resumeIdle();
    if (recipeTrigger?.isConnected) recipeTrigger.focus();
    else if (weekDetails.open) weekDetails.querySelector('button').focus();
    else root.querySelector('[data-day][aria-expanded="true"]')?.focus();
  });
  let weekDetailDate = null;
  let briefingResponse;
  let briefingPending;
  let briefingError;
  let briefingSubscription;
  let briefingState;
  const firstDay = host.config.week_start === 'sunday' ? 0 : 1;
  const dateLabel = (date, options) => displayDate(host,date,options);
  const weekdayLabels = () => DAYS.map((_,index) =>
    dateLabel(new Date(Date.UTC(2023,0,1 + firstDay + index)),{weekday:'short'}));
  let weekdays = weekdayLabels();
  let zone = host.hass?.config?.time_zone;
  let time = calendarTime(zone, host);
  let today = time.dayAt(Date.now());
  const currentWeek = () => addDays(today, -weekOffset(today, firstDay));
  const weekFormat = () => regionalFormatter(host,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  let weekLabel = weekFormat();
  const localeKey = () => JSON.stringify([host.hass?.locale?.language,host.hass?.locale?.time_format,
    host.hass?.language,host.hass?.config?.language,host.hass?.config?.country]);
  let lastLocale = localeKey();
  let browsedWeek = null;
  let weekStart = currentWeek();
  let weekDates = weekdays.map((_, index) => addDays(weekStart, index));
  let monthView = host.config.default_view !== 'week';
  let kitchenView = host.config.default_view === 'kitchen';
  let kitchenCoverage = '';
  let kitchenCalendarFailed = false;
  const kitchen = document.getElementById('kitchen');
  const kitchenButton = document.getElementById('kitchen-view');
  kitchenButton.hidden = !host.config.kitchen;
  let month = monthDate(today);
  let selectedDay = host.config.default_view === 'month_details' ? today.getUTCDate() : null;
  let calendarEvents = [];
  let dinnerOutsideView = null;
  let mealieSettings = host.config.mealie;
  let mealieSetup;

  function loadMealieSettings() {
    if (host.config.mealie) return;
    const hass = host.hass;
    if (!hass || mealieSetup) return;
    const pending = Promise.resolve().then(() => hass.callWS({
      type:'family_hub/mealie_read', operation:'settings'
    })).then(settings => {
      if (mealieSetup !== pending) return;
      if (!host.config.calendars.includes(settings?.calendar)) {
        renderKitchenMeals();
        return;
      }
      const links = settings.url ? normalizeMealie({
        ...settings, config_entry_id:'integration'
      }, host.config.calendars, []) : null;
      mealieSettings = {
        calendar:settings.calendar, base:links?.base, group:links?.group, browse:settings.browse === true
      };
      loadCalendar();
    }).catch(() => {
      if (mealieSetup === pending) renderKitchenMeals();
    });
    mealieSetup = pending;
  }

  async function readMealie(operation, value, page = 1, day) {
    if (!host.config.mealie) return host.hass.callWS({
      type:'family_hub/mealie_read', operation, value, page, calendar:mealieSettings.calendar, ...(day ? {day} : {})
    });
    const data = operation === 'mealplan'
      ? {start_date:value, end_date:value}
      : {recipe_id:value};
    const message = await host.hass.callWS({
      type:'call_service', domain:'mealie', service:operation === 'mealplan' ? 'get_mealplan' : 'get_recipe',
      return_response:true, service_data:{config_entry_id:mealieSettings.config_entry_id, ...data}
    });
    return message?.response;
  }
  const forecasts = new Map();
  let subscription;
  const weatherStatus = document.getElementById('weather-status');
  const weatherEntity = () => host.hass?.states[host.config.weather_entity];
  const temperatureUnit = () => weatherEntity()?.attributes.temperature_unit
    ?? host.hass?.config?.unit_system?.temperature;
  let lastTemperature;
  const rainUnits = () => [weatherEntity()?.attributes.precipitation_unit,
    host.hass?.config?.unit_system?.accumulated_precipitation];
  let lastUnit;
  let lastRainUnits;

  // Only the fixed space below the date is observed. Hiding chips cannot resize it.
  const monthObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const {target, contentRect} of entries) {
      if (!contentRect.height) continue;
      const more = target.lastElementChild;
      const count = target.childElementCount - 1;
      const gap = parseFloat(getComputedStyle(target).rowGap);
      const step = parseFloat(getComputedStyle(target.firstElementChild).height) + gap;
      const visible = count * step <= contentRect.height + gap ? count :
        Math.max(0, Math.floor((contentRect.height - parseFloat(getComputedStyle(more).height)) / step));
      for (let i = 0; i < count; i++) target.children[i].hidden = i >= visible;
      more.hidden = visible === count;
      more.textContent = '+' + (count - visible) + ' more';
    }
  }) : null;

  function monthEvents(events, sized) {
    if (sized && monthObserver && events.length) {
      return `<span class="month-events">${eventCards(events, 'span')}<small hidden></small></span>`;
    }
    return eventCards(events.slice(0, 3), 'span') +
      (events.length > 3 ? `<small>+${events.length - 3} more</small>` : '');
  }

  function redrawCalendar(refreshEvents = true) {
    const active = root.activeElement?.dataset;
    renderCalendar(refreshEvents);
    updateHouseholdWidgets();
    if (active?.forecast !== undefined) weekDays.querySelector(`[data-forecast="${active.forecast}"]`)?.focus();
    if (active?.weekDay !== undefined) weekDays.querySelector(`[data-week-day="${active.weekDay}"]`)?.focus();
    if (active?.day !== undefined) monthGrid.querySelector(`[data-day="${active.day}"]`)?.focus({preventScroll:true});
  }

  function stopWeather() {
    const previous = subscription;
    subscription = undefined;
    forecasts.clear();
    if (previous?.unsubscribe) Promise.resolve().then(previous.unsubscribe).catch(() => {});
  }

  function startWeather() {
    const id = host.config.weather_entity;
    const connection = host.hass?.connection;
    if (!host.isConnected || !id || !connection || (subscription?.connection === connection && subscription.zone === zone)) return;
    stopWeather();
    const current = {connection, zone};
    redrawCalendar(false);
    subscription = current;
    weatherStatus.textContent = 'Loading daily forecast…';
    weatherStatus.hidden = false;
    Promise.resolve().then(() => connection.subscribeMessage(message => {
      if (subscription !== current) return;
      forecasts.clear();
      for (const forecast of Array.isArray(message?.forecast) ? message.forecast : []) {
        if (!forecast || typeof forecast.datetime !== 'string') continue;
        const instant = Date.parse(forecast.datetime);
        if (!Number.isFinite(instant) || (!forecast.condition && !Number.isFinite(forecast.temperature)
          && !Number.isFinite(forecast.templow) && !precipitation(forecast).label)) continue;
        const key = /^\d{4}-\d{2}-\d{2}$/.test(forecast.datetime)
          ? forecast.datetime : dateKey(time.dayAt(instant));
        forecasts.set(key, forecast);
      }
      weatherStatus.textContent = forecasts.size ? '' : 'Daily forecast unavailable.';
      weatherStatus.hidden = Boolean(forecasts.size);
      redrawCalendar(false);
    }, {type:'weather/subscribe_forecast', entity_id:id, forecast_type:'daily'}))
      .then(unsubscribe => {
        if (subscription === current) current.unsubscribe = unsubscribe;
        else return unsubscribe();
      })
      .catch(() => {
        if (subscription !== current) return;
        weatherStatus.textContent = 'Daily forecast unavailable for the selected weather entity.';
        weatherStatus.hidden = false;
        redrawCalendar(false);
      });
  }

  function precipitation(forecast) {
    const probability = forecast.precipitation_probability;
    const chance = Number.isFinite(probability) && probability >= 0 && probability <= 100 ? probability : null;
    const [entityUnit, preference] = rainUnits();
    const source = forecast.precipitation_unit ?? entityUnit ?? preference;
    const target = ['in','mm'].includes(preference) ? preference : source;
    const depth = forecast.precipitation;
    let amount = '';
    if (Number.isFinite(depth) && depth >= 0 && ['in','mm'].includes(source)) {
      const value = source === target ? depth : target === 'in' ? depth / 25.4 : depth * 25.4;
      const digits = target === 'in' ? 2 : 1;
      const rounded = Number(value.toFixed(digits));
      amount = (value > 0 && !rounded ? (digits === 2 ? '<0.01' : '<0.1') : rounded) + ' ' + target;
    }
    const label = [chance !== null && `Precipitation chance ${chance}%`, amount && `Accumulation ${amount}`]
      .filter(Boolean).join(' · ');
    if (!chance && !(amount && depth > 0)) return {label,markup:''};
    const bar = chance === null ? '' : `<span class="precip-chance"><i style="--chance:${chance}%"></i>${chance}%</span>`;
    const markup = `<span class="precip" role="img" aria-label="${escapeText(label)}">${bar}${amount ? `<span>${escapeText(amount)}</span>` : ''}</span>`;
    return {label,markup};
  }

  function forecastMarkup(date, index, forecast) {
    const high = forecast.temperature;
    const low = forecast.templow;
    const isToday = +date === +today;
    const current = weatherEntity()?.attributes.temperature;
    const position = isToday ? temperaturePosition(current, high, low) : null;
    const unit = temperatureUnit();
    const stops = Number.isFinite(low) && Number.isFinite(high)
      ? comfortStops(Math.min(low,high),Math.max(low,high),unit,host.config.temperature_comfort) : '';
    const gradientStyle = 'background:linear-gradient(to '+(index === null ? 'right' : 'top')+','+stops+')';
    const temperatureLabel = unit ? ' '+escapeText(unit) : ' degrees';
    const temperature = (name, value) => Number.isFinite(value)
      ? `<span aria-label="${name} ${value}${temperatureLabel}">${value}${escapeText(unit ?? '°')}</span>` : '';
    const range = Number.isFinite(high) && Number.isFinite(low)
      ? `<span class="range" style="${gradientStyle}" aria-hidden="true">
        ${isToday ? `<span class="current" data-high="${high}" data-low="${low}" ${position === null ? 'hidden' : ''} style="--position:${position ?? 50}%"></span>` : ''}
      </span>` : '';
    const rain = precipitation(forecast).markup;
    const highLabel = temperature('High', high);
    const lowLabel = temperature('Low', low);
    if (index === null) {
      return `<div class="weather horizontal" aria-label="Daily forecast">
        <div class="forecast-condition">${weatherIcon(forecast, true)}<span>${escapeText(weatherCondition(forecast.condition))}</span></div>
        ${highLabel || lowLabel ? `<div class="forecast-temperatures">${lowLabel}${range}${highLabel}</div>` : ''}
        ${rain}
      </div>`;
    }
    return `<div class="weather" aria-label="Daily forecast">
      <button class="weather-button" type="button" data-forecast="${index}" aria-haspopup="dialog"
        aria-label="Forecast for ${weekdays[index]} ${date.getUTCDate()}">${weatherIcon(forecast)}</button>
      ${highLabel}${range}${lowLabel}${rain}
    </div>`;
  }
  let request = 0;
  let expanded = host.config.ribbon_default !== 'collapsed';
  const status = document.getElementById('status');
  const report = message => { status.textContent = message; status.hidden = !message; };
  const calendarStatus = document.getElementById('calendar-status');
  const controls = document.getElementById('quick-controls');
  const toggle = document.getElementById('quick-toggle');
  const previews = document.getElementById('quick-previews');
  const previewLabels = host.config.actions.map(id => {
    const appearance = host.config.action_appearance?.[id] ?? {};
    const button = window.document.createElement('button');
    button.className = 'quick-preview';
    button.type = 'button';
    button.setAttribute('aria-controls', controls.id);
    button.setAttribute('aria-expanded', 'false');
    const icon = window.document.createElement('ha-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.icon = isIcon(appearance.icon) ? appearance.icon : ACTION_ICONS[domainOf(id)];
    const label = window.document.createElement('span');
    label.textContent = actionName(appearance, null, id);
    button.setAttribute('aria-label', `Expand Quick Actions: ${label.textContent}`);
    button.append(icon, label);
    button.onclick = () => {
      expanded = true;
      updateRibbon();
      toggle.focus();
    };
    previews.append(button);
    return {id, appearance, button, label};
  });

  function updateRibbon() {
    controls.hidden = !expanded;
    previews.hidden = expanded || !previewLabels.length;
    toggle.textContent = expanded ? '▾ Quick Actions' : '▸ Quick Actions';
    toggle.setAttribute('aria-expanded', String(expanded));
  }
  toggle.onclick = () => { expanded = !expanded; updateRibbon(); };
  toggle.parentElement.onclick = event => {
    if (expanded || event.target.closest('button')) return;
    expanded = true;
    updateRibbon();
    toggle.focus();
  };
  updateRibbon();

  const legend = document.getElementById('calendar-legend');
  const otherDialog = document.getElementById('other-calendars');
  const otherList = document.getElementById('other-calendar-list');
  const create = tag => window.document.createElement(tag);
  const colors = new Map(host.config.calendars.map((id, index) => [id, calendarColor(host.config, id, index)]));
  const primaryOrder = (host.config.pinned_calendars ?? host.config.calendars).slice(0, host.config.calendar_legend_max);
  const pins = new Set(primaryOrder);
  const hiddenCalendars = host.hiddenCalendars;
  let isolatedCalendar = host.calendarFilterIsolation ?? null;
  let legacyFilter = host.config.pinned_calendars === undefined &&
    (host.calendarFilterLegacy ?? !hiddenCalendars.size);
  const isVisible = id => !hiddenCalendars.has(id);
  const legendItems = Array.from(colors, ([id, color]) => {
    const item = create('li');
    const button = create('button');
    const label = create('span');
    button.type = 'button';
    button.style.setProperty('--event-color', color);
    button.style.setProperty('--legend-ink', calendarInk(color));
    label.className = 'legend-label';
    label.textContent = id;
    button.append(label);
    item.append(button);
    legend.append(item);

    const row = create('label');
    const checkbox = create('input');
    checkbox.type = 'checkbox';
    const swatch = create('span');
    swatch.className = 'calendar-swatch';
    swatch.style.setProperty('--event-color', color);
    const name = create('span');
    name.textContent = id;
    row.append(checkbox, swatch, name);
    otherList.append(row);

    button.onclick = () => {
      if (legacyFilter) {
        isolatedCalendar = isolatedCalendar === id ? null : id;
        hiddenCalendars.clear();
        if (isolatedCalendar) {
          for (const calendar of colors.keys()) {
            if (calendar !== id) hiddenCalendars.add(calendar);
          }
        }
        applyCalendarFilter();
      } else {
        setCalendarVisibility(id, !isVisible(id));
        applyCalendarFilter();
      }
    };
    checkbox.onchange = () => {
      legacyFilter = false;
      setCalendarVisibility(id, checkbox.checked);
      applyCalendarFilter();
    };
    return {id, item, button, label, row, checkbox, name};
  });
  const otherItem = create('li');
  const otherButton = create('button');
  otherButton.id = 'other-calendars-button';
  otherButton.type = 'button';
  otherButton.setAttribute('aria-haspopup', 'dialog');
  otherButton.setAttribute('aria-controls', otherDialog.id);
  otherButton.onclick = () => otherDialog.showModal();
  const otherLabel = create('span');
  otherLabel.className = 'legend-label';
  otherButton.append(otherLabel);
  otherItem.append(otherButton);
  // Keep the overflow control out of the legend when there are no overflow calendars.
  let overflow = [];
  legend.hidden = !host.config.show_legend || !legendItems.length;

  function setCalendarVisibility(id, visible) {
    if (visible) hiddenCalendars.delete(id);
    else hiddenCalendars.add(id);
  }

  function updateCalendarControls() {
    for (const {id, button, checkbox} of legendItems) {
      const visible = isVisible(id);
      button.setAttribute('aria-pressed', String(legacyFilter ? id === isolatedCalendar : visible));
      button.toggleAttribute('data-inactive', !visible);
      button.toggleAttribute('data-isolated', legacyFilter && id === isolatedCalendar);
      checkbox.checked = visible;
    }
    if (overflow.length) {
      const visible = overflow.filter(({id}) => isVisible(id)).length;
      otherLabel.textContent = 'Other ('+visible+'/'+overflow.length+')';
      otherButton.setAttribute('aria-label', 'Other Calendars ('+visible+'/'+overflow.length+' visible)');
    }
  }

  function applyCalendarFilter() {
    host.calendarFilterLegacy = legacyFilter;
    host.calendarFilterIsolation = legacyFilter ? isolatedCalendar : null;
    host.saveCalendarFilter();
    updateCalendarControls();
    redrawCalendar();
    updateBriefings();
  }

  function setAllCalendarVisibility(visible) {
    legacyFilter = false;
    for (const {id} of legendItems) setCalendarVisibility(id, visible);
    applyCalendarFilter();
  }

  document.getElementById('show-all-calendars').onclick = () => setAllCalendarVisibility(true);
  document.getElementById('hide-all-calendars').onclick = () => setAllCalendarVisibility(false);

  const itemsById = new Map(legendItems.map(item => [item.id, item]));
  const candidates = primaryOrder.map(id => itemsById.get(id));
  for (const {item} of candidates) legend.append(item);
  let lastLegendWidth;
  function layoutLegend() {
    if (legend.hidden) return;
    const active = root.activeElement;
    const width = legend.clientWidth;
    lastLegendWidth = width;
    for (const {item} of candidates) item.hidden = false;
    // Reserve space for the largest count so filtering never shifts legend items.
    otherLabel.textContent = 'Other ('+legendItems.length+'/'+legendItems.length+')';
    legend.append(otherItem);
    const gap = parseFloat(window.getComputedStyle(legend).columnGap) || 0;
    const widths = candidates.map(({item}) => item.getBoundingClientRect().width + gap);
    const total = widths.reduce((sum, size) => sum + size, 0);
    const needsOverflow = candidates.length !== legendItems.length || (width && total - gap > width);
    let remaining = needsOverflow && width ? width - otherItem.getBoundingClientRect().width : Infinity;
    for (const [index, {item}] of candidates.entries()) {
      item.hidden = remaining < widths[index];
      if (!item.hidden) remaining -= widths[index];
    }
    overflow = legendItems.filter(({item, row, id}) => {
      item.hidden ||= !pins.has(id);
      row.hidden = !item.hidden;
      return item.hidden;
    });
    if (!overflow.length) {
      if (otherDialog.open) otherDialog.close();
      otherItem.remove();
      if (active === otherButton) candidates[0]?.button.focus();
    } else if (active?.parentElement.hidden && legend.contains(active)) {
      otherButton.focus();
    }
    updateCalendarControls();
  }

  const legendObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (lastLegendWidth !== legend.clientWidth) layoutLegend();
  }) : null;
  layoutLegend();

  function dayEvents(date, calendar) {
    const start = time.midnight(date);
    const next = time.midnight(addDays(date, 1));
    const pending = [...confirmedEvents.values()].map(({event}) => event);
    return [...calendarEvents, ...pending].filter(event => (calendar === undefined ? isVisible(event.calendarId) : !calendar || event.calendarId === calendar)
      && event.start < next && event.end > start).sort((a,b) => a.start-b.start);
  }

  function eventsOn(date, week = false) {
    const events = dayEvents(date);
    // Stable partition preserves chronological order and calendar order for ties.
    if (week) events.sort((a,b) => Number(b.allDay) - Number(a.allDay));
    return events.map(event => [event.summary, colors.get(event.calendarId), {weekLabel:week ? time.weekLabel(event,date,host.config.week_event_time) : '',
        past:event.end.getTime() <= Date.now(), time:time.when(event.start, event.end, date, event.allDay),
        location:event.location, description:event.description, calendarId:event.calendarId}]);
  }

  const confirmedEvents = new Map();
  const eventKey = event => JSON.stringify([
    event.calendarId, event.allDay, +event.start, +event.end,
    event.summary, event.description ?? '', event.location ?? '',
  ]);
  let retryTimer;
  let midnightTimer;
  const endpoint = value => value.dateTime ? new Date(value.dateTime) : time.midnight(new Date(value.date));

  function scheduleCalendarRefresh() {
    window.clearTimeout(retryTimer);
    if (!confirmedEvents.size) return;
    const next = Math.min(...[...confirmedEvents.values()].map(entry => entry.next));
    retryTimer = window.setTimeout(() => {
      for (const [key, entry] of confirmedEvents) {
        if (entry.next > Date.now()) continue;
        const delay = entry.delays.shift();
        if (delay) entry.next = Date.now() + delay;
        else confirmedEvents.delete(key);
      }
      loadCalendar();
      scheduleCalendarRefresh();
    }, Math.max(0, next - Date.now()));
  }

  const assistant = mountAssistant(root, host, ({calendar_id: calendarId, event: fields}) => {
    if (fields && colors.has(calendarId)) {
      const allDay = Boolean(fields.start_date);
      const event = {
        calendarId, allDay, summary:fields.summary, description:fields.description, location:fields.location,
        start:endpoint({date:fields.start_date, dateTime:fields.start_date_time}),
        end:endpoint({date:fields.end_date, dateTime:fields.end_date_time}),
      };
      const key = eventKey(event);
      // The provider can return a matching event before the confirmation response arrives.
      if (!calendarEvents.some(item => eventKey(item) === key)) {
        confirmedEvents.set(key, {event, next:Date.now() + 2000, delays:[3000, 10000, 15000, 30000]});
        scheduleCalendarRefresh();
      }
    }
    loadCalendar();
  });
  function mergeDateRanges(ranges) {
    const merged = [];
    for (const [from,to] of ranges.sort(([a],[b]) => a-b)) {
      const previous = merged.at(-1);
      if (!previous || from > previous[1]) merged.push([from,to]);
      else if (to > previous[1]) previous[1] = to;
    }
    return merged;
  }

  let recoveryTimer, recoveryDelay = 30000;
  let finishBatch, refreshQueued = false;
  let lastRanges = new Map();
  const timedOut = Symbol('calendar timeout');

  function stopBatch() {
    window.clearTimeout(recoveryTimer);
    finishBatch?.();
    finishBatch = undefined;
    refreshQueued = false;
  }

  function refreshWhenIdle() {
    if (finishBatch) refreshQueued = true;
    else loadCalendar();
  }

  async function loadCalendar() {
    const current = ++request;
    stopBatch();
    const {hass, config} = host;
    const nextZone = hass?.config?.time_zone;
    if (nextZone !== zone) {
      lastRanges.clear();
      zone = nextZone;
      time = calendarTime(zone, host);
      calendarEvents = [];
      confirmedEvents.clear();
      scheduleCalendarRefresh();
    }
    const newToday = time.dayAt(Date.now());
    if (+today !== +newToday) {
      if (+month === +monthDate(today)) {
        if (selectedDay === today.getUTCDate()) {
          month = monthDate(newToday);
          selectedDay = newToday.getUTCDate();
        } else if (selectedDay === null) {
          month = monthDate(newToday);
        }
      }
      today = newToday;
    }
    window.clearTimeout(midnightTimer);
    if (host.isConnected) {
      const nextMidnight = +time.midnight(addDays(today, 1));
      midnightTimer = window.setTimeout(loadCalendar, Math.max(1, nextMidnight - Date.now()));
    }
    const nextWeekStart = browsedWeek ?? currentWeek();
    if (+weekStart !== +nextWeekStart) {
      weekStart = nextWeekStart;
      weekDates = weekdays.map((_, index) => addDays(weekStart, index));
    }
    redrawCalendar();
    if (kitchenCoverage !== dateKey(today)) renderKitchenMeals();
    updateKitchenLunch();
    updateLunchClock();
    startWeather();
    if (!hass) return;
    assistant.refresh();
    if (config.calendars.length) loadMealieSettings();
    if (!config.calendars.length) {
      calendarStatus.textContent = 'Choose calendars in Family Hub → Configure → Calendars or in the card editor.';
      return;
    }
    const weekEnd = addDays(weekStart, 7);
    const monthEnd = monthDate(month, 1);
    const start = new Date(Math.min(weekStart, month));
    const end = new Date(Math.max(weekEnd, monthEnd));
    // Fetch each visible range independently to avoid pulling events between distant months.
    const ranges = month < weekEnd && monthEnd > weekStart ? [[start,end]] : [[weekStart,weekEnd],[month,monthEnd]];
    calendarStatus.textContent = 'Loading events…';
    // HA callApi does not expose cancellation. Bound the entire batch, including
    // out-of-range dinner requests. Superseded results cannot update this view.
    const deadline = new Promise(resolve => {
      const timer = window.setTimeout(() => resolve(timedOut), 20000);
      finishBatch = () => {
        window.clearTimeout(timer);
        resolve(timedOut);
      };
    });
    async function loadEvents(id, from, to) {
      const query = new URLSearchParams({start:time.midnight(from).toISOString(), end:time.midnight(to).toISOString()});
      const events = await Promise.race([
        hass.callApi('GET', 'calendars/'+encodeURIComponent(id)+'?'+query), deadline
      ]);
      if (events === timedOut) throw timedOut;
      return events.filter(event => event.start && event.end).map(event => {
        const allDay = Boolean(event.start.date);
        // HA's Mealie calendar can give an all-day dinner the same start and end date.
        const end = id === mealieSettings?.calendar && allDay && event.start.date === event.end.date
          ? time.midnight(addDays(new Date(event.start.date), 1))
          : endpoint(event.end);
        return {...event, calendarId:id, start:endpoint(event.start), end, allDay};
      });
    }
    const kitchenCalendar = kitchenView ? mealieSettings?.calendar : undefined;
    const dinnerRanges = kitchenCalendar ? mergeDateRanges([...ranges,[newToday,addDays(newToday,7)]]) : ranges;
    const requests = config.calendars.flatMap(id =>
      (id === kitchenCalendar ? dinnerRanges : ranges).map(([from,to]) => ({
        id, from, to, promise:loadEvents(id,from,to)
      })));
    const includeDinner = mealieSettings && config.widgets.some(widget => widget.type === 'tonights-dinner') &&
      !dinnerRanges.some(([from,to]) => today >= from && today < to);
    const [results, outside] = await Promise.all([
      Promise.allSettled(requests.map(({promise}) => promise)),
      includeDinner ? loadEvents(mealieSettings.calendar, newToday, addDays(newToday,1))
        .then(events => ({day:dateKey(newToday), meals:events.filter(event =>
          event.start < time.midnight(addDays(newToday,1)) && event.end > time.midnight(newToday)
        )})).catch(() => ({day:dateKey(newToday), meals:null})) : null
    ]);
    if (current !== request) return;
    const followUp = refreshQueued;
    stopBatch();
    dinnerOutsideView = outside;
    const dinnerCalendar = mealieSettings?.calendar;
    kitchenCoverage = dinnerCalendar && dinnerRanges.some(([from,to]) => from <= newToday && to >= addDays(newToday,7))
      ? dateKey(newToday) : '';
    kitchenCalendarFailed = results.some((result,index) => {
      const {id,from,to} = requests[index];
      return result.status === 'rejected' && id === dinnerCalendar && from < addDays(newToday,7) && to > newToday;
    });
    const failed = new Set();
    const nextRanges = new Map();
    calendarEvents = results.flatMap((result,index) => {
      const {id,from,to} = requests[index];
      const key = JSON.stringify([hass.user?.id,id,+from,+to]);
      if (result.status === 'fulfilled') {
        nextRanges.set(key,{events:result.value,at:Date.now()});
        return result.value;
      }
      failed.add(id);
      // Keep only recent, previously displayed data for a bounded timeout.
      // Explicit failures (including lost permission) always clear the range.
      const previous = lastRanges.get(key);
      if (result.reason === timedOut && previous && Date.now() - previous.at < 900000) {
        nextRanges.set(key,previous);
        return previous.events;
      }
      return [];
    }).sort((a,b) => a.start-b.start);
    lastRanges = nextRanges;
    if (outside?.meals === null) failed.add(dinnerCalendar);
    for (const event of calendarEvents) confirmedEvents.delete(eventKey(event));
    scheduleCalendarRefresh();
    calendarStatus.replaceChildren();
    if (failed.size) {
      const names = [...failed].map(id => calendarName(config,hass,id)).join(', ');
      const retry = window.document.createElement('button');
      retry.type = 'button';
      retry.className = 'action-button';
      retry.textContent = 'Retry now';
      retry.onclick = loadCalendar;
      calendarStatus.append('Events may be missing or out of date for ' + names + '. Retrying automatically. ',retry);
      recoveryTimer = window.setTimeout(loadCalendar,recoveryDelay);
      recoveryDelay = Math.min(recoveryDelay * 2,120000);
    } else {
      recoveryDelay = 30000;
    }
    redrawCalendar();
    renderKitchenMeals();
    updateHouseholdWidgets();
    if (followUp && host.isConnected) loadCalendar();
  }

  const climateUpdates = [];
  const actionButtons = host.config.actions.flatMap(id => {
    if (domainOf(id) === 'climate') {
      climateUpdates.push(mountClimateAction(controls, host, id));
      return [];
    }
    const button = window.document.createElement('button');
    const label = window.document.createElement('span');
    const state = window.document.createElement('small');
    const domain = domainOf(id);
    button.type = 'button';
    button.className = 'quick-control';
    const icon = window.document.createElement('ha-icon');
    icon.setAttribute('aria-hidden', 'true');
    const appearance = host.config.action_appearance?.[id] ?? {};
    icon.icon = isIcon(appearance.icon) ? appearance.icon : ACTION_ICONS[domain];
    label.append(window.document.createTextNode(id), state);
    button.append(icon, label);
    controls.append(button);
    let pending = false;
    button.onclick = async () => {
      if (pending || button.disabled || !host.hass?.states[id]) return;
      if (domain === 'cover' && !window.confirm('Open '+label.firstChild.textContent+'?')) return;
      pending = true;
      button.disabled = true;
      report('');
      try { await host.hass.callService(domain, ACTIONS[domain], {entity_id:id}); }
      catch { report('Could not run '+label.firstChild.textContent+'.'); }
      finally { pending = false; updateEntities(); }
    };
    return {id, button, label, state, appearance, busy:() => pending};
  });
  if (!host.config.actions.length) controls.textContent = 'Add entities in the card editor.';
  const widgetPanel = document.getElementById('widget-panel');
  const widgetGrid = widgetPanel.querySelector('.widget-grid');
  widgetGrid.classList.toggle('wide', host.config.widget_layout === 'wide');
  const widgets = [...host.widgetCache].map(([key, entry]) => {
    const slot = window.document.createElement('div');
    slot.className = 'widget-slot';
    const status = window.document.createElement('p');
    status.className = 'widget-status muted';
    status.setAttribute('role', 'status');
    slot.append(status);
    widgetGrid.append(slot);
    return {key, entry, slot, status};
  });
  widgetGrid.dataset.count = String(widgets.length);
  const lunchWidget = widgets.find(({entry}) => entry.config.type === 'school-lunch')?.slot;
  const lunchDialog = document.getElementById('school-lunch-menu');
  const lunchDates = lunchDialog.querySelector('.lunch-dates');
  let lunchMenus = new Map();
  let lunchMode = 'loading';
  let lunchSubscription;
  let lunchTimer;
  let lunchToday;
  let lunchWeek;
  let lunchSelection;
  let lunchWidgetDate;
  let lunchWeekDate;
  let lunchButton;
  let lunchCaption;
  let lunchPreview;
  let lunchCount;

  if (lunchWidget) {
    const article = window.document.createElement('article');
    article.className = 'household-widget lunch-widget';
    lunchWidget.replaceChildren(article);
    const heading = window.document.createElement('h4');
    heading.textContent = 'School lunch';
    lunchCaption = window.document.createElement('small');
    lunchPreview = window.document.createElement('strong');
    lunchCount = window.document.createElement('p');
    lunchButton = window.document.createElement('button');
    lunchButton.type = 'button';
    lunchButton.className = 'action-button';
    lunchButton.setAttribute('aria-haspopup', 'dialog');
    lunchButton.textContent = 'View weekly menu';
    lunchButton.onclick = () => {
      lunchWeek = undefined;
      lunchSelection = undefined;
      updateLunchDialog();
      lunchDialog.showModal();
    };
    article.append(heading, lunchCaption, lunchPreview, lunchCount, lunchButton);
  }

  function renderLunchItems(panel, items = []) {
    const list = panel.querySelector('.lunch-items');
    const previous = [...list.children].map(item => item.textContent);
    if (items.length !== previous.length || items.some((item, index) => item !== previous[index])) {
      list.replaceChildren(...items.map(text => {
        const item = window.document.createElement('li');
        item.textContent = text;
        return item;
      }));
    }
    panel.querySelector('.lunch-empty').hidden = items.length > 0;
    list.hidden = items.length === 0;
  }

  function updateLunchDay(panel, date) {
    const section = panel.querySelector('.lunch-day');
    section.hidden = !(date && lunchMode === 'ready' && host.config.school_lunch_day_panel);
    renderLunchItems(section, section.hidden ? [] : lunchMenus.get(dateKey(date)));
  }

  const lunchDateLabel = key => dateLabel(new Date(key+'T00:00:00Z'), {
    weekday:'short',month:'short',day:'numeric'
  });

  function updateLunchDialog() {
    const anchor = new Date(lunchWeekDate+'T00:00:00Z');
    const monday = addDays(anchor, -weekOffset(anchor, 1));
    const week = dateKey(monday);
    if (lunchWeek !== week) {
      lunchWeek = week;
      lunchSelection = lunchWeekDate;
      const buttons = Array.from({length:7}, (_, index) => {
        const key = dateKey(addDays(monday,index));
        const button = window.document.createElement('button');
        button.type = 'button';
        button.className = 'action-button';
        button.textContent = lunchDateLabel(key);
        button.dataset.lunchDate = key;
        button.onclick = () => {
          lunchSelection = key;
          updateLunchDialog();
        };
        return button;
      });
      lunchDates.replaceChildren(...buttons);
    }
    for (const button of lunchDates.children) {
      button.setAttribute('aria-pressed', String(button.dataset.lunchDate === lunchSelection));
    }
    lunchDialog.querySelector('.lunch-date-title').textContent = lunchDateLabel(lunchSelection);
    renderLunchItems(lunchDialog, lunchMenus.get(lunchSelection));
  }

  function updateLunchClock() {
    if (!lunchWidget) return;
    const now = Date.now();
    const day = time.dayAt(now);
    lunchToday = dateKey(day);
    const wall = new Date(time.wallTime(now));
    const currentTime = wall.toISOString().slice(11,16);
    const {school_lunch_mode:mode, school_lunch_transition:transition} = host.config;
    const next = [...lunchMenus.keys()].find(key => key > lunchToday && key <= dateKey(addDays(day,7)));
    lunchWidgetDate = mode === 'today' || (mode === 'automatic' && currentTime < transition &&
      lunchMenus.has(lunchToday)) ? lunchToday : next;
    lunchWeekDate = lunchMenus.has(lunchWidgetDate) ? lunchWidgetDate : next ?? lunchToday;
    const items = lunchMenus.get(lunchWidgetDate) ?? [];
    lunchCaption.textContent = lunchMode === 'ready' && lunchWidgetDate
      ? (lunchWidgetDate === lunchToday ? 'Today · ' : 'Next available · ') + lunchDateLabel(lunchWidgetDate)
      : '';
    lunchPreview.textContent = items.length ? items.slice(0,2).join(' · ') : {
      ready:'Menu unavailable', loading:'Loading menu…', disabled:'School lunch is off', unavailable:'Menu unavailable'
    }[lunchMode];
    lunchCount.textContent = items.length ? `${items.length} ${items.length === 1 ? 'option' : 'options'}`
      : lunchMode === 'disabled' ? 'Enable School Lunch in Family Hub Light settings.' : '';
    lunchButton.hidden = lunchMode !== 'ready';
    if (lunchDialog.open) {
      if (lunchMode === 'ready') updateLunchDialog();
      else lunchDialog.close();
    }
  }

  function updateLunch() {
    updateLunchClock();
    updateKitchenLunch();
    updateLunchDay(dayDetails, monthView && selectedDay !== null ? monthDate(month,0,selectedDay) : null);
    updateLunchDay(weekDetails, weekDetails.open ? weekDetailDate : null);
  }

  function stopLunchSubscription() {
    const previous = lunchSubscription;
    lunchSubscription = undefined;
    previous?.unsubscribe?.();
    window.clearTimeout(lunchTimer);
    lunchMode = 'loading';
    lunchMenus = new Map();
    if (lunchDialog.open) lunchDialog.close();
  }

  function startLunchSubscription() {
    if (!host.isConnected || !(lunchWidget || host.config.school_lunch_day_panel || host.config.kitchen_school_lunch)) return;
    const connection = host.hass?.connection;
    if (!connection?.subscribeMessage || lunchSubscription?.connection === connection) return;
    stopLunchSubscription();
    const current = {connection};
    lunchSubscription = current;
    updateLunch();
    Promise.resolve().then(() => connection.subscribeMessage(data => {
      if (lunchSubscription !== current) return;
      lunchMode = ['ready','disabled'].includes(data?.mode) ? data.mode : 'unavailable';
      lunchMenus = new Map(lunchMode === 'ready' ? data.menus.map(({date,items}) => [date,items]) : []);
      updateLunch();
    }, {type:'family_hub/school_lunch/subscribe'})).then(unsubscribe => {
      if (lunchSubscription === current) current.unsubscribe = unsubscribe;
      else unsubscribe();
    }).catch(() => {
      if (lunchSubscription !== current) return;
      lunchMode = 'unavailable';
      updateLunch();
    });
    if (lunchWidget) {
      const refresh = () => {
        updateLunchClock();
        lunchTimer = window.setTimeout(refresh, 60000 - (Date.now() % 60000));
      };
      refresh();
    }
  }
  const browseButton = document.getElementById('open-recipe-browser');
  const browserDialog = document.getElementById('recipe-browser');
  const searchForm = browserDialog.querySelector('form');
  const searchBox = searchForm.querySelector('input');
  const browseStatus = browserDialog.querySelector('[role="status"]');
  const browseResults = browserDialog.querySelector('ul');
  const browsePages = browserDialog.querySelector('nav');
  const previousPage = browserDialog.querySelector('.recipe-previous');
  const nextPage = browserDialog.querySelector('.recipe-next');
  const browseCache = new Map();
  let browseRequest = 0;
  let browseMode = 'search';
  let browseText = '';
  let browsePage = 1;

  function updateRecipeBrowser() {
    browseButton.hidden = !(host.config.recipe_browser && mealieSettings?.browse);
    widgetPanel.hidden = !widgets.length && browseButton.hidden;
  }
  updateRecipeBrowser();
  browseButton.onclick = () => {
    if (!browserDialog.open) browserDialog.showModal();
    searchBox.focus();
  };
  browserDialog.querySelector('[aria-label="Close recipe browser"]').onclick = () => browserDialog.close();
  browserDialog.addEventListener('close', () => browseRequest++);
  searchForm.onsubmit = event => {
    event.preventDefault();
    const query = searchBox.value.trim();
    if (query) showRecipeResults('search', query, 1);
  };
  searchForm.querySelector('.recipe-favorites').onclick = () => showRecipeResults('favorites', '', 1);
  previousPage.onclick = () => showRecipeResults(browseMode, browseText, browsePage-1);
  nextPage.onclick = () => showRecipeResults(browseMode, browseText, browsePage+1);

  async function showRecipeResults(mode, query, page) {
    const current = ++browseRequest;
    browsePages.hidden = true;
    browseResults.replaceChildren();
    browseStatus.textContent = mode === 'favorites' ? 'Loading favorites…' : 'Searching recipes…';
    const key = mode === 'favorites' ? 'favorites:'+page : 'search:'+query;
    const result = await cachedMealieRead(browseCache, key, 16, async () => {
      const data = await readMealie(mode, query, mode === 'favorites' ? page : 1);
      if (!Array.isArray(data?.items)) throw new Error('Invalid recipe results');
      return data;
    });
    if (current !== browseRequest || !browserDialog.open) return;
    if (!result) {
      browseStatus.textContent = 'Recipe results unavailable.';
      return;
    }
    const pageSize = 8;
    const start = (page-1)*pageSize;
    const items = mode === 'favorites' ? result.items : result.items.slice(start,start+pageSize);
    for (const recipe of items) {
      if (typeof recipe?.name !== 'string' || !isPathSegment(recipe.slug)) continue;
      const item = window.document.createElement('li');
      const button = window.document.createElement('button');
      button.type = 'button';
      button.className = 'action-button';
      button.textContent = recipe.name;
      button.onclick = () => openRecipe(recipe, button);
      item.append(button);
      browseResults.append(item);
    }
    const hasMore = mode === 'favorites' ? page < 1000 && result.has_more : start+pageSize < result.items.length;
    browseMode = mode;
    browseText = query;
    browsePage = page;
    previousPage.disabled = page === 1;
    nextPage.disabled = !hasMore;
    browsePages.hidden = page === 1 && !hasMore;
    const heading = mode === 'favorites' ? 'Favorites' : 'Search results';
    browseStatus.textContent = browseResults.childElementCount
      ? heading + ' · Page ' + page
      : mode === 'favorites' ? 'No favorites found.' : 'No recipes found.';
  }

  function allScheduledEvents() {
    return [...calendarEvents, ...[...confirmedEvents.values()].map(({event}) => event)]
      .filter(event => isVisible(event.calendarId))
      .sort((a,b) => a.start-b.start);
  }

  const countdownSelections = new Map();
  function renderHouseholdWidget(entry, slot) {
    let article = slot.querySelector('.household-widget');
    if (!article) {
      article = window.document.createElement('article');
      article.className = 'household-widget';
      slot.replaceChildren(article);
    }
    const kind = entry.config.type;
    const now = Date.now();
    const future = allScheduledEvents().filter(event => event.end.getTime() > now);
    article.replaceChildren();
    const heading = window.document.createElement('h4');
    heading.textContent = {'upcoming-event':"What's next",countdown:'Countdown','tonights-dinner':"Tonight's dinner"}[kind];
    article.append(heading);
    const line = (tag,value) => {
      const el = window.document.createElement(tag);
      el.textContent = value;
      article.append(el);
      return el;
    };
    if (kind === 'upcoming-event') {
      const event = future[0];
      if (!event) {line('small','No upcoming events in the loaded calendar range.');return;}
      line('strong',event.summary);
      line('small',event.allDay ? 'All day' : event.start.getTime() > now
        ? relativeCountdown(event.start.getTime()-now) : 'Happening now');
      return;
    }
    if (kind === 'countdown') {
      const candidates = future.filter(event =>
        (!entry.config.calendar || entry.config.calendar === event.calendarId) &&
        (!entry.config.event || event.summary.toLowerCase().includes(entry.config.event.toLowerCase())));
      if (!candidates.length) {line('small','No matching upcoming event in the loaded calendar range.');return;}
      const identity = event => JSON.stringify([event.calendarId,event.summary,event.start.toISOString()]);
      const chosen = countdownSelections.get(slot);
      const target = candidates.find(event => identity(event) === chosen) ?? candidates[0];
      const picker = window.document.createElement('select');
      picker.setAttribute('aria-label','Select countdown event');
      candidates.slice(0,100).forEach(event => {
        const choice = window.document.createElement('option');
        choice.value = identity(event);
        choice.textContent = event.summary + ' — ' + dateLabel(time.dayAt(event.start),{month:'short',day:'numeric'});
        picker.append(choice);
      });
      picker.value = identity(target);
      picker.onchange = () => {countdownSelections.set(slot,picker.value);renderHouseholdWidget(entry,slot);};
      article.append(picker);
      line('strong',target.summary);
      const days = Math.max(0,Math.ceil((target.start.getTime()-now)/86400000));
      line('p',target.start.getTime() <= now ? 'Happening now' : days+' day'+(days === 1?'':'s')+' away');
      return;
    }
    const mealie = mealieSettings;
    if (!mealie) {line('small','Set up Mealie under Family Hub Light → Configure and include its Dinner calendar in this dashboard.');return;}
    const day = time.dayAt(now);
    const meals = dinnerOutsideView?.day === dateKey(day) ? dinnerOutsideView.meals : dayEvents(day,mealie.calendar);
    if (!meals) {line('small','Dinner calendar unavailable.');return;}
    if (!meals.length) {line('small','No dinner planned today.');return;}
    for (const meal of meals) {
      const entry = window.document.createElement('div');
      entry.className = 'dinner-entry';
      const title = window.document.createElement('strong');
      title.textContent = meal.summary;
      const recipe = window.document.createElement('div');
      recipe.className = 'meal-recipe';
      entry.append(title, recipe);
      article.append(entry);
    }
    enrichDinnerEvents(article, day);
  }

  function updateHouseholdWidgets() {
    updateRecipeBrowser();
    if (!host.isConnected) return;
    for (const {entry,slot} of widgets) {
      if (entry.config.type !== 'school-lunch' && HOUSEHOLD_WIDGETS.has(entry.config.type)) renderHouseholdWidget(entry,slot);
    }
  }

  function updateWidgets(hass) {
    if (!host.isConnected) return;
    for (const {key, entry, slot, status} of widgets) {
      if (HOUSEHOLD_WIDGETS.has(entry.config.type)) continue;
      const showError = () => {
        entry.failed = true;
        status.dataset.failed = '';
        status.textContent = `Could not load ${entry.config.name || entry.config.title || entry.config.entity || entry.config.type}. Check the widget YAML and Home Assistant frontend.`;
        slot.replaceChildren(status);
      };
      if (entry.failed) {
        if (!status.hasAttribute('data-failed')) showError();
      } else if (entry.card) {
        try {
          // Home Assistant sends a fresh hass object when entity state changes.
          if (entry.hass !== hass) {
            entry.card.hass = hass;
            entry.hass = hass;
          }
          if (slot.firstChild !== entry.card) slot.replaceChildren(entry.card);
        } catch {
          showError();
        }
      } else if (!entry.pending) {
        status.textContent = 'Loading widget…';
        entry.pending = getCardHelpers()
          .then(helpers => helpers.createCardElement(JSON.parse(key)))
          .then(card => {
            if (!(card instanceof HTMLElement) || card.localName === 'hui-error-card') throw new Error('Invalid widget');
            entry.card = card;
          })
          .catch(() => { entry.failed = true; })
          .finally(() => {
            entry.pending = null;
            if (host.widgetCache.get(key) === entry) host.view?.updateWidgets(host.hass);
          });
      }
    }
    updateHouseholdWidgets();
  }

  function updateEntities() {
    const hass = host.hass;
    if (!hass) return;
    if (lastLocale !== localeKey()) {
      lastLocale = localeKey();
      time = calendarTime(zone,host);
      weekdays = weekdayLabels();
      weekLabel = weekFormat();
      redrawCalendar(true);
      if (kitchenView) renderKitchenMeals();
    }
    startLunchSubscription();
    updateLunchClock();
    startBriefingSubscription();
    updateBriefings();
    if (!legend.hidden && host.isConnected) legendObserver?.observe(legend);
    let namesChanged = false;
    for (const {id, label, name} of legendItems) {
      const next = calendarName(host.config, hass, id);
      if (name.textContent === next) continue;
      name.textContent = label.textContent = next;
      namesChanged = true;
    }
    if (namesChanged) layoutLegend();
    const current = weatherEntity()?.attributes.temperature;
    const unit = temperatureUnit();
    if ((lastUnit !== unit || lastRainUnits !== rainUnits().join()) && forecasts.size) {
      redrawCalendar(false);
    } else if (lastTemperature !== current) {
      for (const marker of root.querySelectorAll('.current[data-high]')) {
        const position = temperaturePosition(current, Number(marker.dataset.high), Number(marker.dataset.low));
        marker.hidden = position === null;
        if (position !== null) marker.style.setProperty('--position', position+'%');
      }
    }
    lastTemperature = current;
    lastUnit = unit;
    lastRainUnits = rainUnits().join();
    for (const {id, appearance, button, label} of previewLabels) {
      const name = actionName(appearance, hass.states[id], id);
      label.textContent = name;
      button.setAttribute('aria-label', `Expand Quick Actions: ${name}`);
    }
    for (const {id,button,label,state,appearance,busy} of actionButtons) {
      const entity = hass.states[id];
      label.firstChild.textContent = actionName(appearance, entity, id);
      state.textContent = entity?.state ?? 'Unavailable';
      const domain = domainOf(id);
      button.disabled = busy() || !entity || ['unavailable','unknown'].includes(entity.state) ||
        (domain === 'cover' && entity.state !== 'closed');
      const on = entity?.state === 'on';
      if (ACTIONS[domain] === 'toggle') button.setAttribute('aria-pressed', String(on));
      const fill = on ? appearance.on_color : appearance.off_color;
      button.toggleAttribute('data-custom-fill', isHexColor(fill));
      if (isHexColor(fill)) button.style.setProperty('--action-fill', fill);
    }
    for (const update of climateUpdates) update(hass);
    updateWidgets(hass);
  }
  function eventCards(events, tag = 'div') {
    return events.map(([title, color, details = {}]) => `<${tag} class="event${details.past ? ' is-past' : ''}" style="--event-color:${color}">${details.weekLabel || ''}${escapeText(title)}</${tag}>`).join('');
  }

  const recipeCache = new Map();

  function cachedMealieRead(cache, key, maxEntries, request) {
    const existing = cache.get(key);
    if (existing && Date.now() < existing.expires) return existing.result;
    cache.delete(key);
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
    const entry = {expires:Date.now()+5*60*1000, result:request().catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
      return null;
    })};
    cache.set(key, entry);
    return entry.result;
  }

  async function openRecipe(summary, trigger, day) {
    const current = ++recipeRequest;
    recipeTrigger = trigger;
    document.getElementById('recipe-title').textContent = summary.name;
    const status = window.document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = 'Loading recipe…';
    recipeContent.replaceChildren(status);
    if (!recipeDialog.open) recipeDialog.showModal();
    pauseIdle();
    closeRecipe.focus();
    const id = isPathSegment(summary.recipe_id) ? summary.recipe_id : summary.slug;
    const detail = await cachedMealieRead(recipeDetailsCache, id, 24, async () => {
      const result = await readMealie('recipe', id, 1, day);
      if (!isRecord(result?.recipe)) throw new Error('Invalid recipe response');
      return result.recipe;
    });
    if (current !== recipeRequest || !recipeDialog.open) return;
    if (!detail) {
      status.textContent = 'Recipe details unavailable.';
      return;
    }
    const appendText = (tag, text, parent = recipeContent) => {
      const element = window.document.createElement(tag);
      element.textContent = text;
      parent.append(element);
      return element;
    };
    recipeContent.replaceChildren();
    if (typeof detail.description === 'string' && detail.description.trim()) {
      appendText('p', detail.description);
    }
    if (typeof detail.total_time === 'string' && detail.total_time.trim()) {
      appendText('p', 'Total time: ' + detail.total_time);
    }
    const sections = [
      ['Ingredients', 'ul', detail.ingredients, ingredient =>
        ingredient?.display || ingredient?.original_text ||
        [ingredient?.quantity || '', ingredient?.unit?.name, ingredient?.food?.name, ingredient?.note]
          .filter(Boolean).join(' ')],
      ['Instructions', 'ol', detail.instructions, instruction => instruction?.text]
    ];
    for (const [title, tag, items, text] of sections) {
      if (!Array.isArray(items)) continue;
      const lines = items.slice(0, 250).map(text).filter(line => typeof line === 'string' && line.trim());
      if (!lines.length) continue;
      appendText('h3', title);
      const list = appendText(tag, '');
      for (const line of lines) appendText('li', line, list);
    }
    if (!recipeContent.childElementCount) appendText('p', 'No recipe details available.');
  }

  async function loadDinnerRecipes(day) {
    const meals = (await readMealie('mealplan', day))?.mealplan;
    if (!Array.isArray(meals)) throw new Error('Invalid meal plan response');
    const recipes = new Map();
    for (const meal of meals) {
      if (meal?.mealplan_date !== day || meal?.entry_type !== 'dinner') continue;
      const recipe = meal.recipe;
      const name = recipe?.name || meal.title;
      if (typeof name !== 'string') continue;
      const match = isPathSegment(recipe?.slug) ? recipe : null;
      // HA calendar events carry a title but no recipe ID.
      if (!recipes.has(name)) recipes.set(name, match);
      else if (!match || recipes.get(name)?.slug !== match.slug) recipes.set(name, null);
    }
    return recipes;
  }

  async function enrichDinnerEvents(events, date) {
    const containers = events.querySelectorAll('.meal-recipe');
    if (!containers.length || !host.hass) return;
    const day = dateKey(date);
    const recipes = await cachedMealieRead(recipeCache, day, 14, () => loadDinnerRecipes(day));
    const {base,group} = mealieSettings ?? {};
    for (const container of containers) {
      if (!container.isConnected) continue;
      if (!recipes) {
        container.textContent = 'Recipe details unavailable.';
        continue;
      }
      const title = container.parentElement.querySelector('strong').textContent;
      const recipe = recipes.get(title);
      if (!recipe) continue;
      const link = base && window.document.createElement('a');
      if (link) {
        link.href = new URL(`g/${group}/r/${recipe.slug}`, base).href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Open recipe in Mealie ↗';
        link.setAttribute('aria-label', `Open ${title} in Mealie (new tab)`);
      }
      if (base && typeof recipe.image === 'string' && recipe.image.trim() && isPathSegment(recipe.recipe_id)) {
        const photo = window.document.createElement('img');
        photo.alt = '';
        photo.referrerPolicy = 'no-referrer';
        const imageDirectory = new URL(`api/media/recipes/${recipe.recipe_id}/images/`, base);
        const imageUrl = filename => {
          const url = new URL(filename, imageDirectory);
          url.searchParams.set('version', recipe.image);
          return url.href;
        };
        photo.addEventListener('error', () => {
          photo.addEventListener('error', () => photo.remove(), {once:true});
          photo.src = imageUrl('original.webp');
        }, {once:true});
        photo.src = imageUrl('min-original.webp');
        container.append(photo);
      }
      const copy = window.document.createElement('div');
      copy.className = 'meal-recipe-copy';
      if (typeof recipe.description === 'string' && recipe.description.trim()) {
        const description = window.document.createElement('p');
        description.className = 'meal-recipe-description';
        description.textContent = recipe.description.trim();
        copy.append(description);

        // HA may also include this text in the event notes. Keep the full notes expandable.
        const notes = container.parentElement.querySelector('details');
        if (notes?.querySelector('.description-full').textContent.trim() === description.textContent) {
          notes.querySelector('.description-preview').remove();
        }
      }
      if (typeof recipe.total_time === 'string' && recipe.total_time.trim()) {
        const time = window.document.createElement('small');
        time.className = 'recipe-time';
        time.textContent = 'Total time: ' + recipe.total_time;
        copy.append(time);
      }
      const details = window.document.createElement('button');
      details.type = 'button';
      details.className = 'action-button';
      details.textContent = 'View recipe';
      details.setAttribute('aria-label', 'View recipe: ' + title);
      details.onclick = () => openRecipe(recipe, details, day);
      copy.append(details);
      if (link) copy.append(link);
      container.append(copy);
    }
  }

  function dayEventCards(events) {
    return events.map(([title, color, details = {}]) => `<article class="event day-event${details.past ? ' is-past' : ''}" style="--event-color:${color}">
      <strong>${escapeText(title)}</strong>
      ${details.time ? `<p class="event-meta"><span class="event-icon" role="img" aria-label="Time">🕒</span><span>${escapeText(details.time)}</span></p>` : ''}
      ${details.location ? `<p class="event-meta"><span class="event-icon" role="img" aria-label="Location">📍</span><span>${escapeText(details.location)}</span></p>` : ''}
      ${details.description ? `<details>
        <summary><span class="event-icon" aria-hidden="true">📝</span> Event notes
          <span class="description-preview">${escapeText(details.description)}</span>
        </summary>
        <p class="description-full">${escapeText(details.description)}</p>
      </details>` : ''}
      ${details.calendarId === mealieSettings?.calendar && mealieSettings ? '<div class="meal-recipe"></div>' : ''}
    </article>`).join('');
  }


  function renderDetailWeather(container, date) {
    const forecast = date && forecasts.get(dateKey(date));
    container.innerHTML = forecast ? forecastMarkup(date, null, forecast) : '';
  }

  function renderDaySchedule(panel, date, title, eventList) {
    title.textContent = dateLabel(date, {weekday:'long', month:'short', day:'numeric'});
    eventList.innerHTML = dayEventCards(eventsOn(date)) || '<p>No events</p>';
    enrichDinnerEvents(eventList, date);

    const start = +time.midnight(date);
    const end = +time.midnight(addDays(date, 1));
    const timed = new Map();
    for (const event of dayEvents(date)) {
      if (!event.allDay && event.start < event.end) {
        timed.set(JSON.stringify([+event.start, +event.end, event.summary]), event);
      }
    }
    const events = [...timed.values()];
    const overlaps = panel.querySelector('.overlaps');
    const list = overlaps.querySelector('ul');
    list.replaceChildren();
    for (let index = 0; index < events.length && list.children.length < 20; index++) {
      const event = events[index];
      for (let next = index + 1; next < events.length && list.children.length < 20; next++) {
        const other = events[next];
        if (Math.max(+event.start, +other.start, start) >= Math.min(+event.end, +other.end, end)) continue;
        const item = window.document.createElement('li');
        item.textContent = `${event.summary} overlaps ${other.summary}`;
        list.append(item);
      }
    }
    overlaps.hidden = !list.children.length;
    renderBriefing(panel, date);
    updateLunchDay(panel, date);
  }

  function stopBriefingSubscription() {
    const previous = briefingSubscription;
    briefingSubscription = undefined;
    if (previous?.unsubscribe) Promise.resolve().then(previous.unsubscribe).catch(() => {});
  }

  function startBriefingSubscription() {
    const connection = host.hass?.connection;
    if (host.config.daily_briefing === false || !connection?.subscribeMessage ||
        briefingSubscription?.connection === connection) return;
    stopBriefingSubscription();
    const current = {connection};
    briefingSubscription = current;
    briefingState = undefined;
    briefingResponse = undefined;
    briefingError = undefined;
    Promise.resolve().then(() => connection.subscribeMessage(state => {
      if (briefingSubscription !== current) return;
      if (state.mode !== briefingState?.mode || state.revision !== briefingState?.revision ||
          state.lunch_revision !== briefingState?.lunch_revision) {
        briefingResponse = undefined;
        briefingError = undefined;
      }
      briefingState = state;
      updateBriefings();
    }, {type:'family_hub/briefing/subscribe'})).then(unsubscribe => {
      if (briefingSubscription === current) current.unsubscribe = unsubscribe;
      else return unsubscribe();
    }).catch(() => {
      // Older Family Hub servers support the YAML package path only.
      if (briefingSubscription === current && !briefingState) updateBriefings();
    });
  }

  function renderBriefing(panel, date) {
    const section = panel.querySelector('.briefing');
    const {hass, config} = host;
    const now = time.dayAt(Date.now());
    const managed = briefingState && briefingState.mode !== 'legacy';
    const enabled = config.daily_briefing !== false &&
      (config.daily_briefing === true || briefingState?.mode === 'ready');
    section.hidden = !enabled || !date || +date < +now;
    if (section.hidden) return;
    const day = dateKey(date);
    const isToday = +date === +now;
    const sensor = hass?.states[BRIEFING_SENSOR];
    const script = hass?.states['script.' + BRIEFING_SCRIPT];
    const helper = hass?.states[BRIEFING_ENABLED];
    const managedStatus = {
      disabled:'Briefing is off. Enable it in the Family Hub integration settings.',
      forbidden:'You need access to the briefing calendars and forecast.',
      unavailable:'The Family Hub briefing is temporarily unavailable.'
    };
    const legacyConfigured = helper || script || sensor;
    const legacyStatus = !hass ? 'Waiting for Home Assistant…'
      : briefingState?.mode === 'legacy' && !legacyConfigured
        ? 'Set up AI Briefing in the Family Hub integration settings.'
      : !helper || !script || !sensor ? 'Briefing setup is incomplete. Check that the Home Assistant package is loaded.'
      : helper.state === 'off' ? 'Briefing is off. Turn on the Family Hub briefing enabled helper.'
      : helper.state !== 'on' || script.state === 'unavailable' || sensor.state === 'unavailable'
        ? 'Briefing is unavailable. Check the Home Assistant package.' : '';
    const setupStatus = managed ? (managedStatus[briefingState.mode] ?? '') : legacyStatus;
    const shared = managed ? (isToday ? briefingState.briefing : null)
      : (isToday && sensor?.state === day ? sensor.attributes.briefing : null);
    const local = briefingResponse?.day === day ? briefingResponse : null;
    const data = isToday && Date.parse(shared?.generated_at) >= (Date.parse(local?.generated_at) || 0)
      ? shared : local;
    const text = !setupStatus && typeof data?.text === 'string' ? data.text : '';
    const running = Boolean(briefingPending || (managed ? briefingState.pending : script?.state === 'on'));
    const action = section.querySelector('button');
    action.textContent = text ? 'Refresh briefing' : 'Generate briefing';
    action.disabled = running || Boolean(setupStatus);
    action.onclick = () => requestBriefing(day);
    const failed = managed ? briefingState.failure : sensor?.attributes.failure;
    const failure = isToday && failed?.day === day ? failed.status : null;
    const generating = briefingPending === day ||
      (managed ? briefingState.pending === day : isToday && script?.state === 'on' && !briefingPending);
    const empty = isToday ? 'No briefing yet. Wait for the scheduled run or generate one now.'
      : 'No briefing yet. Generate one for this date.';
    const error = briefingError?.day === day ? briefingError.message : failure && briefingFailure(failure);
    const status = setupStatus || (generating ? 'Generating briefing…' : error || (!text ? empty : ''));
    // A subscription's current scope is not evidence of an older result's sources.
    const sources = text && Array.isArray(data?.calendars)
      ? [...new Set(data.calendars.filter(id => typeof id === 'string' && domainOf(id) === 'calendar'))] : [];
    const scope = sources.length ? sources : managed ? briefingState.calendars : null;
    const scopeLabel = section.querySelector('.briefing-scope');
    const mismatch = !setupStatus && Array.isArray(scope) &&
      dayEvents(date,null).some(event => !scope.includes(event.calendarId));
    scopeLabel.hidden = !mismatch;
    scopeLabel.textContent = !mismatch ? '' : text && !sources.length
      ? 'Some events fall outside the current briefing settings. Refresh to verify coverage.'
      : 'Some events on this date are outside the briefing scope.';
    const disclosure = section.querySelector('.briefing-sources');
    const summary = disclosure.querySelector('summary');
    const names = sources.map(id => calendarName(config,hass,id));
    const sourceKey = JSON.stringify([sources,names]);
    if (disclosure.dataset.sources !== sourceKey) {
      disclosure.dataset.sources = sourceKey;
      disclosure.open = false;
      disclosure.hidden = !sources.length;
      summary.title = names.join(', ');
      summary.setAttribute('aria-label','Briefing calendars: ' + names.join(', '));
      const list = disclosure.querySelector('ul');
      summary.replaceChildren();
      list.replaceChildren();
      sources.forEach((id,index) => {
        const dot = window.document.createElement('span');
        dot.className = 'briefing-dot';
        dot.style.setProperty('--source-color',colors.get(id) || '#808080');
        dot.setAttribute('aria-hidden','true');
        summary.append(dot);
        const item = window.document.createElement('li');
        item.append(dot.cloneNode(), ' ' + names[index]);
        list.append(item);
      });
    }
    const paragraph = section.querySelector('.briefing-text');
    const message = [text, status].filter(Boolean).join('\n');
    if (paragraph.textContent !== message) paragraph.textContent = message;
    const timestamp = section.querySelector('time');
    timestamp.hidden = !text || !Number.isFinite(Date.parse(data?.generated_at));
    if (!timestamp.hidden) {
      timestamp.dateTime = data.generated_at;
      timestamp.textContent = 'Generated ' + displayTimestamp(host,new Date(data.generated_at),time.timeZone);
    }
  }

  function updateBriefings() {
    if ((!briefingState || briefingState.mode === 'legacy') && host.hass?.states[BRIEFING_ENABLED]?.state !== 'on') {
      briefingResponse = undefined;
      briefingError = undefined;
    }
    renderBriefing(dayDetails, monthView && selectedDay !== null ? monthDate(month, 0, selectedDay) : null);
    renderBriefing(weekDetails, weekDetails.open ? weekDetailDate : null);
  }

  function briefingFailure(status) {
    if (status === 'busy') return 'A briefing is already running. Try again when it finishes.';
    if (status === 'calendar_error') return briefingState?.mode === 'ready'
      ? 'Briefing could not be updated. Check the calendars in the Family Hub integration settings.'
      : 'Briefing could not be updated. Check the calendar IDs in the package.';
    if (status === 'too_many_events') return 'Briefing could not be updated. This day has too many events.';
    return 'Briefing could not be updated. Check the AI Task entity and Home Assistant logs, then try again.';
  }

  async function requestBriefing(day) {
    if (briefingPending) return;
    briefingPending = day;
    briefingError = undefined;
    updateBriefings();
    const managed = briefingState?.mode === 'ready';
    const revision = briefingState?.revision;
    const lunchRevision = briefingState?.lunch_revision;
    try {
      const response = managed
        ? await host.hass.callWS({type:'family_hub/briefing/generate', day})
        : (await host.hass.callWS({
          type:'call_service', domain:'script', service:BRIEFING_SCRIPT, return_response:true,
          service_data:{briefing_date:day, force_refresh:true}
        }))?.response;
      if (managed && (briefingState?.mode !== 'ready' || briefingState.revision !== revision ||
          briefingState.lunch_revision !== lunchRevision)) return;
      if (response?.status !== 'ok' || response.day !== day || typeof response.text !== 'string') {
        briefingError = {day, message:briefingFailure(response?.status)};
        return;
      }
      briefingResponse = response;
    } catch {
      briefingError = {day, message:briefingFailure()};
    } finally {
      briefingPending = undefined;
      updateBriefings();
    }
  }

  function updateKitchenLunch() {
    const section = document.getElementById('kitchen-lunch');
    section.hidden = !host.config.kitchen_school_lunch || lunchMode === 'disabled';
    if (section.hidden) return;
    const todayKey = dateKey(today);
    const limit = dateKey(addDays(today,6));
    const day = [...lunchMenus.keys()].sort().find(key => key >= todayKey && key <= limit);
    section.querySelector('.lunch-date-title').textContent = day ? lunchDateLabel(day) : '';
    section.querySelector('.lunch-empty').textContent = lunchMode === 'loading' ? 'Loading menu…' : 'Menu unavailable.';
    renderLunchItems(section, lunchMenus.get(day));
  }

  function renderKitchenMeals() {
    if (!kitchenView) return;
    const day = dateKey(today);
    const status = document.getElementById('kitchen-status');
    const dinner = document.getElementById('kitchen-dinner');
    const upcoming = document.getElementById('kitchen-upcoming');
    const link = document.getElementById('kitchen-mealie');
    link.hidden = !host.config.kitchen_mealie_link || !mealieSettings?.base;
    if (link.hidden) link.removeAttribute('href');
    else link.href = mealieSettings.base.href;
    document.getElementById('kitchen-dinner-panel').hidden = !mealieSettings;
    document.getElementById('kitchen-upcoming-panel').hidden = !mealieSettings;
    dinner.closest('.kitchen-grid').toggleAttribute('data-lunch-only', !mealieSettings);
    status.textContent = !mealieSettings
      ? (host.config.kitchen_school_lunch ? '' : 'No Kitchen sources enabled. Set up Mealie or enable school lunch.')
      : kitchenCoverage !== day ? 'Loading planned dinners…'
      : kitchenCalendarFailed ? 'Some planned dinners could not load.' : '';
    status.hidden = !status.textContent;
    dinner.replaceChildren();
    upcoming.replaceChildren();
    if (kitchenCoverage !== day || !mealieSettings) return;

    const {calendar} = mealieSettings;
    const meals = dayEvents(today,calendar);
    for (const meal of meals) {
      const entry = window.document.createElement('article');
      const title = window.document.createElement('strong');
      title.textContent = meal.summary;
      const recipe = window.document.createElement('div');
      recipe.className = 'meal-recipe';
      entry.append(title,recipe);
      dinner.append(entry);
    }
    if (meals.length) enrichDinnerEvents(dinner,today);
    else dinner.textContent = kitchenCalendarFailed ? 'Dinner could not be verified.' : 'No dinner planned today.';

    const list = window.document.createElement('ul');
    for (let offset = 1; offset < 7; offset++) {
      const date = addDays(today,offset);
      for (const meal of dayEvents(date,calendar)) {
        const item = window.document.createElement('li');
        item.textContent = `${lunchDateLabel(dateKey(date))} · ${meal.summary}`;
        list.append(item);
      }
    }
    if (list.childElementCount) upcoming.append(list);
    else upcoming.textContent = kitchenCalendarFailed ? 'Upcoming dinners could not be verified.' : 'No dinners planned for the next six days.';
  }

  function fitWeek() {
    if (!weekLimit || !weekDays.clientWidth) return;
    const gridTop = weekDays.getBoundingClientRect().top;
    const above = gridTop - root.querySelector('main').getBoundingClientRect().top;
    // Wrapped rows share the same budget. Let the page scroll on short displays.
    const limit = Math.min(weekLimit, Math.max(180, window.innerHeight - above - 16));
    const lists = [...weekDays.querySelectorAll('.events')].filter(list => list.firstChild);
    // Batch writes, then reads, then visibility changes to avoid per-event reflows.
    for (const list of lists) {
      for (const child of list.children) child.hidden = false;
    }
    const plans = lists.map(list => {
      const day = list.parentElement;
      const more = list.lastElementChild;
      const cards = [...list.querySelectorAll('.event')];
      const style = window.getComputedStyle(day);
      const bottom = parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
      const top = day.getBoundingClientRect().top;
      const weather = day.querySelector('.weather');
      const required = weather ? weather.getBoundingClientRect().bottom - top + bottom : 0;
      const available = Math.max(limit, required) - (list.getBoundingClientRect().top - top) - bottom;
      const count = visibleWeekEvents(cards.map(card => card.getBoundingClientRect().height),
        available, more.getBoundingClientRect().height, parseFloat(window.getComputedStyle(list).rowGap));
      return {cards,more,count};
    });
    for (const {cards,more,count} of plans) {
      const remaining = cards.length - count;
      cards.slice(count).forEach(card => { card.hidden = true; });
      if (!remaining && root.activeElement === more) more.closest('.day').querySelector('.day-heading').focus();
      more.hidden = !remaining;
      more.textContent = '+' + remaining + ' more';
      more.setAttribute('aria-label', more.textContent + ' events, view ' + weekdays[more.dataset.weekDay] + ' schedule');
    }
  }

  let fitFrame;
  function scheduleWeekFit() {
    if (fitFrame != null) return;
    if (!window.requestAnimationFrame) return fitWeek();
    fitFrame = window.requestAnimationFrame(() => {
      fitFrame = undefined;
      fitWeek();
    });
  }
  let observedWidth;
  const weekObserver = weekLimit && typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => {
      // Ignore height changes caused by fitting the grid itself.
      const width = weekDays.clientWidth;
      if (width !== observedWidth || entries.some(entry => entry.target !== weekDays)) scheduleWeekFit();
      observedWidth = width;
    }) : null;
  if (weekLimit) {
    weekObserver?.observe(weekDays);
    for (const element of root.querySelectorAll('.quick-actions,.calendar-header,#calendar-assistant,#week .period-header')) {
      weekObserver?.observe(element);
    }
    window.addEventListener('resize', scheduleWeekFit);
    window.document.fonts?.addEventListener?.('loadingdone', scheduleWeekFit);
  }

  function renderCalendar(refreshEvents = true) {
    kitchen.hidden = !kitchenView;
    document.getElementById('layout').classList.toggle('kitchen-hide-mealie', kitchenView && !host.config.kitchen_mealie_link);
    document.getElementById('calendar-assistant').hidden = kitchenView;
    legend.closest('.calendar-header').classList.toggle('kitchen-active', kitchenView);
    legend.hidden = kitchenView || !host.config.show_legend || !legendItems.length;
    calendarStatus.hidden = kitchenView;
    document.getElementById('week').hidden = kitchenView || monthView;
    document.getElementById('month').hidden = kitchenView || !monthView;
    kitchenButton.setAttribute('aria-pressed', String(kitchenView));
    document.getElementById('week-view').setAttribute('aria-pressed', String(!kitchenView && !monthView));
    document.getElementById('month-view').setAttribute('aria-pressed', String(!kitchenView && monthView));
    if (kitchenView) return;
    layoutLegend();
    if (!monthView) {
      const label = host.config.date_format === 'auto' ? weekLabel.formatRange(weekStart,weekDates[6])
        : [weekStart,weekDates[6]].map(day => dateLabel(day,{day:'numeric'})).join(' – ');
      const title = document.getElementById('week-title');
      if (title.textContent !== label) title.textContent = label;
      weekDays.innerHTML = weekDates.map((date, index) => {
        const forecast = forecasts.get(dateKey(date));
        const entries = eventsOn(date,true);
        const more = weekLimit && entries.length
          ? `<button type="button" hidden class="week-more" data-week-day="${index}" aria-haspopup="dialog">+${entries.length} more</button>` : '';
        return `<article class="day${forecast ? ' has-weather' : ''}"${+date === +today ? ' aria-current="date"' : ''}>
        <button type="button" class="day-heading" data-week-day="${index}" aria-haspopup="dialog" aria-label="View events for ${weekdays[index]} ${date.getUTCDate()}">${weekdays[index]} ${date.getUTCDate()}</button>
        ${forecast ? forecastMarkup(date, index, forecast) : ''}
        <div class="events">${eventCards(entries)}${more}</div>
      </article>`;
      }).join('');
      if (weekLimit) fitWeek();
      if (weekDetails.open && weekDetailDate) {
        renderDetailWeather(document.getElementById('week-day-weather'), weekDetailDate);
        if (refreshEvents) {
          renderDaySchedule(weekDetails, weekDetailDate, document.getElementById('week-day-title'),
            document.getElementById('week-day-events'));
        }
      }
      return;
    }

    const offset = weekOffset(month, firstDay);
    const dayCount = monthDate(month, 1, 0).getUTCDate();
    const activeWeek = currentWeek();
    const followingWeek = addDays(activeWeek, 7);
    const layout = host.config.appearance.month_view_layout;
    const adaptive = layout === 'adaptive' && +month === +monthDate(today);
    const sized = adaptive || layout === 'compact';
    monthObserver?.disconnect();
    if (sized) monthGrid.dataset.layout = layout;
    else delete monthGrid.dataset.layout;
    monthGrid.style.gridTemplateRows = '';
    if (adaptive) {
      const weeks = Math.ceil((offset + dayCount) / 7);
      const current = Math.floor((offset + today.getUTCDate() - 1) / 7);
      const tracks = Array.from({length:weeks}, (_, index) => index < current
        ? 'minmax(56px,0.6fr)' : index === current ? 'minmax(96px,1.6fr)' : 'minmax(72px,1fr)');
      monthGrid.style.setProperty('--weeks', weeks);
      monthGrid.style.gridTemplateRows = 'auto ' + tracks.join(' ');
    }
    document.getElementById('month-title').textContent = dateLabel(month, {month:'long', year:'numeric'});
    monthGrid.innerHTML = weekdays.map(day => `<div class="weekday">${day}</div>`).join('') +
      '<span aria-hidden="true"></span>'.repeat(offset) +
      Array.from({length:dayCount}, (_, index) => {
        const day = index+1;
        const date = monthDate(month, 0, day);
        const events = eventsOn(date);
        const forecast = forecasts.get(dateKey(date));
        const inCurrentWeek = date >= activeWeek && date < followingWeek;
        return `<button type="button" class="month-day${inCurrentWeek ? ' is-current-week' : ''}" data-day="${day}" aria-controls="day-details"
          aria-expanded="${day === selectedDay}"${+date === +today ? ' aria-current="date"' : ''}>
          <span class="month-day-top"><span class="month-date">${day}</span>${forecast ? weatherIcon(forecast) : ''}</span>
          ${monthEvents(events, sized)}
        </button>`;
      }).join('');
    if (sized) monthGrid.querySelectorAll('.month-events').forEach(node => monthObserver.observe(node));
    dayDetails.hidden = selectedDay === null;
    document.getElementById('month-content').classList.toggle('has-details', selectedDay !== null);
    const weather = document.getElementById('day-weather');
    const date = selectedDay === null ? null : monthDate(month, 0, selectedDay);
    renderDetailWeather(weather, date);
    if (!date) return;
    if (refreshEvents) {
      renderDaySchedule(dayDetails, date, document.getElementById('day-title'), document.getElementById('day-events'));
    }
  }


  weekDays.addEventListener('click', event => {
    const weatherButton = event.target.closest('[data-forecast]');
    if (weatherButton) {
      const date = weekDates[Number(weatherButton.dataset.forecast)];
      const forecast = forecasts.get(dateKey(date));
      if (!forecast) return;
      const entity = weatherEntity();
      const unit = temperatureUnit() ?? '°';
      const temperature = value => Number.isFinite(value) ? `${value} ${unit}` : null;
      const high = temperature(forecast.temperature);
      const low = temperature(forecast.templow);
      const isToday = +date === +today;
      const current = isToday ? temperature(entity?.attributes.temperature) : null;
      document.getElementById('forecast-title').textContent = dateLabel(date, {weekday:'long', month:'short', day:'numeric'});
      document.getElementById('forecast-summary').textContent = [
        typeof forecast.condition === 'string' && forecast.condition.replace(/[-_]/g, ' '), high && `High ${high}`,
        low && `Low ${low}`, current && `Current ${current}`,
        precipitation(forecast).label
      ].filter(Boolean).join(' · ') || 'Forecast unavailable';
      document.getElementById('forecast-details').showModal();
      return;
    }
    const dayButton = event.target.closest('[data-week-day]');
    if (dayButton) {
      weekDetailDate = weekDates[Number(dayButton.dataset.weekDay)];
      renderDetailWeather(document.getElementById('week-day-weather'), weekDetailDate);
      renderDaySchedule(weekDetails, weekDetailDate, document.getElementById('week-day-title'),
        document.getElementById('week-day-events'));
      weekDetails.showModal();
      weekDetails.scrollTop = 0;
      return;
    }
  });
  kitchenButton.addEventListener('click', () => {
    if (kitchenView) return;
    kitchenView = true;
    renderCalendar(false);
    renderKitchenMeals();
    updateKitchenLunch();
    if (mealieSettings && (kitchenCoverage !== dateKey(today) || kitchenCalendarFailed)) loadCalendar();
  });
  document.getElementById('week-view').addEventListener('click', () => {
    kitchenView = false;
    monthView = false;
    renderCalendar();
  });
  document.getElementById('month-view').addEventListener('click', () => {
    kitchenView = false;
    monthView = true;
    renderCalendar();
  });
  monthGrid.addEventListener('click', event => {
    const button = event.target.closest('[data-day]');
    if (!button) return;
    const day = Number(button.dataset.day);
    selectedDay = selectedDay === day ? null : day;
    document.getElementById('day-scroll').scrollTop = 0;
    renderCalendar();
    monthGrid.querySelector(`[data-day="${day}"]`).focus({preventScroll:true});
    if (selectedDay !== null &&
        dayDetails.getBoundingClientRect().top > monthGrid.getBoundingClientRect().top) {
      dayDetails.scrollIntoView({block:'nearest'});
    }
  });
  document.getElementById('close-day').addEventListener('click', () => {
    const day = selectedDay;
    selectedDay = null;
    renderCalendar();
    monthGrid.querySelector(`[data-day="${day}"]`).focus();
  });
  for (const [id, direction] of [['previous-week', -1], ['current-week', 0], ['next-week', 1]]) {
    document.getElementById(id).addEventListener('click', () => {
      const start = addDays(weekStart, direction * 7);
      browsedWeek = direction && +start !== +currentWeek() ? start : null;
      loadCalendar();
    });
  }
  document.getElementById('month-today').addEventListener('click', () => {
    const current = time.dayAt(Date.now());
    month = monthDate(current);
    selectedDay = current.getUTCDate();
    calendarEvents = [];
    loadCalendar();
  });
  for (const [id, direction] of [['previous-month', -1], ['next-month', 1]]) {
    document.getElementById(id).addEventListener('click', () => {
      month = monthDate(month, direction);
      selectedDay = null;
      calendarEvents = [];
      loadCalendar();
    });
  }
  return {loadCalendar, refreshWhenIdle, updateEntities, updateWidgets, startWeather, stop() {
    weekObserver?.disconnect();
    window.removeEventListener('resize', scheduleWeekFit);
    window.document.fonts?.removeEventListener?.('loadingdone', scheduleWeekFit);
    if (fitFrame != null) window.cancelAnimationFrame(fitFrame);
    legendObserver?.disconnect();
    monthObserver?.disconnect();
    if (otherDialog.open) otherDialog.close();
    request++;
    stopBatch();
    lastRanges.clear();
    mealieSetup = undefined;
    mealieSettings = host.config.mealie;
    kitchenCoverage = '';
    kitchenCalendarFailed = false;
    recipeCache.clear();
    recipeDetailsCache.clear();
    browseCache.clear();
    browseRequest++;
    if (browserDialog.open) browserDialog.close();
    recipeRequest++;
    if (recipeDialog.open) recipeDialog.close();
    resumeIdle();
    window.clearTimeout(retryTimer);
    window.clearTimeout(midnightTimer);
    stopWeather();
    stopBriefingSubscription();
    assistant.stop();
    stopLunchSubscription();
  }};
}

class FamilyHubLiveEditor extends HTMLElement {
  setConfig(config) {
    const {title: _legacyTitle, ...editorConfig} = config;
    this.config = editorConfig;
    this.render();
  }

  set hass(hass) {
    const catalog = Object.keys(hass.states).join(',');
    const first = !this._hass;
    this._hass = hass;
    if (first && hass.callWS) {
      hass.callWS({type:'assist_pipeline/pipeline/list'}).then(result => {
        this.assistPipelines = result?.pipelines ?? [];
        this.render();
      }).catch(() => {});
      hass.callWS({type:'family_hub/calendar_settings'}).then(rows => {
        this.calendarSettings = rows;
        this.render();
      }).catch(() => {});
    }
    if (catalog !== this.catalog) {
      this.catalog = catalog;
      this.render();
    }
  }

  render() {
    if (!this.config || !this._hass) return;
    this.replaceChildren();
    const warnings = [];
    const normalized = normalizeConfig(withCalendarSettings(this.config, this.calendarSettings), warnings);
    const saveConfig = config => this.dispatchEvent(new CustomEvent('config-changed', {
      detail:{config}, bubbles:true, composed:true
    }));
    const save = (key, value) => saveConfig({...this.config,[key]:value});
    for (const [key, title, limit, allowed] of [
      ['calendars','Calendars',Infinity,id => domainOf(id) === 'calendar'],
      ['actions','Quick Actions',MAX_ITEMS,id => Object.hasOwn(ACTIONS, domainOf(id))],
      ['widgets','Quick Widgets',MAX_ITEMS,() => true]
    ]) {
      const inherited = key === 'calendars' && this.config.calendars == null && Array.isArray(this.calendarSettings);
      const selected = normalized[key];
      const selectedKeys = new Set(key === 'widgets' ? selected.map(widgetKey) : selected);
      const section = document.createElement('fieldset');
      const heading = document.createElement('legend');
      heading.textContent = title;
      section.append(heading);
      if (key === 'calendars') {
        const hint = document.createElement('small');
        hint.textContent = inherited
          ? 'Manage these calendars in Family Hub → Configure → Calendars. Pins and color overrides apply to this dashboard.'
          : 'Pin and order the calendars you want to see first. All calendars can still show events.';
        const visibilityLabel = document.createElement('label');
        const visibility = document.createElement('input');
        visibility.type = 'checkbox';
        visibility.checked = normalized.show_legend;
        visibility.onchange = () => save('show_legend', visibility.checked);
        visibilityLabel.append(visibility, ' Show calendar legend');
        const rememberLabel = document.createElement('label');
        const remember = document.createElement('input');
        remember.type = 'checkbox';
        remember.checked = normalized.remember_calendar_filters;
        remember.onchange = () => save('remember_calendar_filters', remember.checked);
        rememberLabel.append(remember, ' Remember calendar visibility');
        const maximumLabel = document.createElement('label');
        const maximum = document.createElement('input');
        maximum.type = 'number';
        maximum.min = '0';
        maximum.step = '1';
        maximum.required = true;
        maximum.value = normalized.calendar_legend_max;
        maximum.onchange = () => {
          if (maximum.reportValidity()) save('calendar_legend_max', maximum.valueAsNumber);
        };
        maximumLabel.append('Maximum primary calendars ', maximum);
        section.append(visibilityLabel, document.createElement('br'), rememberLabel, document.createElement('br'), maximumLabel, document.createElement('br'), hint);
      }
      for (const [index, entry] of selected.entries()) {
        const id = typeof entry === 'string' ? entry : entry.entity;
        const row = document.createElement('p');
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        const name = key === 'calendars' ? calendarName(normalized, this._hass, id)
          : this._hass.states[id]?.attributes.friendly_name || id || entry.title || entry.type;
        remove.setAttribute('aria-label', 'Remove '+name);
        remove.onclick = () => {
          const remaining = selected.filter((_, itemIndex) => itemIndex !== index);
          if (key === 'calendars' && normalized.pinned_calendars) {
            saveConfig({...this.config, calendars:remaining,
              pinned_calendars:normalized.pinned_calendars.filter(calendar => calendar !== id)});
          } else {
            save(key, remaining);
          }
        };
        row.append(name+' ');
        if (!inherited) row.append(remove);
        if (key === 'calendars') {
          const picker = document.createElement('input');
          picker.type = 'color';
          picker.value = calendarColor(normalized, id, selected.indexOf(id));
          picker.setAttribute('aria-label', 'Calendar color for '+name);
          picker.onchange = () => save('calendar_colors', {...this.config.calendar_colors,[id]:picker.value});
          const pinLabel = document.createElement('label');
          const pin = document.createElement('input');
          const pinned = normalized.pinned_calendars ?? selected;
          pin.type = 'checkbox';
          pin.checked = pinned.includes(id);
          pin.setAttribute('aria-label', 'Pin '+name+' to legend');
          pin.onchange = () => save('pinned_calendars', pin.checked
            ? [...pinned, id] : pinned.filter(calendar => calendar !== id));
          pinLabel.append(pin, ' Pin to legend');
          row.append(' ',picker,' ',pinLabel);
          if (pin.checked) {
            const positionLabel = document.createElement('label');
            const position = document.createElement('select');
            pinned.forEach((_, positionIndex) => position.add(new Option(positionIndex + 1, positionIndex)));
            position.value = pinned.indexOf(id);
            position.setAttribute('aria-label', 'Legend position for '+name);
            position.onchange = () => {
              const order = pinned.filter(calendar => calendar !== id);
              order.splice(Number(position.value), 0, id);
              save('pinned_calendars', order);
            };
            positionLabel.append(' Legend position ', position);
            row.append(positionLabel);
          }
        }
        section.append(row);
        if (key === 'actions') {
          const appearance = this.config.action_appearance?.[id] ?? {};
          const saveAppearance = (property, value) => save('action_appearance', {
            ...this.config.action_appearance, [id]:{...appearance,[property]:value}
          });
          const fields = document.createElement('div');
          const nameLabel = document.createElement('label');
          const nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.placeholder = this._hass.states[id]?.attributes.friendly_name || id;
          nameInput.value = typeof appearance.name === 'string' ? appearance.name : '';
          nameInput.onchange = () => saveAppearance('name', nameInput.value.trim());
          nameLabel.append('Display name ',nameInput);
          fields.append(nameLabel);
          const iconLabel = document.createElement('label');
          const iconInput = document.createElement('input');
          const suggestions = document.createElement('datalist');
          suggestions.id = 'fh-icons-'+id.replace('.', '-');
          for (const icon of ACTION_ICON_CHOICES) suggestions.append(new Option(icon, icon));
          iconInput.setAttribute('list', suggestions.id);
          iconInput.placeholder = ACTION_ICONS[domainOf(id)];
          iconInput.value = appearance.icon ?? '';
          iconInput.onchange = () => {
            const value = iconInput.value.trim();
            iconInput.setCustomValidity(value && !isIcon(value) ? 'Use an icon name such as mdi:lightbulb.' : '');
            if (iconInput.reportValidity()) saveAppearance('icon', value);
          };
          iconLabel.append('Icon ',iconInput);
          fields.append(iconLabel,suggestions);
          const colorFields = Object.hasOwn(ACTIONS, domainOf(id)) && ACTIONS[domainOf(id)] === 'toggle'
            ? [['off_color','Off fill'],['on_color','On fill']] : [['off_color','Button fill']];
          for (const [property,title] of colorFields) {
            const label = document.createElement('label');
            const picker = document.createElement('input');
            picker.type = 'color';
            picker.value = isHexColor(appearance[property]) ? appearance[property] : '#4a90e2';
            picker.onchange = () => saveAppearance(property,picker.value);
            label.append(title+' ',picker);
            fields.append(label);
            if (isHexColor(appearance[property])) {
              const reset = document.createElement('button');
              reset.type = 'button';
              reset.textContent = 'Use theme';
              reset.setAttribute('aria-label', 'Use theme for '+title.toLowerCase()+' on '+name);
              reset.onclick = () => saveAppearance(property,'');
              fields.append(reset);
            }
          }
          section.append(fields);
        }
      }
      const picker = document.createElement('select');
      picker.setAttribute('aria-label', 'Choose '+title.toLowerCase()+' entity');
      picker.add(new Option('Select an entity',''));
      for (const id of Object.keys(this._hass.states).filter(allowed).sort()) {
        if (!selectedKeys.has(key === 'widgets' ? widgetKey(id) : id)) {
          const name = this._hass.states[id].attributes.friendly_name;
          picker.add(new Option(name ? name+' ('+id+')' : id,id));
        }
      }
      const add = document.createElement('button');
      add.type = 'button';
      add.textContent = selected.length >= limit ? 'Limit reached' : '+ Add';
      add.disabled = true;
      picker.disabled = selected.length >= limit || picker.options.length === 1;
      picker.onchange = () => { add.disabled = !picker.value; };
      add.onclick = () => save(key, [...selected,picker.value]);
      if (!inherited) section.append(picker,add);
      if (key === 'widgets') {
        const presets = document.createElement('div');
        for (const [type,name] of [['upcoming-event',"What's next"],['countdown','Countdown'],['tonights-dinner',"Tonight's dinner"],['school-lunch','School lunch']]) {
          if (selected.some(entry => widgetConfig(entry)?.type === type)) continue;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = '+ '+name;
          button.disabled = selected.length >= MAX_ITEMS;
          button.onclick = () => save('widgets',[...selected,{type}]);
          presets.append(button);
        }
        section.append(presets);
        const hint = document.createElement('p');
        hint.textContent = 'Use the code editor to add built-in card configurations or change their options.';
        section.append(hint);
      }
      this.append(section);
    }
    const weatherLabel = document.createElement('label');
    const weatherPicker = document.createElement('select');
    weatherPicker.add(new Option('None', ''));
    const weatherEntities = Object.keys(this._hass.states).filter(id => domainOf(id) === 'weather').sort();
    const selectedWeather = normalized.weather_entity;
    if (selectedWeather && !weatherEntities.includes(selectedWeather)) weatherEntities.push(selectedWeather);
    for (const id of weatherEntities) {
      weatherPicker.add(new Option(this._hass.states[id]?.attributes.friendly_name || id, id));
    }
    weatherPicker.value = selectedWeather ?? '';
    weatherPicker.onchange = () => save('weather_entity', weatherPicker.value);
    weatherLabel.append('Calendar weather ', weatherPicker);
    this.append(weatherLabel);

    const defaults = document.createElement('fieldset');
    const defaultsHeading = document.createElement('legend');
    defaultsHeading.textContent = 'Startup defaults';
    defaults.append(defaultsHeading);
    for (const [key, title, options] of [
      ['default_view','Dashboard opens in',{week:'Week',month:'Month',month_details:'Month with details',
        ...(normalized.kitchen ? {kitchen:'Kitchen'} : {})}],
      ['date_format','Date format',{auto:'Automatic (Home Assistant)','MM/DD/YYYY':'MM/DD/YYYY','DD/MM/YYYY':'DD/MM/YYYY','YYYY-MM-DD':'YYYY-MM-DD'}],
      ['time_format','Time format',{auto:'Automatic (Home Assistant)','12':'12-hour','24':'24-hour'}],
      ['week_height','Week row height',{auto:'Auto (uncapped)',compact:'Compact',balanced:'Balanced',spacious:'Spacious'}],
      ['week_event_time','Week event time display',{range:'Start and end times',start:'Start time only',hidden:'Hidden (compact)'}],
      ['week_start','First day of week',{monday:'Monday',sunday:'Sunday'}],
      ['ribbon_default','Quick Actions opens',{expanded:'Expanded',collapsed:'Collapsed'}],
      ['profiles_ribbon_default','Profiles opens',{expanded:'Expanded',collapsed:'Collapsed'}]
    ]) {
      const row = document.createElement('p');
      const label = document.createElement('label');
      const picker = document.createElement('select');
      for (const [value,name] of Object.entries(options)) picker.add(new Option(name,value));
      picker.value = normalized[key];
      picker.onchange = () => save(key,picker.value);
      label.append(title+' ',picker);
      row.append(label);
      defaults.append(row);
    }
    const profilesLabel = document.createElement('label');
    const profilesToggle = document.createElement('input');
    profilesToggle.type = 'checkbox';
    profilesToggle.checked = normalized.profiles;
    profilesToggle.onchange = () => save('profiles',profilesToggle.checked);
    profilesLabel.append(profilesToggle,' Show Profiles ribbon');
    defaults.append(profilesLabel);
    this.append(defaults);

    const kitchen = document.createElement('fieldset');
    const kitchenTitle = document.createElement('legend');
    kitchenTitle.textContent = 'Kitchen';
    const kitchenHint = document.createElement('p');
    kitchenHint.textContent = 'Kitchen can show Mealie dinners, school lunch, or both. No Quick Widget is required.';
    kitchen.append(kitchenTitle, kitchenHint);
    for (const [key, title] of [
      ['kitchen','Show Kitchen view'],
      ['kitchen_mealie_link','Show Mealie links in Kitchen'],
      ['kitchen_school_lunch','Show school lunch in Kitchen']
    ]) {
      if (key !== 'kitchen' && !normalized.kitchen) continue;
      const label = document.createElement('label');
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = normalized[key];
      toggle.onchange = () => save(key,toggle.checked);
      label.append(toggle,' '+title);
      const row = document.createElement('p');
      row.append(label);
      kitchen.append(row);
    }
    this.append(kitchen);

    const comfort = document.createElement('fieldset');
    const comfortHeading = document.createElement('legend');
    comfortHeading.textContent = 'Temperature comfort thresholds (°F)';
    comfort.append(comfortHeading);
    for (const [key,title] of [['cold','Cold'],['comfortable','Comfortable'],['hot','Hot']]) {
      const row = document.createElement('p');
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '-40';
      input.max = '140';
      input.value = String(normalized.temperature_comfort[key]);
      input.onchange = () => save('temperature_comfort', {...normalized.temperature_comfort,[key]:Number(input.value)});
      label.append(title+' ',input);
      row.append(label);
      comfort.append(row);
    }
    this.append(comfort);

    const appearance = document.createElement('fieldset');
    const appearanceHeading = document.createElement('legend');
    appearanceHeading.textContent = 'Calendar appearance';
    appearance.append(appearanceHeading);
    for (const [key, title] of [['frame','Frame'], ['seasonal_accent','Seasonal accent'], ['month_view_layout','Month View Layout']]) {
      const row = document.createElement('p');
      const label = document.createElement('label');
      const picker = document.createElement('select');
      for (const [value, name] of Object.entries(APPEARANCE_OPTIONS[key])) picker.add(new Option(name, value));
      picker.value = normalized.appearance[key];
      picker.onchange = () => save('appearance', {
        ...(isRecord(this.config.appearance) ? this.config.appearance : {}),
        [key]:picker.value
      });
      label.append(title+' ', picker);
      row.append(label);
      appearance.append(row);
    }
    this.append(appearance);

    const widgetLabel = document.createElement('label');
    const widgetPicker = document.createElement('select');
    widgetPicker.add(new Option('Side by side', 'grid'));
    widgetPicker.add(new Option('Full-width stack', 'wide'));
    widgetPicker.value = normalized.widget_layout;
    widgetPicker.onchange = () => save('widget_layout', widgetPicker.value);
    widgetLabel.append('Widget layout ',widgetPicker);
    this.append(widgetLabel);
    const voice = document.createElement('fieldset');
    const voiceTitle = document.createElement('legend');
    voiceTitle.textContent = 'Event Assistant';
    const voiceLabel = document.createElement('label');
    const voiceToggle = document.createElement('input');
    voiceToggle.type = 'checkbox';
    voiceToggle.checked = normalized.event_assistant_voice;
    voiceToggle.onchange = () => save('event_assistant_voice', voiceToggle.checked);
    voiceLabel.append(voiceToggle, ' Enable voice dictation');
    const pipelineLabel = document.createElement('label');
    const pipelinePicker = document.createElement('select');
    pipelinePicker.add(new Option('Preferred Home Assistant pipeline', ''));
    for (const pipeline of this.assistPipelines ?? []) {
      if (pipeline.stt_engine && pipeline.id) pipelinePicker.add(new Option(pipeline.name, pipeline.id));
    }
    if (normalized.event_assistant_pipeline && !Array.from(pipelinePicker.options).some(option => option.value === normalized.event_assistant_pipeline))
      pipelinePicker.add(new Option('Configured pipeline (unavailable)', normalized.event_assistant_pipeline));
    pipelinePicker.value = normalized.event_assistant_pipeline;
    pipelinePicker.onchange = () => save('event_assistant_pipeline', pipelinePicker.value);
    pipelineLabel.append('Speech-to-text pipeline ', pipelinePicker);
    const voiceHint = document.createElement('small');
    voiceHint.textContent = 'Requires a configured Assist speech-to-text provider and HTTPS or localhost microphone access.';
    voice.append(voiceTitle, voiceLabel, document.createElement('br'), pipelineLabel, document.createElement('br'), voiceHint);
    this.append(voice);

    const recipesLabel = document.createElement('label');
    const recipesToggle = document.createElement('input');
    recipesToggle.type = 'checkbox';
    recipesToggle.checked = normalized.recipe_browser;
    recipesToggle.onchange = () => save('recipe_browser', recipesToggle.checked);
    recipesLabel.append(recipesToggle,' Show recipe browser');
    this.append(recipesLabel);
    const lunch = document.createElement('fieldset');
    const lunchTitle = document.createElement('legend');
    lunchTitle.textContent = 'School lunch';
    const lunchMode = document.createElement('select');
    for (const [value,name] of [['automatic','Automatic'],['today','Today'],['next','Next school day']]) {
      lunchMode.add(new Option(name, value));
    }
    lunchMode.value = normalized.school_lunch_mode;
    lunchMode.onchange = () => save('school_lunch_mode', lunchMode.value);
    const transition = document.createElement('input');
    transition.type = 'time';
    transition.value = normalized.school_lunch_transition;
    transition.onchange = () => {
      if (transition.value) save('school_lunch_transition', transition.value);
    };
    const dayPanel = document.createElement('input');
    dayPanel.type = 'checkbox';
    dayPanel.checked = normalized.school_lunch_day_panel;
    dayPanel.onchange = () => save('school_lunch_day_panel', dayPanel.checked);
    const lunchHint = document.createElement('p');
    lunchHint.textContent = 'Day details and Kitchen work without a Quick Widget. Kitchen shows the first available menu; the timing below is for the optional widget.';
    lunch.append(lunchTitle,lunchHint);
    for (const [text,control] of [
      ['Widget display',lunchMode], ['Automatic switch time',transition], ['Show in selected day details',dayPanel]
    ]) {
      const row = document.createElement('p');
      const label = document.createElement('label');
      label.append(control, ' '+text);
      row.append(label);
      lunch.append(row);
    }
    this.append(lunch);
    if (warnings.length) {
      const status = document.createElement('p');
      status.textContent = warnings.join(' ');
      this.append(status);
    }
  }
}

function mountCalendarPermissions(root, host) {
  const gear = root.getElementById('calendar-permissions-open');
  const dialog = root.getElementById('calendar-permissions');
  const select = dialog.querySelector('select');
  const fields = dialog.querySelector('fieldset');
  const ai = dialog.querySelector('[data-ai]');
  const input = name => dialog.querySelector('[name="' + name + '"]');
  const choices = fields.querySelector('[data-calendars]');
  let calendars = [];
  const save = dialog.querySelector('[data-save]');
  const status = dialog.querySelector(':scope > [role=status]');
  let grants = new Map();
  let actor;
  let request;

  function refresh() {
    const login = host.hass?.user;
    const id = login?.is_admin === true ? login.id : undefined;
    gear.hidden = !id;
    if (id !== actor) {
      actor = id;
      request = undefined;
      if (dialog.open) dialog.close();
    }
  }

  select.onchange = () => {
    const record = grants.get(select.value);
    fields.disabled = ai.disabled = !record;
    for (const name of ['create', 'edit', 'dictate']) input(name).checked = record?.[name] === true;
    input('inherit').checked = record?.calendars == null;
    choices.replaceChildren();
    for (const id of calendars) {
      const label = root.ownerDocument.createElement('label');
      const check = root.ownerDocument.createElement('input');
      check.type = 'checkbox';
      check.value = id;
      check.checked = record?.calendars?.includes(id) ?? false;
      label.append(check, calendarName(host.config, host.hass, id));
      choices.append(label);
    }
    choices.hidden = input('inherit').checked;
    save.disabled = true;
    status.textContent = '';
  };
  ai.onchange = fields.onchange = () => {
    choices.hidden = input('inherit').checked;
    save.disabled = false;
  };
  const categoryButtons = [...dialog.querySelectorAll('[data-category]')];
  function showCategory(category) {
    for (const button of categoryButtons) {
      const active = button.dataset.category === category;
      button.setAttribute('aria-pressed', String(active));
      root.getElementById(button.getAttribute('aria-controls')).hidden = !active;
    }
    const profiles = category === 'profiles';
    dialog.querySelector('[data-account]').hidden = save.hidden = status.hidden = profiles;
  }
  for (const button of categoryButtons) {
    button.onclick = () => showCategory(button.dataset.category);
  }
  dialog.querySelector('[data-manage-profiles]').onclick = () => {
    refresh();
    if (!actor) return;
    const profileSettings = root.querySelector('#profile-buttons [data-action="settings"]');
    if (!profileSettings) {
      dialog.querySelector('[data-profile-status]').textContent = host.config.profiles
        ? 'Profile settings are still loading or unavailable.'
        : 'Enable Profiles in the Live card editor to manage them here.';
      return;
    }
    dialog.close();
    profileSettings.click();
  };
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  gear.onclick = async () => {
    refresh();
    if (!actor || dialog.open) return;
    const pending = request = {};
    grants.clear();
    showCategory('calendars');
    select.replaceChildren(new Option('Choose a login', ''));
    select.onchange();
    select.disabled = true;
    status.textContent = 'Loading accounts…';
    dialog.showModal();
    try {
      const result = await host.hass.callWS({type:'family_hub/assistant/access'});
      if (request !== pending || !dialog.open) return;
      const {users} = result;
      calendars = result.calendars;
      for (const user of users) {
        grants.set(user.id, user);
        select.add(new Option(user.name, user.id));
      }
      select.disabled = !users.length;
      status.textContent = users.length ? '' : 'No active non-admin logins.';
    } catch {
      if (request === pending) status.textContent = 'Could not load accounts. Close and reopen Settings to retry.';
    }
  };
  save.onclick = async () => {
    refresh();
    if (!actor || !dialog.open || save.disabled || !grants.has(select.value)) return;
    const pending = request = {};
    const user_id = select.value;
    select.disabled = fields.disabled = ai.disabled = save.disabled = true;
    status.textContent = 'Saving…';
    try {
      const record = await host.hass.callWS({type:'family_hub/assistant/set_access', user_id,
        create:input('create').checked, edit:input('edit').checked, dictate:input('dictate').checked,
        calendars:input('inherit').checked ? null : [...choices.querySelectorAll(':checked')].map(box => box.value)});
      if (request !== pending) return;
      grants.set(user_id, record);
      select.onchange();
      status.textContent = 'Permission saved.';
      select.disabled = false;
    } catch {
      if (request === pending) status.textContent = 'Save could not be confirmed. Reopen Settings to check the permission.';
    }
  };
  refresh();
  return refresh;
}

class FamilyHubLive extends HTMLElement {
  static getConfigElement() { return document.createElement(CARD+'-editor'); }
  static getStubConfig() { return {type:'custom:'+CARD, actions:[], widgets:[]}; }

  setConfig(config) {
    this.cardConfig = config;
    this.renderConfig();
  }

  renderConfig() {
    this.view?.stop();
    this.profilesView?.stop();
    this.configWarnings = [];
    this.config = normalizeConfig(withCalendarSettings(this.cardConfig, this.calendarSettings), this.configWarnings);
    const calendars = new Set(this.config.calendars);
    const key = this.config.remember_calendar_filters ? calendarFilterStorageKey(this) : null;
    const previousKey = this.calendarFilterKey;
    const restoring = key && (key !== previousKey || this.calendarFilterWaiting);
    const stored = restoring ? readCalendarFilter(this,key) : null;
    if (previousKey && !this.config.remember_calendar_filters) this.clearSavedCalendarFilter(previousKey);
    this.calendarFilterKey = key;
    // Integration-managed calendars arrive asynchronously; don't prune saved IDs
    // or mark restoration complete until the entity list is known.
    this.calendarFilterWaiting = Boolean(key && this.cardConfig.calendars == null && !Array.isArray(this.calendarSettings));
    if (restoring && !stored && previousKey && previousKey !== key) {
      this.hiddenCalendars = new Set();
      this.calendarFilterLegacy = this.calendarFilterIsolation = undefined;
    }
    const hadHiddenCalendars = this.hiddenCalendars?.size;
    this.hiddenCalendars = new Set(this.config.show_legend
      ? [...(stored?.hidden ?? this.hiddenCalendars ?? [])].filter(id => calendars.has(id)) : []);
    if (!this.config.remember_calendar_filters) {
      this.calendarFilterLegacy = this.calendarFilterIsolation = undefined;
    } else if (stored) {
      this.calendarFilterLegacy = stored.legacy === true;
      this.calendarFilterIsolation = stored.isolated;
    }
    const isolated = this.calendarFilterIsolation;
    if (!this.config.show_legend || this.config.pinned_calendars !== undefined) {
      this.calendarFilterLegacy = this.calendarFilterIsolation = undefined;
    } else if (isolated && (!calendars.has(isolated) || this.hiddenCalendars.has(isolated) || this.hiddenCalendars.size !== calendars.size - 1)) {
      this.calendarFilterIsolation = undefined;
      this.calendarFilterLegacy = false;
    }
    if (key && !this.calendarFilterWaiting && this.config.show_legend && (stored || hadHiddenCalendars)) {
      this.saveCalendarFilter();
    }
    const previousWidgets = this.widgetCache;
    this.widgetCache = new Map(this.config.widgets.map(entry => {
      const key = widgetKey(entry);
      const previous = previousWidgets?.get(key);
      return [key, previous && !previous.failed ? previous : {config:widgetConfig(entry)}];
    }));
    const root = this.shadowRoot ?? this.attachShadow({mode:'open'});
    root.innerHTML = markup(this.config.appearance);
    this.refreshPermissions = mountCalendarPermissions(root,this);
    this.view = mount(root,this);
    this.profilesView = mountProfiles(root,this);
    this.profilesView.refresh();
    this.view.updateEntities();
    this.view.loadCalendar();
  }

  clearSavedCalendarFilter(key) {
    try { this.ownerDocument.defaultView.localStorage.removeItem(key); }
    catch { /* Storage may be blocked; filtering still works for this visit. */ }
  }

  saveCalendarFilter() {
    const key = this.calendarFilterKey;
    if (!key || this.calendarFilterWaiting) return;
    if (!this.hiddenCalendars.size) {
      this.clearSavedCalendarFilter(key);
      return;
    }
    try {
      this.ownerDocument.defaultView.localStorage.setItem(key, JSON.stringify({
        hidden:[...this.hiddenCalendars],
        legacy:this.calendarFilterLegacy === true,
        isolated:this.calendarFilterIsolation
      }));
    } catch { /* Storage may be blocked or full. */ }
  }

  async refreshCalendarSettings() {
    const hass = this.hass;
    if (!hass?.callWS) return;
    const request = {};
    this.calendarSettingsRequest = request;
    try {
      const rows = await hass.callWS({type:'family_hub/calendar_settings'});
      if (this.calendarSettingsRequest !== request || !this.isConnected ||
          JSON.stringify(rows ?? null) === JSON.stringify(this.calendarSettings ?? null)) return;
      this.calendarSettings = rows;
      if (this.cardConfig) this.renderConfig();
    } catch {
      // Older integration versions do not register this command.
    }
  }

  // Resume signals often arrive together after a kiosk wakes. Coalesce the
  // burst, without postponing refresh indefinitely on frequent state updates.
  queueCalendarRefresh = () => {
    if (!this.isConnected || this.resumeTimer != null) return;
    this.resumeTimer = window.setTimeout(() => {
      this.resumeTimer = undefined;
      if (!this.isConnected) return;
      this.refreshCalendarSettings();
      this.view?.refreshWhenIdle();
    }, 500);
  };

  onCalendarVisibility = () => {
    if (this.ownerDocument.visibilityState === 'visible') this.queueCalendarRefresh();
  };

  onCalendarPageShow = event => {
    if (event.persisted) this.queueCalendarRefresh();
  };

  watchCalendarConnection(connection) {
    if (connection === this.calendarConnection) return;
    this.calendarConnection?.removeEventListener?.('ready',this.queueCalendarRefresh);
    this.calendarConnection = connection;
    connection?.addEventListener?.('ready',this.queueCalendarRefresh);
  }

  get hass() { return this._hass; }
  set hass(hass) {
    const first = !this._hass;
    const previous = this._hass;
    const zoneChanged = this._hass?.config?.time_zone !== hass?.config?.time_zone;
    this._hass = hass;
    this.refreshPermissions?.();
    this.profilesView?.refresh();
    this.view?.updateEntities();
    if (this.isConnected) {
      this.watchCalendarConnection(hass?.connection);
      if (first) this.refreshCalendarSettings();
      else if (!zoneChanged && (previous.connection !== hass?.connection ||
        this.config?.calendars.some(id => {
          const before = previous.states?.[id], after = hass?.states?.[id];
          return before?.last_updated !== after?.last_updated || before?.state !== after?.state;
        }))) {
        this.queueCalendarRefresh();
      }
    }
    if (first || zoneChanged) this.view?.loadCalendar();
    else this.view?.startWeather();
  }

  connectedCallback() {
    if (this.config?.remember_calendar_filters && calendarFilterStorageKey(this) !== this.calendarFilterKey) {
      this.renderConfig();
    }
    this.view?.updateEntities();
    this.view?.loadCalendar();
    if (this.config && !this.profilesView) {
      this.profilesView = mountProfiles(this.shadowRoot,this);
      this.profilesView.refresh();
    }
    this.refreshCalendarSettings();
    this.watchCalendarConnection(this.hass?.connection);
    this.ownerDocument.addEventListener('visibilitychange',this.onCalendarVisibility);
    window.addEventListener('pageshow',this.onCalendarPageShow);
    window.addEventListener('online',this.queueCalendarRefresh);
    this.refreshTimer = setInterval(() => {
      this.refreshCalendarSettings();
      this.view?.loadCalendar();
    }, 5 * 60 * 1000);
  }
  disconnectedCallback() {
    clearInterval(this.refreshTimer);
    window.clearTimeout(this.resumeTimer);
    this.resumeTimer = undefined;
    this.watchCalendarConnection(undefined);
    this.ownerDocument.removeEventListener('visibilitychange',this.onCalendarVisibility);
    window.removeEventListener('pageshow',this.onCalendarPageShow);
    window.removeEventListener('online',this.queueCalendarRefresh);
    this.calendarSettingsRequest = undefined;
    this.profilesView?.stop();
    this.profilesView = undefined;
    this.view?.stop();
  }
  getCardSize() { return 8; }
}

// Static flat Meteocons from @meteocons/svg-static 0.1.0. Embedded so the card and
// standalone preview use the same icons without loading separate resources.
/*
MIT License

Copyright (c) 2020-present Bas Milius

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const WEATHER_ICONS = new Map([
  ['sunny', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48Zz48Zz48Y2lyY2xlIGN4PSI2NCIgY3k9IjYzLjk5OTkiIHI9IjIwIiBmaWxsPSIjRjhBRjE4Ii8+PGc+PHBhdGggZD0iTTYxIDE5QzYxIDE3LjM0MzEgNjIuMzQzMSAxNiA2NCAxNkM2NS42NTY4IDE2IDY3IDE3LjM0MzEgNjcgMTlWMzNDNjcgMzQuNjU2OSA2NS42NTY4IDM2IDY0IDM2QzYyLjM0MzEgMzYgNjEgMzQuNjU2OSA2MSAzM1YxOVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNOTMuNjk4NSAzMC4wNTg5Qzk0Ljg3IDI4Ljg4NzMgOTYuNzY5NiAyOC44ODczIDk3Ljk0MTEgMzAuMDU4OUM5OS4xMTI3IDMxLjIzMDQgOTkuMTEyNyAzMy4xMjk5IDk3Ljk0MTEgMzQuMzAxNUw4OC4wNDE2IDQ0LjIwMUM4Ni44NzAxIDQ1LjM3MjYgODQuOTcwNiA0NS4zNzI2IDgzLjc5OSA0NC4yMDFDODIuNjI3NCA0My4wMjk0IDgyLjYyNzQgNDEuMTI5OSA4My43OTkgMzkuOTU4NEw5My42OTg1IDMwLjA1ODlaIiBmaWxsPSIjRjhBRjE4Ii8+PHBhdGggZD0iTTEwOSA2MUMxMTAuNjU3IDYxIDExMiA2Mi4zNDMyIDExMiA2NEMxMTIgNjUuNjU2OSAxMTAuNjU3IDY3IDEwOSA2N0g5NUM5My4zNDMxIDY3IDkyIDY1LjY1NjkgOTIgNjRDOTIgNjIuMzQzMiA5My4zNDMxIDYxIDk1IDYxSDEwOVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNOTcuOTQxMSA5My42OTg1Qzk5LjExMjcgOTQuODcwMSA5OS4xMTI3IDk2Ljc2OTYgOTcuOTQxMSA5Ny45NDExQzk2Ljc2OTYgOTkuMTEyNyA5NC44NzAxIDk5LjExMjcgOTMuNjk4NSA5Ny45NDExTDgzLjc5OSA4OC4wNDE2QzgyLjYyNzQgODYuODcwMSA4Mi42Mjc0IDg0Ljk3MDYgODMuNzk5IDgzLjc5OUM4NC45NzA2IDgyLjYyNzQgODYuODcwMSA4Mi42Mjc0IDg4LjA0MTYgODMuNzk5TDk3Ljk0MTEgOTMuNjk4NVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNNjEgOTVDNjEgOTMuMzQzMSA2Mi4zNDMxIDkyIDY0IDkyQzY1LjY1NjggOTIgNjcgOTMuMzQzMSA2NyA5NVYxMDlDNjcgMTEwLjY1NyA2NS42NTY4IDExMiA2NCAxMTJDNjIuMzQzMSAxMTIgNjEgMTEwLjY1NyA2MSAxMDlWOTVaIiBmaWxsPSIjRjhBRjE4Ii8+PHBhdGggZD0iTTM5Ljk1ODQgODMuNzk5QzQxLjEyOTkgODIuNjI3NCA0My4wMjk0IDgyLjYyNzQgNDQuMjAxIDgzLjc5OUM0NS4zNzI2IDg0Ljk3MDYgNDUuMzcyNiA4Ni44NzAxIDQ0LjIwMSA4OC4wNDE2TDM0LjMwMTUgOTcuOTQxMUMzMy4xMjk5IDk5LjExMjcgMzEuMjMwNCA5OS4xMTI3IDMwLjA1ODkgOTcuOTQxMUMyOC44ODczIDk2Ljc2OTYgMjguODg3MyA5NC44NyAzMC4wNTg5IDkzLjY5ODVMMzkuOTU4NCA4My43OTlaIiBmaWxsPSIjRjhBRjE4Ii8+PHBhdGggZD0iTTMzIDYxQzM0LjY1NjkgNjEgMzYgNjIuMzQzMSAzNiA2NEMzNiA2NS42NTY4IDM0LjY1NjkgNjcgMzMgNjdIMTlDMTcuMzQzMSA2NyAxNiA2NS42NTY4IDE2IDY0QzE2IDYyLjM0MzEgMTcuMzQzMSA2MSAxOSA2MUgzM1oiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNNDQuMjAxIDM5Ljk1ODRDNDUuMzcyNiA0MS4xMjk5IDQ1LjM3MjYgNDMuMDI5NCA0NC4yMDEgNDQuMjAxQzQzLjAyOTQgNDUuMzcyNiA0MS4xMjk5IDQ1LjM3MjYgMzkuOTU4NCA0NC4yMDFMMzAuMDU4OSAzNC4zMDE1QzI4Ljg4NzMgMzMuMTI5OSAyOC44ODczIDMxLjIzMDUgMzAuMDU4OSAzMC4wNTg5QzMxLjIzMDUgMjguODg3MyAzMy4xMjk5IDI4Ljg4NzMgMzQuMzAxNSAzMC4wNTg5TDQ0LjIwMSAzOS45NTg0WiIgZmlsbD0iI0Y4QUYxOCIvPjwvZz48L2c+PC9nPjwvc3ZnPg=='], // clear-day.svg
  ['clear-night', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48Zz48Zz48cGF0aCBkPSJNNjAuOTYyNCAzMkM0NC42NzY0IDMzLjc1NzYgMzIgNDcuMzYyNCAzMiA2My44OTgyQzMyIDgxLjYyNjcgNDYuNTY3MyA5NiA2NC41MzU4IDk2Qzc5LjY4MjQgOTYgOTIuMzczMyA4NS43NzQ1IDk2IDcxLjk0OTFDNzQuMzgxIDc0LjI2NyA1NS4zMjg4IDUzLjQ2NDMgNjAuOTYyNCAzMloiIGZpbGw9IiM3MkI5RDUiLz48L2c+PC9nPjwvc3ZnPg=='], // clear-night.svg
  ['partlycloudy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0icGFydGx5LWNsb3VkeS1kYXkiIGNsaXAtcGF0aD0idXJsKCNjbGlwMF8yMDQ1XzM5NTY3KSI+PGcgaWQ9IlNreSI+PGcgaWQ9Ik1hc2sgZ3JvdXAiPjxtYXNrIGlkPSJtYXNrMF8yMDQ1XzM5NTY3IiBzdHlsZT0ibWFzay10eXBlOmFscGhhIiBtYXNrVW5pdHM9InVzZXJTcGFjZU9uVXNlIiB4PSIwIiB5PSIwIiB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCI+PGcgaWQ9IkNsb3VkIE1hc2siPjxwYXRoIGlkPSJTdWJ0cmFjdCIgZmlsbC1ydWxlPSJldmVub2RkIiBjbGlwLXJ1bGU9ImV2ZW5vZGQiIGQ9Ik0xMjggMEgwVjEyOEgxMjhWMFpNMzcuOTUxOSA5M0g5MC45NzUyQzEwMC4yMjcgOTMgMTA3Ljk5OCA4NS4zNTMgMTA3Ljk5OCA3Ni4wMjgxQzEwNy45OTggNjguMDIxNyAxMDIuMzA1IDYxLjM1MDEgOTQuOTI0OCA1OS41NTEyQzk1LjM2MTkgNDkuOTAwNSA4OS42NzQ0IDQwLjYwOTMgODAuNTUwOSAzNi43OTIyQzcxLjEwNzEgMzIuODQxMSA2MC4wNjY0IDM1LjYxMTkgNTMuNTMwNSA0My4yMzg0QzQ4LjU3MDIgNDEuNTk1NiA0Mi45ODE1IDQyLjI5NTcgMzguNTc0MSA0NS4yOTA3QzM0LjE0NTkgNDguMjk5OCAzMS40MzA1IDUzLjI4MDkgMzEuMTg0NiA1OC41Mzc5QzI0LjA2MzMgNjEuNDYzIDE5LjMyNzggNjguODUwNiAyMC4wNzc2IDc2Ljc4MzlDMjAuOTQyIDg1LjkyOTUgMjguODI4NSA5My4wMDE4IDM3Ljk1MTkgOTNaIiBmaWxsPSJibGFjayIvPjwvZz48L21hc2s+PGcgbWFzaz0idXJsKCNtYXNrMF8yMDQ1XzM5NTY3KSI+PGcgaWQ9IlN1biI+PGNpcmNsZSBpZD0iQ29yZSIgY3g9IjM5IiBjeT0iNTEiIHI9IjkiIGZpbGw9IiNGOEFGMTgiLz48ZyBpZD0iUmF5cyI+PHBhdGggZD0iTTM3LjY4NzUgMzEuMzEyNUMzNy42ODc1IDMwLjU4NzYgMzguMjc1MSAzMCAzOSAzMEMzOS43MjQ5IDMwIDQwLjMxMjUgMzAuNTg3NiA0MC4zMTI1IDMxLjMxMjVWMzcuNDM3NUM0MC4zMTI1IDM4LjE2MjQgMzkuNzI0OSAzOC43NSAzOSAzOC43NUMzOC4yNzUxIDM4Ljc1IDM3LjY4NzUgMzguMTYyNCAzNy42ODc1IDM3LjQzNzVWMzEuMzEyNVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNNTEuOTkzMSAzNi4xNTA4QzUyLjUwNTYgMzUuNjM4MiA1My4zMzY3IDM1LjYzODIgNTMuODQ5MiAzNi4xNTA4QzU0LjM2MTggMzYuNjYzMyA1NC4zNjE4IDM3LjQ5NDMgNTMuODQ5MiAzOC4wMDY5TDQ5LjUxODIgNDIuMzM3OUM0OS4wMDU2IDQyLjg1MDUgNDguMTc0NiA0Mi44NTA1IDQ3LjY2MjEgNDIuMzM3OUM0Ny4xNDk1IDQxLjgyNTQgNDcuMTQ5NSA0MC45OTQ0IDQ3LjY2MjEgNDAuNDgxOEw1MS45OTMxIDM2LjE1MDhaIiBmaWxsPSIjRjhBRjE4Ii8+PHBhdGggZD0iTTU4LjY4NzUgNDkuNjg3NUM1OS40MTI0IDQ5LjY4NzUgNjAgNTAuMjc1MSA2MCA1MUM2MCA1MS43MjQ5IDU5LjQxMjQgNTIuMzEyNSA1OC42ODc1IDUyLjMxMjVINTIuNTYyNUM1MS44Mzc2IDUyLjMxMjUgNTEuMjUgNTEuNzI0OSA1MS4yNSA1MUM1MS4yNSA1MC4yNzUxIDUxLjgzNzYgNDkuNjg3NSA1Mi41NjI1IDQ5LjY4NzVINTguNjg3NVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNNTMuODQ5MiA2My45OTMxQzU0LjM2MTggNjQuNTA1NyA1NC4zNjE4IDY1LjMzNjcgNTMuODQ5MiA2NS44NDkyQzUzLjMzNjcgNjYuMzYxOCA1Mi41MDU2IDY2LjM2MTggNTEuOTkzMSA2NS44NDkyTDQ3LjY2MjEgNjEuNTE4MkM0Ny4xNDk1IDYxLjAwNTcgNDcuMTQ5NSA2MC4xNzQ2IDQ3LjY2MjEgNTkuNjYyMUM0OC4xNzQ2IDU5LjE0OTUgNDkuMDA1NyA1OS4xNDk1IDQ5LjUxODIgNTkuNjYyMUw1My44NDkyIDYzLjk5MzFaIiBmaWxsPSIjRjhBRjE4Ii8+PHBhdGggZD0iTTM3LjY4NzUgNjQuNTYyNUMzNy42ODc1IDYzLjgzNzYgMzguMjc1MSA2My4yNSAzOSA2My4yNUMzOS43MjQ5IDYzLjI1IDQwLjMxMjUgNjMuODM3NiA0MC4zMTI1IDY0LjU2MjVWNzAuNjg3NUM0MC4zMTI1IDcxLjQxMjQgMzkuNzI0OSA3MiAzOSA3MkMzOC4yNzUxIDcyIDM3LjY4NzUgNzEuNDEyNCAzNy42ODc1IDcwLjY4NzVWNjQuNTYyNVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNMjguNDgxOCA1OS42NjIxQzI4Ljk5NDMgNTkuMTQ5NSAyOS44MjU0IDU5LjE0OTUgMzAuMzM3OSA1OS42NjIxQzMwLjg1MDUgNjAuMTc0NiAzMC44NTA1IDYxLjAwNTYgMzAuMzM3OSA2MS41MTgyTDI2LjAwNjkgNjUuODQ5MkMyNS40OTQzIDY2LjM2MTggMjQuNjYzMyA2Ni4zNjE4IDI0LjE1MDggNjUuODQ5MkMyMy42MzgyIDY1LjMzNjcgMjMuNjM4MiA2NC41MDU2IDI0LjE1MDggNjMuOTkzMUwyOC40ODE4IDU5LjY2MjFaIiBmaWxsPSIjRjhBRjE4Ii8+PHBhdGggZD0iTTI1LjQzNzUgNDkuNjg3NUMyNi4xNjI0IDQ5LjY4NzUgMjYuNzUgNTAuMjc1MSAyNi43NSA1MUMyNi43NSA1MS43MjQ5IDI2LjE2MjQgNTIuMzEyNSAyNS40Mzc1IDUyLjMxMjVIMTkuMzEyNUMxOC41ODc2IDUyLjMxMjUgMTggNTEuNzI0OSAxOCA1MUMxOCA1MC4yNzUxIDE4LjU4NzYgNDkuNjg3NSAxOS4zMTI1IDQ5LjY4NzVIMjUuNDM3NVoiIGZpbGw9IiNGOEFGMTgiLz48cGF0aCBkPSJNMzAuMzM3OSA0MC40ODE4QzMwLjg1MDUgNDAuOTk0NCAzMC44NTA1IDQxLjgyNTQgMzAuMzM3OSA0Mi4zMzc5QzI5LjgyNTQgNDIuODUwNSAyOC45OTQ0IDQyLjg1MDUgMjguNDgxOCA0Mi4zMzc5TDI0LjE1MDggMzguMDA2OUMyMy42MzgyIDM3LjQ5NDQgMjMuNjM4MiAzNi42NjMzIDI0LjE1MDggMzYuMTUwOEMyNC42NjMzIDM1LjYzODIgMjUuNDk0NCAzNS42MzgyIDI2LjAwNjkgMzYuMTUwOEwzMC4zMzc5IDQwLjQ4MThaIiBmaWxsPSIjRjhBRjE4Ii8+PC9nPjwvZz48L2c+PC9nPjxnIGlkPSJDbG91ZHMiPjxnIGlkPSJDbG91ZCI+PHBhdGggaWQ9IkNsb3VkXzIiIGQ9Ik05MC4zODg2IDYzLjA4NTZDOTIuNjgzOCA1My44ODE5IDg3Ljc0MDggNDQuMTM1NyA3OS4wMDg1IDQwLjQ4MjJDNzAuMjY1MyAzNi44MjQyIDU5LjgyNzcgNDAuMTM3NSA1NC44MzcyIDQ4LjIxMTVDNTAuNTM2MyA0NS42MjUgNDQuOTc1MiA0NS43NzgxIDQwLjgyMzkgNDguNTk5MUMzNi42ODMyIDUxLjQxMjggMzQuNDk5NiA1Ni41MTQzIDM1LjM0OTkgNjEuNDUzOUMyOC4zOTI2IDYyLjc2ODUgMjMuMzkzNCA2OS4zMzkzIDI0LjA2MTQgNzYuNDA3NkMyNC43Mjk3IDgzLjQ3NzYgMzAuODcxOCA4OS4wMDE4IDM3Ljk1MzQgODlDNTUuNjA2NiA4OSA3My4zMDYgODkgOTAuOTc2NyA4OUM5OC4wNDQ2IDg5IDEwNCA4My4xMTg5IDEwNCA3Ni4wMjgxQzEwNCA2OC43MDE1IDk3LjY3NzUgNjIuNzY3NCA5MC4zODg2IDYzLjA4NTZaIiBmaWxsPSIjRTZFRkZDIi8+PC9nPjwvZz48L2c+PC9nPjxkZWZzPjxjbGlwUGF0aCBpZD0iY2xpcDBfMjA0NV8zOTU2NyI+PHJlY3Qgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiIGZpbGw9IndoaXRlIi8+PC9jbGlwUGF0aD48L2RlZnM+PC9zdmc+'], // partly-cloudy-day.svg
  ['cloudy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0ib3ZlcmNhc3QiIGNsaXAtcGF0aD0idXJsKCNjbGlwMF8yMDQ1XzM5NTcxKSI+PGcgaWQ9IlNreSI+PGcgaWQ9IkNsb3VkcyIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAxXzIwNDVfMzk1NzEpIj48ZyBpZD0iTWFzayBncm91cCI+PG1hc2sgaWQ9Im1hc2swXzIwNDVfMzk1NzEiIHN0eWxlPSJtYXNrLXR5cGU6YWxwaGEiIG1hc2tVbml0cz0idXNlclNwYWNlT25Vc2UiIHg9IjAiIHk9IjAiIHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4Ij48ZyBpZD0iQ2xvdWQgTWFzayI+PHBhdGggaWQ9IlN1YnRyYWN0IiBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTEyOCAwSDBWMTI4SDEyOFYwWk0zNy45NTE5IDkzSDkwLjk3NTJDMTAwLjIyNyA5MyAxMDcuOTk4IDg1LjM1MyAxMDcuOTk4IDc2LjAyODFDMTA3Ljk5OCA2OC4wMjE3IDEwMi4zMDUgNjEuMzUwMSA5NC45MjQ4IDU5LjU1MTJDOTUuMzYxOSA0OS45MDA1IDg5LjY3NDQgNDAuNjA5MyA4MC41NTA5IDM2Ljc5MjJDNzEuMTA3MSAzMi44NDExIDYwLjA2NjQgMzUuNjExOSA1My41MzA1IDQzLjIzODRDNDguNTcwMiA0MS41OTU2IDQyLjk4MTUgNDIuMjk1NyAzOC41NzQxIDQ1LjI5MDdDMzQuMTQ1OSA0OC4yOTk4IDMxLjQzMDUgNTMuMjgwOSAzMS4xODQ2IDU4LjUzNzlDMjQuMDYzMyA2MS40NjMgMTkuMzI3OCA2OC44NTA2IDIwLjA3NzYgNzYuNzgzOUMyMC45NDIgODUuOTI5NSAyOC44Mjg1IDkzLjAwMTggMzcuOTUxOSA5M1oiIGZpbGw9ImJsYWNrIi8+PC9nPjwvbWFzaz48ZyBtYXNrPSJ1cmwoI21hc2swXzIwNDVfMzk1NzEpIj48ZyBpZD0iU2Vjb25kYXJ5IENsb3VkIj48cGF0aCBpZD0iQ2xvdWQiIGQ9Ik0xMDEuMTk0IDU1LjU2MjFDMTAyLjM2NyA1MS4wNSA5OS43NjAyIDQ2LjQyMjUgOTUuNTA0MyA0NC43MTMzQzkxLjE5MTkgNDIuOTgxMyA4NS45NjEyIDQ0LjQ3NDMgODMuNDE4NiA0OC40MjNDODEuMjY0OCA0Ny4xNzk3IDc4LjQ5NiA0Ny4yNDk2IDc2LjQxMTkgNDguNjA5Qzc0LjM4MDggNDkuOTM0IDczLjI0MzQgNTIuMzcyIDczLjY3NSA1NC43Nzg5QzcwLjI5OTggNTUuMzkxMSA2Ny42ODc0IDU4LjQ2ODggNjguMDMwNyA2MS45NTYxQzY4LjM3NDggNjUuNDUxMSA3MS41Mzk0IDY4LjAwMDggNzQuOTc2NyA2OEM4My44MTI2IDY4IDkyLjY1MTQgNjcuOTkyNSAxMDEuNDg4IDY4QzEwNC45MTEgNjggMTA4IDY1LjI4NDkgMTA4IDYxLjc3NEMxMDggNTguMTQyOCAxMDQuNzIxIDU1LjQxNDIgMTAxLjE5NCA1NS41NjIxWiIgZmlsbD0iI0IwQkNDRCIvPjwvZz48L2c+PC9nPjxnIGlkPSJDbG91ZF8yIj48cGF0aCBpZD0iQ2xvdWRfMyIgZD0iTTkwLjM4ODYgNjMuMDg1NkM5Mi42ODM4IDUzLjg4MTkgODcuNzQwOCA0NC4xMzU3IDc5LjAwODUgNDAuNDgyMkM3MC4yNjUzIDM2LjgyNDIgNTkuODI3NyA0MC4xMzc1IDU0LjgzNzIgNDguMjExNUM1MC41MzYzIDQ1LjYyNSA0NC45NzUyIDQ1Ljc3ODEgNDAuODIzOSA0OC41OTkxQzM2LjY4MzIgNTEuNDEyOCAzNC40OTk2IDU2LjUxNDMgMzUuMzQ5OSA2MS40NTM5QzI4LjM5MjYgNjIuNzY4NSAyMy4zOTM0IDY5LjMzOTMgMjQuMDYxNCA3Ni40MDc2QzI0LjcyOTcgODMuNDc3NiAzMC44NzE4IDg5LjAwMTggMzcuOTUzNCA4OUM1NS42MDY2IDg5IDczLjMwNiA4OSA5MC45NzY3IDg5Qzk4LjA0NDYgODkgMTA0IDgzLjExODkgMTA0IDc2LjAyODFDMTA0IDY4LjcwMTUgOTcuNjc3NSA2Mi43Njc0IDkwLjM4ODYgNjMuMDg1NloiIGZpbGw9IiNFNkVGRkMiLz48L2c+PC9nPjwvZz48L2c+PGRlZnM+PGNsaXBQYXRoIGlkPSJjbGlwMF8yMDQ1XzM5NTcxIj48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjxjbGlwUGF0aCBpZD0iY2xpcDFfMjA0NV8zOTU3MSI+PHJlY3Qgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiIGZpbGw9IndoaXRlIi8+PC9jbGlwUGF0aD48L2RlZnM+PC9zdmc+'], // overcast.svg
  ['rainy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0ib3ZlcmNhc3QtcmFpbiIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAwXzIwNDVfMzk1OTYpIj48ZyBpZD0iU2t5Ij48ZyBpZD0iQ2xvdWRzIiBjbGlwLXBhdGg9InVybCgjY2xpcDFfMjA0NV8zOTU5NikiPjxnIGlkPSJNYXNrIGdyb3VwIj48bWFzayBpZD0ibWFzazBfMjA0NV8zOTU5NiIgc3R5bGU9Im1hc2stdHlwZTphbHBoYSIgbWFza1VuaXRzPSJ1c2VyU3BhY2VPblVzZSIgeD0iMCIgeT0iMCIgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiPjxnIGlkPSJDbG91ZCBNYXNrIj48cGF0aCBpZD0iU3VidHJhY3QiIGZpbGwtcnVsZT0iZXZlbm9kZCIgY2xpcC1ydWxlPSJldmVub2RkIiBkPSJNMTI4IDBIMFYxMjhIMTI4VjBaTTM3Ljk1MTkgOTNIOTAuOTc1MkMxMDAuMjI3IDkzIDEwNy45OTggODUuMzUzIDEwNy45OTggNzYuMDI4MUMxMDcuOTk4IDY4LjAyMTcgMTAyLjMwNSA2MS4zNTAxIDk0LjkyNDggNTkuNTUxMkM5NS4zNjE5IDQ5LjkwMDUgODkuNjc0NCA0MC42MDkzIDgwLjU1MDkgMzYuNzkyMkM3MS4xMDcxIDMyLjg0MTEgNjAuMDY2NCAzNS42MTE5IDUzLjUzMDUgNDMuMjM4NEM0OC41NzAyIDQxLjU5NTYgNDIuOTgxNSA0Mi4yOTU3IDM4LjU3NDEgNDUuMjkwN0MzNC4xNDU5IDQ4LjI5OTggMzEuNDMwNSA1My4yODA5IDMxLjE4NDYgNTguNTM3OUMyNC4wNjMzIDYxLjQ2MyAxOS4zMjc4IDY4Ljg1MDYgMjAuMDc3NiA3Ni43ODM5QzIwLjk0MiA4NS45Mjk1IDI4LjgyODUgOTMuMDAxOCAzNy45NTE5IDkzWiIgZmlsbD0iYmxhY2siLz48L2c+PC9tYXNrPjxnIG1hc2s9InVybCgjbWFzazBfMjA0NV8zOTU5NikiPjxnIGlkPSJTZWNvbmRhcnkgQ2xvdWQiPjxwYXRoIGlkPSJDbG91ZCIgZD0iTTEwMS4xOTQgNTUuNTYyMUMxMDIuMzY3IDUxLjA1IDk5Ljc2MDIgNDYuNDIyNSA5NS41MDQzIDQ0LjcxMzNDOTEuMTkxOSA0Mi45ODEzIDg1Ljk2MTIgNDQuNDc0MyA4My40MTg2IDQ4LjQyM0M4MS4yNjQ4IDQ3LjE3OTcgNzguNDk2IDQ3LjI0OTYgNzYuNDExOSA0OC42MDlDNzQuMzgwOCA0OS45MzQgNzMuMjQzNCA1Mi4zNzIgNzMuNjc1IDU0Ljc3ODlDNzAuMjk5OCA1NS4zOTExIDY3LjY4NzQgNTguNDY4OCA2OC4wMzA3IDYxLjk1NjFDNjguMzc0OCA2NS40NTExIDcxLjUzOTQgNjguMDAwOCA3NC45NzY3IDY4QzgzLjgxMjYgNjggOTIuNjUxNCA2Ny45OTI1IDEwMS40ODggNjhDMTA0LjkxMSA2OCAxMDggNjUuMjg0OSAxMDggNjEuNzc0QzEwOCA1OC4xNDI4IDEwNC43MjEgNTUuNDE0MiAxMDEuMTk0IDU1LjU2MjFaIiBmaWxsPSIjQjBCQ0NEIi8+PC9nPjwvZz48L2c+PGcgaWQ9IkNsb3VkXzIiPjxwYXRoIGlkPSJDbG91ZF8zIiBkPSJNOTAuMzg4NiA2My4wODU2QzkyLjY4MzggNTMuODgxOSA4Ny43NDA4IDQ0LjEzNTcgNzkuMDA4NSA0MC40ODIyQzcwLjI2NTMgMzYuODI0MiA1OS44Mjc3IDQwLjEzNzUgNTQuODM3MiA0OC4yMTE1QzUwLjUzNjMgNDUuNjI1IDQ0Ljk3NTIgNDUuNzc4MSA0MC44MjM5IDQ4LjU5OTFDMzYuNjgzMiA1MS40MTI4IDM0LjQ5OTYgNTYuNTE0MyAzNS4zNDk5IDYxLjQ1MzlDMjguMzkyNiA2Mi43Njg1IDIzLjM5MzQgNjkuMzM5MyAyNC4wNjE0IDc2LjQwNzZDMjQuNzI5NyA4My40Nzc2IDMwLjg3MTggODkuMDAxOCAzNy45NTM0IDg5QzU1LjYwNjYgODkgNzMuMzA2IDg5IDkwLjk3NjcgODlDOTguMDQ0NiA4OSAxMDQgODMuMTE4OSAxMDQgNzYuMDI4MUMxMDQgNjguNzAxNSA5Ny42Nzc1IDYyLjc2NzQgOTAuMzg4NiA2My4wODU2WiIgZmlsbD0iI0U2RUZGQyIvPjwvZz48L2c+PC9nPjxnIGlkPSJQcmVjaXBpdGF0aW9uIj48ZyBpZD0iUmFpbmRyb3BzIj48cGF0aCBpZD0iUmFpbmRyb3AgMSIgZD0iTTUyIDgzVjk1IiBzdHJva2U9IiMwQTVBRDQiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLCA4KSIvPjxwYXRoIGlkPSJSYWluZHJvcCAyIiBkPSJNNjQgODNWOTUiIHN0cm9rZT0iIzBBNUFENCIgc3Ryb2tlLXdpZHRoPSI0IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAsIDApIi8+PHBhdGggaWQ9IlJhaW5kcm9wIDMiIGQ9Ik03NiA4M1Y5NSIgc3Ryb2tlPSIjMEE1QUQ0IiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgOCkiLz48L2c+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfMzk1OTYiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PGNsaXBQYXRoIGlkPSJjbGlwMV8yMDQ1XzM5NTk2Ij48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjwvZGVmcz48L3N2Zz4='], // overcast-rain.svg
  ['pouring', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0iZXh0cmVtZS1yYWluIiBjbGlwLXBhdGg9InVybCgjY2xpcDBfMjA0NV8zOTYwNSkiPjxnIGlkPSJTa3kiPjxnIGlkPSJDbG91ZHMiIGNsaXAtcGF0aD0idXJsKCNjbGlwMV8yMDQ1XzM5NjA1KSI+PGcgaWQ9Ik1hc2sgZ3JvdXAiPjxtYXNrIGlkPSJtYXNrMF8yMDQ1XzM5NjA1IiBzdHlsZT0ibWFzay10eXBlOmFscGhhIiBtYXNrVW5pdHM9InVzZXJTcGFjZU9uVXNlIiB4PSIwIiB5PSIwIiB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCI+PGcgaWQ9IkNsb3VkIE1hc2siPjxwYXRoIGlkPSJTdWJ0cmFjdCIgZmlsbC1ydWxlPSJldmVub2RkIiBjbGlwLXJ1bGU9ImV2ZW5vZGQiIGQ9Ik0xMjggMEgwVjEyOEgxMjhWMFpNMzcuOTUxOSA5M0g5MC45NzUyQzEwMC4yMjcgOTMgMTA3Ljk5OCA4NS4zNTMgMTA3Ljk5OCA3Ni4wMjgxQzEwNy45OTggNjguMDIxNyAxMDIuMzA1IDYxLjM1MDEgOTQuOTI0OCA1OS41NTEyQzk1LjM2MTkgNDkuOTAwNSA4OS42NzQ0IDQwLjYwOTMgODAuNTUwOSAzNi43OTIyQzcxLjEwNzEgMzIuODQxMSA2MC4wNjY0IDM1LjYxMTkgNTMuNTMwNSA0My4yMzg0QzQ4LjU3MDIgNDEuNTk1NiA0Mi45ODE1IDQyLjI5NTcgMzguNTc0MSA0NS4yOTA3QzM0LjE0NTkgNDguMjk5OCAzMS40MzA1IDUzLjI4MDkgMzEuMTg0NiA1OC41Mzc5QzI0LjA2MzMgNjEuNDYzIDE5LjMyNzggNjguODUwNiAyMC4wNzc2IDc2Ljc4MzlDMjAuOTQyIDg1LjkyOTUgMjguODI4NSA5My4wMDE4IDM3Ljk1MTkgOTNaIiBmaWxsPSJibGFjayIvPjwvZz48L21hc2s+PGcgbWFzaz0idXJsKCNtYXNrMF8yMDQ1XzM5NjA1KSI+PGcgaWQ9IlNlY29uZGFyeSBDbG91ZCI+PHBhdGggaWQ9IkNsb3VkIiBkPSJNMTAxLjE5NCA1NS41NjIxQzEwMi4zNjcgNTEuMDUgOTkuNzYwMiA0Ni40MjI1IDk1LjUwNDMgNDQuNzEzM0M5MS4xOTE5IDQyLjk4MTMgODUuOTYxMiA0NC40NzQzIDgzLjQxODYgNDguNDIzQzgxLjI2NDggNDcuMTc5NyA3OC40OTYgNDcuMjQ5NiA3Ni40MTE5IDQ4LjYwOUM3NC4zODA4IDQ5LjkzNCA3My4yNDM0IDUyLjM3MiA3My42NzUgNTQuNzc4OUM3MC4yOTk4IDU1LjM5MTEgNjcuNjg3NCA1OC40Njg4IDY4LjAzMDcgNjEuOTU2MUM2OC4zNzQ4IDY1LjQ1MTEgNzEuNTM5NCA2OC4wMDA4IDc0Ljk3NjcgNjhDODMuODEyNiA2OCA5Mi42NTE0IDY3Ljk5MjUgMTAxLjQ4OCA2OEMxMDQuOTExIDY4IDEwOCA2NS4yODQ5IDEwOCA2MS43NzRDMTA4IDU4LjE0MjggMTA0LjcyMSA1NS40MTQyIDEwMS4xOTQgNTUuNTYyMVoiIGZpbGw9IiNCMEJDQ0QiLz48L2c+PC9nPjwvZz48ZyBpZD0iQ2xvdWRfMiI+PHBhdGggaWQ9IkNsb3VkXzMiIGQ9Ik05MC4zODg2IDYzLjA4NTZDOTIuNjgzOCA1My44ODE5IDg3Ljc0MDggNDQuMTM1NyA3OS4wMDg1IDQwLjQ4MjJDNzAuMjY1MyAzNi44MjQyIDU5LjgyNzcgNDAuMTM3NSA1NC44MzcyIDQ4LjIxMTVDNTAuNTM2MyA0NS42MjUgNDQuOTc1MiA0NS43NzgxIDQwLjgyMzkgNDguNTk5MUMzNi42ODMyIDUxLjQxMjggMzQuNDk5NiA1Ni41MTQzIDM1LjM0OTkgNjEuNDUzOUMyOC4zOTI2IDYyLjc2ODUgMjMuMzkzNCA2OS4zMzkzIDI0LjA2MTQgNzYuNDA3NkMyNC43Mjk3IDgzLjQ3NzYgMzAuODcxOCA4OS4wMDE4IDM3Ljk1MzQgODlDNTUuNjA2NiA4OSA3My4zMDYgODkgOTAuOTc2NyA4OUM5OC4wNDQ2IDg5IDEwNCA4My4xMTg5IDEwNCA3Ni4wMjgxQzEwNCA2OC43MDE1IDk3LjY3NzUgNjIuNzY3NCA5MC4zODg2IDYzLjA4NTZaIiBmaWxsPSIjN0M4Q0EyIi8+PC9nPjwvZz48L2c+PGcgaWQ9IlByZWNpcGl0YXRpb24iPjxnIGlkPSJSYWluZHJvcHMiPjxwYXRoIGlkPSJSYWluZHJvcCAxIiBkPSJNNTIgODNWOTUiIHN0cm9rZT0iIzBBNUFENCIgc3Ryb2tlLXdpZHRoPSI0IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAsIDgpIi8+PHBhdGggaWQ9IlJhaW5kcm9wIDIiIGQ9Ik02NCA4M1Y5NSIgc3Ryb2tlPSIjMEE1QUQ0IiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgMCkiLz48cGF0aCBpZD0iUmFpbmRyb3AgMyIgZD0iTTc2IDgzVjk1IiBzdHJva2U9IiMwQTVBRDQiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLCA4KSIvPjwvZz48L2c+PC9nPjxkZWZzPjxjbGlwUGF0aCBpZD0iY2xpcDBfMjA0NV8zOTYwNSI+PHJlY3Qgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiIGZpbGw9IndoaXRlIi8+PC9jbGlwUGF0aD48Y2xpcFBhdGggaWQ9ImNsaXAxXzIwNDVfMzk2MDUiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PC9kZWZzPjwvc3ZnPg=='], // extreme-rain.svg
  ['lightning', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0idGh1bmRlcnN0b3JtcyIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAwXzIwNDVfMzk4NTEpIj48ZyBpZD0iU2t5Ij48ZyBpZD0iQ2xvdWRzIj48ZyBpZD0iQ2xvdWQiPjxwYXRoIGlkPSJDbG91ZF8yIiBkPSJNOTAuMzg4NyA2My4wODU2QzkyLjY4NCA1My44ODE5IDg3Ljc0MSA0NC4xMzU3IDc5LjAwODcgNDAuNDgyMkM3MC4yNjU0IDM2LjgyNDIgNTkuODI3OCA0MC4xMzc1IDU0LjgzNzMgNDguMjExNUM1MC41MzY0IDQ1LjYyNSA0NC45NzUzIDQ1Ljc3ODEgNDAuODI0IDQ4LjU5OTFDMzYuNjgzMyA1MS40MTI4IDM0LjQ5OTggNTYuNTE0MyAzNS4zNSA2MS40NTM5QzI4LjM5MjcgNjIuNzY4NSAyMy4zOTM1IDY5LjMzOTMgMjQuMDYxNiA3Ni40MDc2QzI0LjcyOTggODMuNDc3NiAzMC44NzIgODkuMDAxOCAzNy45NTM1IDg5QzU1LjYwNjcgODkgNzMuMzA2MSA4OSA5MC45NzY4IDg5Qzk4LjA0NDcgODkgMTA0IDgzLjExODkgMTA0IDc2LjAyODFDMTA0IDY4LjcwMTUgOTcuNjc3NiA2Mi43Njc0IDkwLjM4ODcgNjMuMDg1NloiIGZpbGw9IiNFNkVGRkMiLz48L2c+PC9nPjwvZz48ZyBpZD0iTGlnaHRuaW5nIj48cGF0aCBpZD0iTGlnaHRuaW5nIEJvbHQiIGQ9Ik02MC4wMDAzIDY4TDUyIDkwLjkwOTJINjAuMDAwM0w1NS45OTk1IDExMEw3NiA4My4yNzI4SDYzLjk5OTZMNzEuOTk5OSA2OEg2MC4wMDAzWiIgZmlsbD0iI0Y2QTgyMyIvPjwvZz48L2c+PGRlZnM+PGNsaXBQYXRoIGlkPSJjbGlwMF8yMDQ1XzM5ODUxIj48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjwvZGVmcz48L3N2Zz4='], // thunderstorms.svg
  ['lightning-rainy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0idGh1bmRlcnN0b3Jtcy1yYWluIiBjbGlwLXBhdGg9InVybCgjY2xpcDBfMjA0NV8zOTg4NCkiPjxnIGlkPSJTa3kiPjxnIGlkPSJDbG91ZHMiPjxnIGlkPSJDbG91ZCI+PHBhdGggaWQ9IkNsb3VkXzIiIGQ9Ik05MC4zODg3IDYzLjA4NTZDOTIuNjg0IDUzLjg4MTkgODcuNzQxIDQ0LjEzNTcgNzkuMDA4NyA0MC40ODIyQzcwLjI2NTQgMzYuODI0MiA1OS44Mjc4IDQwLjEzNzUgNTQuODM3MyA0OC4yMTE1QzUwLjUzNjQgNDUuNjI1IDQ0Ljk3NTMgNDUuNzc4MSA0MC44MjQgNDguNTk5MUMzNi42ODMzIDUxLjQxMjggMzQuNDk5OCA1Ni41MTQzIDM1LjM1IDYxLjQ1MzlDMjguMzkyNyA2Mi43Njg1IDIzLjM5MzUgNjkuMzM5MyAyNC4wNjE2IDc2LjQwNzZDMjQuNzI5OCA4My40Nzc2IDMwLjg3MiA4OS4wMDE4IDM3Ljk1MzUgODlDNTUuNjA2NyA4OSA3My4zMDYxIDg5IDkwLjk3NjggODlDOTguMDQ0NyA4OSAxMDQgODMuMTE4OSAxMDQgNzYuMDI4MUMxMDQgNjguNzAxNSA5Ny42Nzc2IDYyLjc2NzQgOTAuMzg4NyA2My4wODU2WiIgZmlsbD0iI0U2RUZGQyIvPjwvZz48L2c+PC9nPjxnIGlkPSJQcmVjaXBpdGF0aW9uIj48ZyBpZD0iUmFpbmRyb3BzIj48cGF0aCBpZD0iUmFpbmRyb3AgMSIgZD0iTTUyIDgzVjk1IiBzdHJva2U9IiMwQTVBRDQiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLCA4KSIvPjxwYXRoIGlkPSJSYWluZHJvcCAyIiBkPSJNNjQgODNWOTUiIHN0cm9rZT0iIzBBNUFENCIgc3Ryb2tlLXdpZHRoPSI0IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAsIDApIi8+PHBhdGggaWQ9IlJhaW5kcm9wIDMiIGQ9Ik03NiA4M1Y5NSIgc3Ryb2tlPSIjMEE1QUQ0IiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgOCkiLz48L2c+PC9nPjxnIGlkPSJMaWdodG5pbmciPjxwYXRoIGlkPSJMaWdodG5pbmcgQm9sdCIgZD0iTTYwLjAwMDMgNjhMNTIgOTAuOTA5Mkg2MC4wMDAzTDU1Ljk5OTUgMTEwTDc2IDgzLjI3MjhINjMuOTk5Nkw3MS45OTk5IDY4SDYwLjAwMDNaIiBmaWxsPSIjRjZBODIzIi8+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfMzk4ODQiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PC9kZWZzPjwvc3ZnPg=='], // thunderstorms-rain.svg
  ['snowy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0ib3ZlcmNhc3Qtc25vdyIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAwXzIwNDVfMzk2OTUpIj48ZyBpZD0iU2t5Ij48ZyBpZD0iQ2xvdWRzIiBjbGlwLXBhdGg9InVybCgjY2xpcDFfMjA0NV8zOTY5NSkiPjxnIGlkPSJNYXNrIGdyb3VwIj48bWFzayBpZD0ibWFzazBfMjA0NV8zOTY5NSIgc3R5bGU9Im1hc2stdHlwZTphbHBoYSIgbWFza1VuaXRzPSJ1c2VyU3BhY2VPblVzZSIgeD0iMCIgeT0iMCIgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiPjxnIGlkPSJDbG91ZCBNYXNrIj48cGF0aCBpZD0iU3VidHJhY3QiIGZpbGwtcnVsZT0iZXZlbm9kZCIgY2xpcC1ydWxlPSJldmVub2RkIiBkPSJNMTI4IDBIMFYxMjhIMTI4VjBaTTM3Ljk1MTkgOTNIOTAuOTc1MkMxMDAuMjI3IDkzIDEwNy45OTggODUuMzUzIDEwNy45OTggNzYuMDI4MUMxMDcuOTk4IDY4LjAyMTcgMTAyLjMwNSA2MS4zNTAxIDk0LjkyNDggNTkuNTUxMkM5NS4zNjE5IDQ5LjkwMDUgODkuNjc0NCA0MC42MDkzIDgwLjU1MDkgMzYuNzkyMkM3MS4xMDcxIDMyLjg0MTEgNjAuMDY2NCAzNS42MTE5IDUzLjUzMDUgNDMuMjM4NEM0OC41NzAyIDQxLjU5NTYgNDIuOTgxNSA0Mi4yOTU3IDM4LjU3NDEgNDUuMjkwN0MzNC4xNDU5IDQ4LjI5OTggMzEuNDMwNSA1My4yODA5IDMxLjE4NDYgNTguNTM3OUMyNC4wNjMzIDYxLjQ2MyAxOS4zMjc4IDY4Ljg1MDYgMjAuMDc3NiA3Ni43ODM5QzIwLjk0MiA4NS45Mjk1IDI4LjgyODUgOTMuMDAxOCAzNy45NTE5IDkzWiIgZmlsbD0iYmxhY2siLz48L2c+PC9tYXNrPjxnIG1hc2s9InVybCgjbWFzazBfMjA0NV8zOTY5NSkiPjxnIGlkPSJTZWNvbmRhcnkgQ2xvdWQiPjxwYXRoIGlkPSJDbG91ZCIgZD0iTTEwMS4xOTQgNTUuNTYyMUMxMDIuMzY3IDUxLjA1IDk5Ljc2MDIgNDYuNDIyNSA5NS41MDQzIDQ0LjcxMzNDOTEuMTkxOSA0Mi45ODEzIDg1Ljk2MTIgNDQuNDc0MyA4My40MTg2IDQ4LjQyM0M4MS4yNjQ4IDQ3LjE3OTcgNzguNDk2IDQ3LjI0OTYgNzYuNDExOSA0OC42MDlDNzQuMzgwOCA0OS45MzQgNzMuMjQzNCA1Mi4zNzIgNzMuNjc1IDU0Ljc3ODlDNzAuMjk5OCA1NS4zOTExIDY3LjY4NzQgNTguNDY4OCA2OC4wMzA3IDYxLjk1NjFDNjguMzc0OCA2NS40NTExIDcxLjUzOTQgNjguMDAwOCA3NC45NzY3IDY4QzgzLjgxMjYgNjggOTIuNjUxNCA2Ny45OTI1IDEwMS40ODggNjhDMTA0LjkxMSA2OCAxMDggNjUuMjg0OSAxMDggNjEuNzc0QzEwOCA1OC4xNDI4IDEwNC43MjEgNTUuNDE0MiAxMDEuMTk0IDU1LjU2MjFaIiBmaWxsPSIjQjBCQ0NEIi8+PC9nPjwvZz48L2c+PGcgaWQ9IkNsb3VkXzIiPjxwYXRoIGlkPSJDbG91ZF8zIiBkPSJNOTAuMzg4NiA2My4wODU2QzkyLjY4MzggNTMuODgxOSA4Ny43NDA4IDQ0LjEzNTcgNzkuMDA4NSA0MC40ODIyQzcwLjI2NTMgMzYuODI0MiA1OS44Mjc3IDQwLjEzNzUgNTQuODM3MiA0OC4yMTE1QzUwLjUzNjMgNDUuNjI1IDQ0Ljk3NTIgNDUuNzc4MSA0MC44MjM5IDQ4LjU5OTFDMzYuNjgzMiA1MS40MTI4IDM0LjQ5OTYgNTYuNTE0MyAzNS4zNDk5IDYxLjQ1MzlDMjguMzkyNiA2Mi43Njg1IDIzLjM5MzQgNjkuMzM5MyAyNC4wNjE0IDc2LjQwNzZDMjQuNzI5NyA4My40Nzc2IDMwLjg3MTggODkuMDAxOCAzNy45NTM0IDg5QzU1LjYwNjYgODkgNzMuMzA2IDg5IDkwLjk3NjcgODlDOTguMDQ0NiA4OSAxMDQgODMuMTE4OSAxMDQgNzYuMDI4MUMxMDQgNjguNzAxNSA5Ny42Nzc1IDYyLjc2NzQgOTAuMzg4NiA2My4wODU2WiIgZmlsbD0iI0U2RUZGQyIvPjwvZz48L2c+PC9nPjxnIGlkPSJQcmVjaXBpdGF0aW9uIj48ZyBpZD0iU25vd2ZsYWtlcyI+PHBhdGggaWQ9IlNub3dmbGFrZSAxIiBkPSJNNTIuNTc4MSA5MC4zNjZMNTEuMzczNSA4OS42Nzc1QzUxLjQ3OTQgODkuMjMyNiA1MS40Nzg2IDg4Ljc2ODcgNTEuMzcwOCA4OC4zMjQxTDUyLjU3ODEgODcuNjM0NUM1Mi42NzM4IDg3LjU4MDUgNTIuNzU3NyA4Ny41MDc5IDUyLjgyNTIgODcuNDIxQzUyLjg5MjYgODcuMzM0MiA1Mi45NDIzIDg3LjIzNDcgNTIuOTcxMSA4Ny4xMjg0QzUyLjk5OTggODcuMDIyMSA1My4wMDcxIDg2LjkxMTIgNTIuOTkyNiA4Ni44MDJDNTIuOTc4MiA4Ni42OTI4IDUyLjk0MjIgODYuNTg3NiA1Mi44ODY4IDg2LjQ5MjZDNTIuNzczMiA4Ni4yOTk4IDUyLjU4ODYgODYuMTU5NyA1Mi4zNzI4IDg2LjEwMjVDNTIuMTU3IDg2LjA0NTIgNTEuOTI3NiA4Ni4wNzU0IDUxLjczMzkgODYuMTg2Nkw1MC41Mjc4IDg2Ljg3NjNDNTAuMTkzMSA4Ni41NTg2IDQ5Ljc4NjggODYuMzI2NCA0OS4zNDM3IDg2LjE5OTVWODQuODIwMkM0OS4zMzY4IDg0LjYwMDMgNDkuMjQ1IDg0LjM5MTggNDkuMDg3NSA4NC4yMzg3QzQ4LjkzIDg0LjA4NTYgNDguNzE5MiA4NCA0OC40OTk4IDg0QzQ4LjI4MDUgODQgNDguMDY5OSA4NC4wODU2IDQ3LjkxMjQgODQuMjM4N0M0Ny43NTQ4IDg0LjM5MTggNDcuNjYyOCA4NC42MDAzIDQ3LjY1NiA4NC44MjAyVjg2LjE5OTVDNDcuMjE0IDg2LjMyODkgNDYuODA4MSA4Ni41NTk4IDQ2LjQ3MDYgODYuODc0TDQ1LjI2NjIgODYuMTg1M0M0NS4wNzI0IDg2LjA3NDIgNDQuODQyOCA4Ni4wNDQgNDQuNjI3IDg2LjEwMTNDNDQuNDExMyA4Ni4xNTg1IDQ0LjIyNjcgODYuMjk4NiA0NC4xMTMgODYuNDkxM0M0NC4wNTc2IDg2LjU4NjQgNDQuMDIxNyA4Ni42OTE2IDQ0LjAwNzIgODYuODAwN0M0My45OTI4IDg2LjkwOTkgNDQgODcuMDIwOSA0NC4wMjg4IDg3LjEyNzFDNDQuMDU3NSA4Ny4yMzM0IDQ0LjEwNzIgODcuMzMyOSA0NC4xNzQ3IDg3LjQxOThDNDQuMjQyMSA4Ny41MDY3IDQ0LjMyNiA4Ny41NzkyIDQ0LjQyMTcgODcuNjMzMkw0NS42MjY0IDg4LjMyMTZDNDUuNTIwNCA4OC43NjY2IDQ1LjUyMTMgODkuMjMwNSA0NS42MjkgODkuNjc1TDQ0LjQyMTcgOTAuMzY0N0M0NC4zMjYgOTAuNDE4NyA0NC4yNDIxIDkwLjQ5MTIgNDQuMTc0NyA5MC41NzgxQzQ0LjEwNzIgOTAuNjY1IDQ0LjA1NzUgOTAuNzY0NSA0NC4wMjg4IDkwLjg3MDhDNDQgOTAuOTc3MSA0My45OTI4IDkxLjA4OCA0NC4wMDcyIDkxLjE5NzJDNDQuMDIxNyA5MS4zMDYzIDQ0LjA1NzYgOTEuNDExNSA0NC4xMTMgOTEuNTA2NkM0NC4yMjY3IDkxLjY5OTIgNDQuNDExMyA5MS44MzkyIDQ0LjYyNyA5MS44OTY1QzQ0Ljg0MjggOTEuOTUzNyA0NS4wNzI0IDkxLjkyMzYgNDUuMjY2MiA5MS44MTI2TDQ2LjQ3MjEgOTEuMTIyOUM0Ni44MDYzIDkxLjQ0MDkgNDcuMjEyOCA5MS42NzI2IDQ3LjY1NjIgOTEuNzk3OVY5My4xNzk4QzQ3LjY2MzEgOTMuMzk5NyA0Ny43NTUgOTMuNjA4MiA0Ny45MTI2IDkzLjc2MTNDNDguMDcwMSA5My45MTQ0IDQ4LjI4MDcgOTQgNDguNSA5NEM0OC43MTk0IDk0IDQ4LjkzMDIgOTMuOTE0NCA0OS4wODc3IDkzLjc2MTNDNDkuMjQ1MiA5My42MDgyIDQ5LjMzNyA5My4zOTk3IDQ5LjM0MzkgOTMuMTc5OFY5MS43OTc1QzQ5Ljc4NTMgOTEuNjY4MyA1MC4xOTA3IDkxLjQzNzggNTAuNTI3OCA5MS4xMjQyTDUxLjczNDEgOTEuODEzOEM1MS45Mjc4IDkxLjkyNDggNTIuMTU3MyA5MS45NTUgNTIuMzczIDkxLjg5NzdDNTIuNTg4OCA5MS44NDA1IDUyLjc3MzMgOTEuNzAwNSA1Mi44ODcgOTEuNTA3OUM1Mi45NDI0IDkxLjQxMjggNTIuOTc4NCA5MS4zMDc2IDUyLjk5MjggOTEuMTk4NEM1My4wMDczIDkxLjA4OTIgNTIuOTk5OCA5MC45NzgzIDUyLjk3MTEgOTAuODcyQzUyLjk0MjMgOTAuNzY1NyA1Mi44OTI5IDkwLjY2NjIgNTIuODI1NCA5MC41NzkzQzUyLjc1NzkgOTAuNDkyNSA1Mi42NzM4IDkwLjQxOTkgNTIuNTc4MSA5MC4zNjZaTTQ3Ljg2NjQgOTAuMDg2MUM0Ny43MjI5IDkwLjAwNSA0Ny41OTY4IDg5Ljg5NjEgNDcuNDk1NiA4OS43NjU3QzQ3LjM5NDQgODkuNjM1MyA0Ny4zMjAyIDg5LjQ4NiA0Ny4yNzcxIDg5LjMyNjZDNDcuMjMzOSA4OS4xNjcxIDQ3LjIyMjggODkuMDAwNyA0Ny4yNDQzIDg4LjgzNjlDNDcuMjY1OCA4OC42NzMxIDQ3LjMxOTcgODguNTE1MiA0Ny40MDI2IDg4LjM3MjRDNDcuNTczNSA4OC4wODQgNDcuODUwMyA4Ny44NzQzIDQ4LjE3MzYgODcuNzg4M0M0OC40OTcgODcuNzAyMyA0OC44NDExIDg3Ljc0NyA0OS4xMzIxIDg3LjkxMjZDNDkuMjc1NiA4Ny45OTM4IDQ5LjQwMTYgODguMTAyNyA0OS41MDI4IDg4LjIzMzFDNDkuNjA0IDg4LjM2MzUgNDkuNjc4MiA4OC41MTI3IDQ5LjcyMTQgODguNjcyMkM0OS43NjQ1IDg4LjgzMTYgNDkuNzc1NyA4OC45OTgxIDQ5Ljc1NDEgODkuMTYxOUM0OS43MzI2IDg5LjMyNTcgNDkuNjc4NyA4OS40ODM2IDQ5LjU5NTggODkuNjI2M0M0OS40MjUgODkuOTE0OSA0OS4xNDgyIDkwLjEyNDcgNDguODI0OCA5MC4yMTA4QzQ4LjUwMTQgOTAuMjk2OSA0OC4xNTc0IDkwLjI1MjMgNDcuODY2NCA5MC4wODY3VjkwLjA4NjFaIiBmaWxsPSIjODZDM0RCIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLCA4KSIvPjxwYXRoIGlkPSJTbm93Zmxha2UgMiIgZD0iTTY3LjU3ODEgOTAuMzY2TDY2LjM3MzUgODkuNjc3NUM2Ni40Nzk0IDg5LjIzMjYgNjYuNDc4NiA4OC43Njg3IDY2LjM3MDggODguMzI0MUw2Ny41NzgxIDg3LjYzNDVDNjcuNjczOCA4Ny41ODA1IDY3Ljc1NzcgODcuNTA3OSA2Ny44MjUyIDg3LjQyMUM2Ny44OTI2IDg3LjMzNDIgNjcuOTQyMyA4Ny4yMzQ3IDY3Ljk3MTEgODcuMTI4NEM2Ny45OTk4IDg3LjAyMjEgNjguMDA3MSA4Ni45MTEyIDY3Ljk5MjYgODYuODAyQzY3Ljk3ODIgODYuNjkyOCA2Ny45NDIyIDg2LjU4NzYgNjcuODg2OCA4Ni40OTI2QzY3Ljc3MzIgODYuMjk5OCA2Ny41ODg2IDg2LjE1OTcgNjcuMzcyOCA4Ni4xMDI1QzY3LjE1NyA4Ni4wNDUyIDY2LjkyNzYgODYuMDc1NCA2Ni43MzM5IDg2LjE4NjZMNjUuNTI3OCA4Ni44NzYzQzY1LjE5MzEgODYuNTU4NiA2NC43ODY4IDg2LjMyNjQgNjQuMzQzNyA4Ni4xOTk1Vjg0LjgyMDJDNjQuMzM2OCA4NC42MDAzIDY0LjI0NSA4NC4zOTE4IDY0LjA4NzUgODQuMjM4N0M2My45MyA4NC4wODU2IDYzLjcxOTIgODQgNjMuNDk5OCA4NEM2My4yODA1IDg0IDYzLjA2OTkgODQuMDg1NiA2Mi45MTI0IDg0LjIzODdDNjIuNzU0OCA4NC4zOTE4IDYyLjY2MjggODQuNjAwMyA2Mi42NTYgODQuODIwMlY4Ni4xOTk1QzYyLjIxNCA4Ni4zMjg5IDYxLjgwODEgODYuNTU5OCA2MS40NzA2IDg2Ljg3NEw2MC4yNjYyIDg2LjE4NTNDNjAuMDcyNCA4Ni4wNzQyIDU5Ljg0MjggODYuMDQ0IDU5LjYyNyA4Ni4xMDEzQzU5LjQxMTMgODYuMTU4NSA1OS4yMjY3IDg2LjI5ODYgNTkuMTEzIDg2LjQ5MTNDNTkuMDU3NiA4Ni41ODY0IDU5LjAyMTcgODYuNjkxNiA1OS4wMDcyIDg2LjgwMDdDNTguOTkyOCA4Ni45MDk5IDU5IDg3LjAyMDkgNTkuMDI4OCA4Ny4xMjcxQzU5LjA1NzUgODcuMjMzNCA1OS4xMDcyIDg3LjMzMjkgNTkuMTc0NyA4Ny40MTk4QzU5LjI0MjEgODcuNTA2NyA1OS4zMjYgODcuNTc5MiA1OS40MjE3IDg3LjYzMzJMNjAuNjI2NCA4OC4zMjE2QzYwLjUyMDQgODguNzY2NiA2MC41MjEzIDg5LjIzMDUgNjAuNjI5IDg5LjY3NUw1OS40MjE3IDkwLjM2NDdDNTkuMzI2IDkwLjQxODcgNTkuMjQyMSA5MC40OTEyIDU5LjE3NDcgOTAuNTc4MUM1OS4xMDcyIDkwLjY2NSA1OS4wNTc1IDkwLjc2NDUgNTkuMDI4OCA5MC44NzA4QzU5IDkwLjk3NzEgNTguOTkyOCA5MS4wODggNTkuMDA3MiA5MS4xOTcyQzU5LjAyMTcgOTEuMzA2MyA1OS4wNTc2IDkxLjQxMTUgNTkuMTEzIDkxLjUwNjZDNTkuMjI2NyA5MS42OTkyIDU5LjQxMTMgOTEuODM5MiA1OS42MjcgOTEuODk2NUM1OS44NDI4IDkxLjk1MzcgNjAuMDcyNCA5MS45MjM2IDYwLjI2NjIgOTEuODEyNkw2MS40NzIxIDkxLjEyMjlDNjEuODA2MyA5MS40NDA5IDYyLjIxMjggOTEuNjcyNiA2Mi42NTYyIDkxLjc5NzlWOTMuMTc5OEM2Mi42NjMxIDkzLjM5OTcgNjIuNzU1IDkzLjYwODIgNjIuOTEyNiA5My43NjEzQzYzLjA3MDEgOTMuOTE0NCA2My4yODA3IDk0IDYzLjUgOTRDNjMuNzE5NCA5NCA2My45MzAyIDkzLjkxNDQgNjQuMDg3NyA5My43NjEzQzY0LjI0NTIgOTMuNjA4MiA2NC4zMzcgOTMuMzk5NyA2NC4zNDM5IDkzLjE3OThWOTEuNzk3NUM2NC43ODUzIDkxLjY2ODMgNjUuMTkwNyA5MS40Mzc4IDY1LjUyNzggOTEuMTI0Mkw2Ni43MzQxIDkxLjgxMzhDNjYuOTI3OCA5MS45MjQ4IDY3LjE1NzMgOTEuOTU1IDY3LjM3MyA5MS44OTc3QzY3LjU4ODggOTEuODQwNSA2Ny43NzMzIDkxLjcwMDUgNjcuODg3IDkxLjUwNzlDNjcuOTQyNCA5MS40MTI4IDY3Ljk3ODQgOTEuMzA3NiA2Ny45OTI4IDkxLjE5ODRDNjguMDA3MyA5MS4wODkyIDY3Ljk5OTggOTAuOTc4MyA2Ny45NzExIDkwLjg3MkM2Ny45NDIzIDkwLjc2NTcgNjcuODkyOSA5MC42NjYyIDY3LjgyNTQgOTAuNTc5M0M2Ny43NTc5IDkwLjQ5MjUgNjcuNjczOCA5MC40MTk5IDY3LjU3ODEgOTAuMzY2Wk02Mi44NjY0IDkwLjA4NjFDNjIuNzIyOSA5MC4wMDUgNjIuNTk2OCA4OS44OTYxIDYyLjQ5NTYgODkuNzY1N0M2Mi4zOTQ0IDg5LjYzNTMgNjIuMzIwMiA4OS40ODYgNjIuMjc3MSA4OS4zMjY2QzYyLjIzMzkgODkuMTY3MSA2Mi4yMjI4IDg5LjAwMDcgNjIuMjQ0MyA4OC44MzY5QzYyLjI2NTggODguNjczMSA2Mi4zMTk3IDg4LjUxNTIgNjIuNDAyNiA4OC4zNzI0QzYyLjU3MzUgODguMDg0IDYyLjg1MDMgODcuODc0MyA2My4xNzM2IDg3Ljc4ODNDNjMuNDk3IDg3LjcwMjMgNjMuODQxMSA4Ny43NDcgNjQuMTMyMSA4Ny45MTI2QzY0LjI3NTYgODcuOTkzOCA2NC40MDE2IDg4LjEwMjcgNjQuNTAyOCA4OC4yMzMxQzY0LjYwNCA4OC4zNjM1IDY0LjY3ODIgODguNTEyNyA2NC43MjE0IDg4LjY3MjJDNjQuNzY0NSA4OC44MzE2IDY0Ljc3NTcgODguOTk4MSA2NC43NTQxIDg5LjE2MTlDNjQuNzMyNiA4OS4zMjU3IDY0LjY3ODcgODkuNDgzNiA2NC41OTU4IDg5LjYyNjNDNjQuNDI1IDg5LjkxNDkgNjQuMTQ4MiA5MC4xMjQ3IDYzLjgyNDggOTAuMjEwOEM2My41MDE0IDkwLjI5NjkgNjMuMTU3NCA5MC4yNTIzIDYyLjg2NjQgOTAuMDg2N1Y5MC4wODYxWiIgZmlsbD0iIzg2QzNEQiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgMCkiLz48cGF0aCBpZD0iU25vd2ZsYWtlIDMiIGQ9Ik04Mi41NzgxIDkwLjM2Nkw4MS4zNzM1IDg5LjY3NzVDODEuNDc5NCA4OS4yMzI2IDgxLjQ3ODYgODguNzY4NyA4MS4zNzA4IDg4LjMyNDFMODIuNTc4MSA4Ny42MzQ1QzgyLjY3MzggODcuNTgwNSA4Mi43NTc3IDg3LjUwNzkgODIuODI1MiA4Ny40MjFDODIuODkyNiA4Ny4zMzQyIDgyLjk0MjMgODcuMjM0NyA4Mi45NzExIDg3LjEyODRDODIuOTk5OCA4Ny4wMjIxIDgzLjAwNzEgODYuOTExMiA4Mi45OTI2IDg2LjgwMkM4Mi45NzgyIDg2LjY5MjggODIuOTQyMiA4Ni41ODc2IDgyLjg4NjggODYuNDkyNkM4Mi43NzMyIDg2LjI5OTggODIuNTg4NiA4Ni4xNTk3IDgyLjM3MjggODYuMTAyNUM4Mi4xNTcgODYuMDQ1MiA4MS45Mjc2IDg2LjA3NTQgODEuNzMzOSA4Ni4xODY2TDgwLjUyNzggODYuODc2M0M4MC4xOTMxIDg2LjU1ODYgNzkuNzg2OCA4Ni4zMjY0IDc5LjM0MzcgODYuMTk5NVY4NC44MjAyQzc5LjMzNjggODQuNjAwMyA3OS4yNDUgODQuMzkxOCA3OS4wODc1IDg0LjIzODdDNzguOTMgODQuMDg1NiA3OC43MTkyIDg0IDc4LjQ5OTggODRDNzguMjgwNSA4NCA3OC4wNjk5IDg0LjA4NTYgNzcuOTEyNCA4NC4yMzg3Qzc3Ljc1NDggODQuMzkxOCA3Ny42NjI4IDg0LjYwMDMgNzcuNjU2IDg0LjgyMDJWODYuMTk5NUM3Ny4yMTQgODYuMzI4OSA3Ni44MDgxIDg2LjU1OTggNzYuNDcwNiA4Ni44NzRMNzUuMjY2MiA4Ni4xODUzQzc1LjA3MjQgODYuMDc0MiA3NC44NDI4IDg2LjA0NCA3NC42MjcgODYuMTAxM0M3NC40MTEzIDg2LjE1ODUgNzQuMjI2NyA4Ni4yOTg2IDc0LjExMyA4Ni40OTEzQzc0LjA1NzYgODYuNTg2NCA3NC4wMjE3IDg2LjY5MTYgNzQuMDA3MiA4Ni44MDA3QzczLjk5MjggODYuOTA5OSA3NCA4Ny4wMjA5IDc0LjAyODggODcuMTI3MUM3NC4wNTc1IDg3LjIzMzQgNzQuMTA3MiA4Ny4zMzI5IDc0LjE3NDcgODcuNDE5OEM3NC4yNDIxIDg3LjUwNjcgNzQuMzI2IDg3LjU3OTIgNzQuNDIxNyA4Ny42MzMyTDc1LjYyNjQgODguMzIxNkM3NS41MjA0IDg4Ljc2NjYgNzUuNTIxMyA4OS4yMzA1IDc1LjYyOSA4OS42NzVMNzQuNDIxNyA5MC4zNjQ3Qzc0LjMyNiA5MC40MTg3IDc0LjI0MjEgOTAuNDkxMiA3NC4xNzQ3IDkwLjU3ODFDNzQuMTA3MiA5MC42NjUgNzQuMDU3NSA5MC43NjQ1IDc0LjAyODggOTAuODcwOEM3NCA5MC45NzcxIDczLjk5MjggOTEuMDg4IDc0LjAwNzIgOTEuMTk3MkM3NC4wMjE3IDkxLjMwNjMgNzQuMDU3NiA5MS40MTE1IDc0LjExMyA5MS41MDY2Qzc0LjIyNjcgOTEuNjk5MiA3NC40MTEzIDkxLjgzOTIgNzQuNjI3IDkxLjg5NjVDNzQuODQyOCA5MS45NTM3IDc1LjA3MjQgOTEuOTIzNiA3NS4yNjYyIDkxLjgxMjZMNzYuNDcyMSA5MS4xMjI5Qzc2LjgwNjMgOTEuNDQwOSA3Ny4yMTI4IDkxLjY3MjYgNzcuNjU2MiA5MS43OTc5VjkzLjE3OThDNzcuNjYzMSA5My4zOTk3IDc3Ljc1NSA5My42MDgyIDc3LjkxMjYgOTMuNzYxM0M3OC4wNzAxIDkzLjkxNDQgNzguMjgwNyA5NCA3OC41IDk0Qzc4LjcxOTQgOTQgNzguOTMwMiA5My45MTQ0IDc5LjA4NzcgOTMuNzYxM0M3OS4yNDUyIDkzLjYwODIgNzkuMzM3IDkzLjM5OTcgNzkuMzQzOSA5My4xNzk4VjkxLjc5NzVDNzkuNzg1MyA5MS42NjgzIDgwLjE5MDcgOTEuNDM3OCA4MC41Mjc4IDkxLjEyNDJMODEuNzM0MSA5MS44MTM4QzgxLjkyNzggOTEuOTI0OCA4Mi4xNTczIDkxLjk1NSA4Mi4zNzMgOTEuODk3N0M4Mi41ODg4IDkxLjg0MDUgODIuNzczMyA5MS43MDA1IDgyLjg4NyA5MS41MDc5QzgyLjk0MjQgOTEuNDEyOCA4Mi45Nzg0IDkxLjMwNzYgODIuOTkyOCA5MS4xOTg0QzgzLjAwNzMgOTEuMDg5MiA4Mi45OTk4IDkwLjk3ODMgODIuOTcxMSA5MC44NzJDODIuOTQyMyA5MC43NjU3IDgyLjg5MjkgOTAuNjY2MiA4Mi44MjU0IDkwLjU3OTNDODIuNzU3OSA5MC40OTI1IDgyLjY3MzggOTAuNDE5OSA4Mi41NzgxIDkwLjM2NlpNNzcuODY2NCA5MC4wODYxQzc3LjcyMjkgOTAuMDA1IDc3LjU5NjggODkuODk2MSA3Ny40OTU2IDg5Ljc2NTdDNzcuMzk0NCA4OS42MzUzIDc3LjMyMDIgODkuNDg2IDc3LjI3NzEgODkuMzI2NkM3Ny4yMzM5IDg5LjE2NzEgNzcuMjIyOCA4OS4wMDA3IDc3LjI0NDMgODguODM2OUM3Ny4yNjU4IDg4LjY3MzEgNzcuMzE5NyA4OC41MTUyIDc3LjQwMjYgODguMzcyNEM3Ny41NzM1IDg4LjA4NCA3Ny44NTAzIDg3Ljg3NDMgNzguMTczNiA4Ny43ODgzQzc4LjQ5NyA4Ny43MDIzIDc4Ljg0MTEgODcuNzQ3IDc5LjEzMjEgODcuOTEyNkM3OS4yNzU2IDg3Ljk5MzggNzkuNDAxNiA4OC4xMDI3IDc5LjUwMjggODguMjMzMUM3OS42MDQgODguMzYzNSA3OS42NzgyIDg4LjUxMjcgNzkuNzIxNCA4OC42NzIyQzc5Ljc2NDUgODguODMxNiA3OS43NzU3IDg4Ljk5ODEgNzkuNzU0MSA4OS4xNjE5Qzc5LjczMjYgODkuMzI1NyA3OS42Nzg3IDg5LjQ4MzYgNzkuNTk1OCA4OS42MjYzQzc5LjQyNSA4OS45MTQ5IDc5LjE0ODIgOTAuMTI0NyA3OC44MjQ4IDkwLjIxMDhDNzguNTAxNCA5MC4yOTY5IDc4LjE1NzQgOTAuMjUyMyA3Ny44NjY0IDkwLjA4NjdWOTAuMDg2MVoiIGZpbGw9IiM4NkMzREIiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAsIDgpIi8+PC9nPjwvZz48L2c+PGRlZnM+PGNsaXBQYXRoIGlkPSJjbGlwMF8yMDQ1XzM5Njk1Ij48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjxjbGlwUGF0aCBpZD0iY2xpcDFfMjA0NV8zOTY5NSI+PHJlY3Qgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiIGZpbGw9IndoaXRlIi8+PC9jbGlwUGF0aD48L2RlZnM+PC9zdmc+'], // overcast-snow.svg
  ['snowy-rainy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0ib3ZlcmNhc3Qtc2xlZXQiIGNsaXAtcGF0aD0idXJsKCNjbGlwMF8yMDQ1XzM5NzI4KSI+PGcgaWQ9IlNreSI+PGcgaWQ9IkNsb3VkcyIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAxXzIwNDVfMzk3MjgpIj48ZyBpZD0iTWFzayBncm91cCI+PG1hc2sgaWQ9Im1hc2swXzIwNDVfMzk3MjgiIHN0eWxlPSJtYXNrLXR5cGU6YWxwaGEiIG1hc2tVbml0cz0idXNlclNwYWNlT25Vc2UiIHg9IjAiIHk9IjAiIHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4Ij48ZyBpZD0iQ2xvdWQgTWFzayI+PHBhdGggaWQ9IlN1YnRyYWN0IiBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGNsaXAtcnVsZT0iZXZlbm9kZCIgZD0iTTEyOCAwSDBWMTI4SDEyOFYwWk0zNy45NTE5IDkzSDkwLjk3NTJDMTAwLjIyNyA5MyAxMDcuOTk4IDg1LjM1MyAxMDcuOTk4IDc2LjAyODFDMTA3Ljk5OCA2OC4wMjE3IDEwMi4zMDUgNjEuMzUwMSA5NC45MjQ4IDU5LjU1MTJDOTUuMzYxOSA0OS45MDA1IDg5LjY3NDQgNDAuNjA5MyA4MC41NTA5IDM2Ljc5MjJDNzEuMTA3MSAzMi44NDExIDYwLjA2NjQgMzUuNjExOSA1My41MzA1IDQzLjIzODRDNDguNTcwMiA0MS41OTU2IDQyLjk4MTUgNDIuMjk1NyAzOC41NzQxIDQ1LjI5MDdDMzQuMTQ1OSA0OC4yOTk4IDMxLjQzMDUgNTMuMjgwOSAzMS4xODQ2IDU4LjUzNzlDMjQuMDYzMyA2MS40NjMgMTkuMzI3OCA2OC44NTA2IDIwLjA3NzYgNzYuNzgzOUMyMC45NDIgODUuOTI5NSAyOC44Mjg1IDkzLjAwMTggMzcuOTUxOSA5M1oiIGZpbGw9ImJsYWNrIi8+PC9nPjwvbWFzaz48ZyBtYXNrPSJ1cmwoI21hc2swXzIwNDVfMzk3MjgpIj48ZyBpZD0iU2Vjb25kYXJ5IENsb3VkIj48cGF0aCBpZD0iQ2xvdWQiIGQ9Ik0xMDEuMTk0IDU1LjU2MjFDMTAyLjM2NyA1MS4wNSA5OS43NjAyIDQ2LjQyMjUgOTUuNTA0MyA0NC43MTMzQzkxLjE5MTkgNDIuOTgxMyA4NS45NjEyIDQ0LjQ3NDMgODMuNDE4NiA0OC40MjNDODEuMjY0OCA0Ny4xNzk3IDc4LjQ5NiA0Ny4yNDk2IDc2LjQxMTkgNDguNjA5Qzc0LjM4MDggNDkuOTM0IDczLjI0MzQgNTIuMzcyIDczLjY3NSA1NC43Nzg5QzcwLjI5OTggNTUuMzkxMSA2Ny42ODc0IDU4LjQ2ODggNjguMDMwNyA2MS45NTYxQzY4LjM3NDggNjUuNDUxMSA3MS41Mzk0IDY4LjAwMDggNzQuOTc2NyA2OEM4My44MTI2IDY4IDkyLjY1MTQgNjcuOTkyNSAxMDEuNDg4IDY4QzEwNC45MTEgNjggMTA4IDY1LjI4NDkgMTA4IDYxLjc3NEMxMDggNTguMTQyOCAxMDQuNzIxIDU1LjQxNDIgMTAxLjE5NCA1NS41NjIxWiIgZmlsbD0iI0IwQkNDRCIvPjwvZz48L2c+PC9nPjxnIGlkPSJDbG91ZF8yIj48cGF0aCBpZD0iQ2xvdWRfMyIgZD0iTTkwLjM4ODYgNjMuMDg1NkM5Mi42ODM4IDUzLjg4MTkgODcuNzQwOCA0NC4xMzU3IDc5LjAwODUgNDAuNDgyMkM3MC4yNjUzIDM2LjgyNDIgNTkuODI3NyA0MC4xMzc1IDU0LjgzNzIgNDguMjExNUM1MC41MzYzIDQ1LjYyNSA0NC45NzUyIDQ1Ljc3ODEgNDAuODIzOSA0OC41OTkxQzM2LjY4MzIgNTEuNDEyOCAzNC40OTk2IDU2LjUxNDMgMzUuMzQ5OSA2MS40NTM5QzI4LjM5MjYgNjIuNzY4NSAyMy4zOTM0IDY5LjMzOTMgMjQuMDYxNCA3Ni40MDc2QzI0LjcyOTcgODMuNDc3NiAzMC44NzE4IDg5LjAwMTggMzcuOTUzNCA4OUM1NS42MDY2IDg5IDczLjMwNiA4OSA5MC45NzY3IDg5Qzk4LjA0NDYgODkgMTA0IDgzLjExODkgMTA0IDc2LjAyODFDMTA0IDY4LjcwMTUgOTcuNjc3NSA2Mi43Njc0IDkwLjM4ODYgNjMuMDg1NloiIGZpbGw9IiNFNkVGRkMiLz48L2c+PC9nPjwvZz48ZyBpZD0iUHJlY2lwaXRhdGlvbiI+PGcgaWQ9IlNub3dmbGFrZXMiPjxwYXRoIGlkPSJTbm93Zmxha2UgMSIgZD0iTTUyLjU3ODEgOTAuMzY2TDUxLjM3MzUgODkuNjc3NUM1MS40Nzk0IDg5LjIzMjYgNTEuNDc4NiA4OC43Njg3IDUxLjM3MDggODguMzI0MUw1Mi41NzgxIDg3LjYzNDVDNTIuNjczOCA4Ny41ODA1IDUyLjc1NzcgODcuNTA3OSA1Mi44MjUyIDg3LjQyMUM1Mi44OTI2IDg3LjMzNDIgNTIuOTQyMyA4Ny4yMzQ3IDUyLjk3MTEgODcuMTI4NEM1Mi45OTk4IDg3LjAyMjEgNTMuMDA3MSA4Ni45MTEyIDUyLjk5MjYgODYuODAyQzUyLjk3ODIgODYuNjkyOCA1Mi45NDIyIDg2LjU4NzYgNTIuODg2OCA4Ni40OTI2QzUyLjc3MzIgODYuMjk5OCA1Mi41ODg2IDg2LjE1OTcgNTIuMzcyOCA4Ni4xMDI1QzUyLjE1NyA4Ni4wNDUyIDUxLjkyNzYgODYuMDc1NCA1MS43MzM5IDg2LjE4NjZMNTAuNTI3OCA4Ni44NzYzQzUwLjE5MzEgODYuNTU4NiA0OS43ODY4IDg2LjMyNjQgNDkuMzQzNyA4Ni4xOTk1Vjg0LjgyMDJDNDkuMzM2OCA4NC42MDAzIDQ5LjI0NSA4NC4zOTE4IDQ5LjA4NzUgODQuMjM4N0M0OC45MyA4NC4wODU2IDQ4LjcxOTIgODQgNDguNDk5OCA4NEM0OC4yODA1IDg0IDQ4LjA2OTkgODQuMDg1NiA0Ny45MTI0IDg0LjIzODdDNDcuNzU0OCA4NC4zOTE4IDQ3LjY2MjggODQuNjAwMyA0Ny42NTYgODQuODIwMlY4Ni4xOTk1QzQ3LjIxNCA4Ni4zMjg5IDQ2LjgwODEgODYuNTU5OCA0Ni40NzA2IDg2Ljg3NEw0NS4yNjYyIDg2LjE4NTNDNDUuMDcyNCA4Ni4wNzQyIDQ0Ljg0MjggODYuMDQ0IDQ0LjYyNyA4Ni4xMDEzQzQ0LjQxMTMgODYuMTU4NSA0NC4yMjY3IDg2LjI5ODYgNDQuMTEzIDg2LjQ5MTNDNDQuMDU3NiA4Ni41ODY0IDQ0LjAyMTcgODYuNjkxNiA0NC4wMDcyIDg2LjgwMDdDNDMuOTkyOCA4Ni45MDk5IDQ0IDg3LjAyMDkgNDQuMDI4OCA4Ny4xMjcxQzQ0LjA1NzUgODcuMjMzNCA0NC4xMDcyIDg3LjMzMjkgNDQuMTc0NyA4Ny40MTk4QzQ0LjI0MjEgODcuNTA2NyA0NC4zMjYgODcuNTc5MiA0NC40MjE3IDg3LjYzMzJMNDUuNjI2NCA4OC4zMjE2QzQ1LjUyMDQgODguNzY2NiA0NS41MjEzIDg5LjIzMDUgNDUuNjI5IDg5LjY3NUw0NC40MjE3IDkwLjM2NDdDNDQuMzI2IDkwLjQxODcgNDQuMjQyMSA5MC40OTEyIDQ0LjE3NDcgOTAuNTc4MUM0NC4xMDcyIDkwLjY2NSA0NC4wNTc1IDkwLjc2NDUgNDQuMDI4OCA5MC44NzA4QzQ0IDkwLjk3NzEgNDMuOTkyOCA5MS4wODggNDQuMDA3MiA5MS4xOTcyQzQ0LjAyMTcgOTEuMzA2MyA0NC4wNTc2IDkxLjQxMTUgNDQuMTEzIDkxLjUwNjZDNDQuMjI2NyA5MS42OTkyIDQ0LjQxMTMgOTEuODM5MiA0NC42MjcgOTEuODk2NUM0NC44NDI4IDkxLjk1MzcgNDUuMDcyNCA5MS45MjM2IDQ1LjI2NjIgOTEuODEyNkw0Ni40NzIxIDkxLjEyMjlDNDYuODA2MyA5MS40NDA5IDQ3LjIxMjggOTEuNjcyNiA0Ny42NTYyIDkxLjc5NzlWOTMuMTc5OEM0Ny42NjMxIDkzLjM5OTcgNDcuNzU1IDkzLjYwODIgNDcuOTEyNiA5My43NjEzQzQ4LjA3MDEgOTMuOTE0NCA0OC4yODA3IDk0IDQ4LjUgOTRDNDguNzE5NCA5NCA0OC45MzAyIDkzLjkxNDQgNDkuMDg3NyA5My43NjEzQzQ5LjI0NTIgOTMuNjA4MiA0OS4zMzcgOTMuMzk5NyA0OS4zNDM5IDkzLjE3OThWOTEuNzk3NUM0OS43ODUzIDkxLjY2ODMgNTAuMTkwNyA5MS40Mzc4IDUwLjUyNzggOTEuMTI0Mkw1MS43MzQxIDkxLjgxMzhDNTEuOTI3OCA5MS45MjQ4IDUyLjE1NzMgOTEuOTU1IDUyLjM3MyA5MS44OTc3QzUyLjU4ODggOTEuODQwNSA1Mi43NzMzIDkxLjcwMDUgNTIuODg3IDkxLjUwNzlDNTIuOTQyNCA5MS40MTI4IDUyLjk3ODQgOTEuMzA3NiA1Mi45OTI4IDkxLjE5ODRDNTMuMDA3MyA5MS4wODkyIDUyLjk5OTggOTAuOTc4MyA1Mi45NzExIDkwLjg3MkM1Mi45NDIzIDkwLjc2NTcgNTIuODkyOSA5MC42NjYyIDUyLjgyNTQgOTAuNTc5M0M1Mi43NTc5IDkwLjQ5MjUgNTIuNjczOCA5MC40MTk5IDUyLjU3ODEgOTAuMzY2Wk00Ny44NjY0IDkwLjA4NjFDNDcuNzIyOSA5MC4wMDUgNDcuNTk2OCA4OS44OTYxIDQ3LjQ5NTYgODkuNzY1N0M0Ny4zOTQ0IDg5LjYzNTMgNDcuMzIwMiA4OS40ODYgNDcuMjc3MSA4OS4zMjY2QzQ3LjIzMzkgODkuMTY3MSA0Ny4yMjI4IDg5LjAwMDcgNDcuMjQ0MyA4OC44MzY5QzQ3LjI2NTggODguNjczMSA0Ny4zMTk3IDg4LjUxNTIgNDcuNDAyNiA4OC4zNzI0QzQ3LjU3MzUgODguMDg0IDQ3Ljg1MDMgODcuODc0MyA0OC4xNzM2IDg3Ljc4ODNDNDguNDk3IDg3LjcwMjMgNDguODQxMSA4Ny43NDcgNDkuMTMyMSA4Ny45MTI2QzQ5LjI3NTYgODcuOTkzOCA0OS40MDE2IDg4LjEwMjcgNDkuNTAyOCA4OC4yMzMxQzQ5LjYwNCA4OC4zNjM1IDQ5LjY3ODIgODguNTEyNyA0OS43MjE0IDg4LjY3MjJDNDkuNzY0NSA4OC44MzE2IDQ5Ljc3NTcgODguOTk4MSA0OS43NTQxIDg5LjE2MTlDNDkuNzMyNiA4OS4zMjU3IDQ5LjY3ODcgODkuNDgzNiA0OS41OTU4IDg5LjYyNjNDNDkuNDI1IDg5LjkxNDkgNDkuMTQ4MiA5MC4xMjQ3IDQ4LjgyNDggOTAuMjEwOEM0OC41MDE0IDkwLjI5NjkgNDguMTU3NCA5MC4yNTIzIDQ3Ljg2NjQgOTAuMDg2N1Y5MC4wODYxWiIgZmlsbD0iIzg2QzNEQiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgMCkiLz48cGF0aCBpZD0iU25vd2ZsYWtlIDIiIGQ9Ik02Ny41NzgxIDkwLjM2Nkw2Ni4zNzM1IDg5LjY3NzVDNjYuNDc5NCA4OS4yMzI2IDY2LjQ3ODYgODguNzY4NyA2Ni4zNzA4IDg4LjMyNDFMNjcuNTc4MSA4Ny42MzQ1QzY3LjY3MzggODcuNTgwNSA2Ny43NTc3IDg3LjUwNzkgNjcuODI1MiA4Ny40MjFDNjcuODkyNiA4Ny4zMzQyIDY3Ljk0MjMgODcuMjM0NyA2Ny45NzExIDg3LjEyODRDNjcuOTk5OCA4Ny4wMjIxIDY4LjAwNzEgODYuOTExMiA2Ny45OTI2IDg2LjgwMkM2Ny45NzgyIDg2LjY5MjggNjcuOTQyMiA4Ni41ODc2IDY3Ljg4NjggODYuNDkyNkM2Ny43NzMyIDg2LjI5OTggNjcuNTg4NiA4Ni4xNTk3IDY3LjM3MjggODYuMTAyNUM2Ny4xNTcgODYuMDQ1MiA2Ni45Mjc2IDg2LjA3NTQgNjYuNzMzOSA4Ni4xODY2TDY1LjUyNzggODYuODc2M0M2NS4xOTMxIDg2LjU1ODYgNjQuNzg2OCA4Ni4zMjY0IDY0LjM0MzcgODYuMTk5NVY4NC44MjAyQzY0LjMzNjggODQuNjAwMyA2NC4yNDUgODQuMzkxOCA2NC4wODc1IDg0LjIzODdDNjMuOTMgODQuMDg1NiA2My43MTkyIDg0IDYzLjQ5OTggODRDNjMuMjgwNSA4NCA2My4wNjk5IDg0LjA4NTYgNjIuOTEyNCA4NC4yMzg3QzYyLjc1NDggODQuMzkxOCA2Mi42NjI4IDg0LjYwMDMgNjIuNjU2IDg0LjgyMDJWODYuMTk5NUM2Mi4yMTQgODYuMzI4OSA2MS44MDgxIDg2LjU1OTggNjEuNDcwNiA4Ni44NzRMNjAuMjY2MiA4Ni4xODUzQzYwLjA3MjQgODYuMDc0MiA1OS44NDI4IDg2LjA0NCA1OS42MjcgODYuMTAxM0M1OS40MTEzIDg2LjE1ODUgNTkuMjI2NyA4Ni4yOTg2IDU5LjExMyA4Ni40OTEzQzU5LjA1NzYgODYuNTg2NCA1OS4wMjE3IDg2LjY5MTYgNTkuMDA3MiA4Ni44MDA3QzU4Ljk5MjggODYuOTA5OSA1OSA4Ny4wMjA5IDU5LjAyODggODcuMTI3MUM1OS4wNTc1IDg3LjIzMzQgNTkuMTA3MiA4Ny4zMzI5IDU5LjE3NDcgODcuNDE5OEM1OS4yNDIxIDg3LjUwNjcgNTkuMzI2IDg3LjU3OTIgNTkuNDIxNyA4Ny42MzMyTDYwLjYyNjQgODguMzIxNkM2MC41MjA0IDg4Ljc2NjYgNjAuNTIxMyA4OS4yMzA1IDYwLjYyOSA4OS42NzVMNTkuNDIxNyA5MC4zNjQ3QzU5LjMyNiA5MC40MTg3IDU5LjI0MjEgOTAuNDkxMiA1OS4xNzQ3IDkwLjU3ODFDNTkuMTA3MiA5MC42NjUgNTkuMDU3NSA5MC43NjQ1IDU5LjAyODggOTAuODcwOEM1OSA5MC45NzcxIDU4Ljk5MjggOTEuMDg4IDU5LjAwNzIgOTEuMTk3MkM1OS4wMjE3IDkxLjMwNjMgNTkuMDU3NiA5MS40MTE1IDU5LjExMyA5MS41MDY2QzU5LjIyNjcgOTEuNjk5MiA1OS40MTEzIDkxLjgzOTIgNTkuNjI3IDkxLjg5NjVDNTkuODQyOCA5MS45NTM3IDYwLjA3MjQgOTEuOTIzNiA2MC4yNjYyIDkxLjgxMjZMNjEuNDcyMSA5MS4xMjI5QzYxLjgwNjMgOTEuNDQwOSA2Mi4yMTI4IDkxLjY3MjYgNjIuNjU2MiA5MS43OTc5VjkzLjE3OThDNjIuNjYzMSA5My4zOTk3IDYyLjc1NSA5My42MDgyIDYyLjkxMjYgOTMuNzYxM0M2My4wNzAxIDkzLjkxNDQgNjMuMjgwNyA5NCA2My41IDk0QzYzLjcxOTQgOTQgNjMuOTMwMiA5My45MTQ0IDY0LjA4NzcgOTMuNzYxM0M2NC4yNDUyIDkzLjYwODIgNjQuMzM3IDkzLjM5OTcgNjQuMzQzOSA5My4xNzk4VjkxLjc5NzVDNjQuNzg1MyA5MS42NjgzIDY1LjE5MDcgOTEuNDM3OCA2NS41Mjc4IDkxLjEyNDJMNjYuNzM0MSA5MS44MTM4QzY2LjkyNzggOTEuOTI0OCA2Ny4xNTczIDkxLjk1NSA2Ny4zNzMgOTEuODk3N0M2Ny41ODg4IDkxLjg0MDUgNjcuNzczMyA5MS43MDA1IDY3Ljg4NyA5MS41MDc5QzY3Ljk0MjQgOTEuNDEyOCA2Ny45Nzg0IDkxLjMwNzYgNjcuOTkyOCA5MS4xOTg0QzY4LjAwNzMgOTEuMDg5MiA2Ny45OTk4IDkwLjk3ODMgNjcuOTcxMSA5MC44NzJDNjcuOTQyMyA5MC43NjU3IDY3Ljg5MjkgOTAuNjY2MiA2Ny44MjU0IDkwLjU3OTNDNjcuNzU3OSA5MC40OTI1IDY3LjY3MzggOTAuNDE5OSA2Ny41NzgxIDkwLjM2NlpNNjIuODY2NCA5MC4wODYxQzYyLjcyMjkgOTAuMDA1IDYyLjU5NjggODkuODk2MSA2Mi40OTU2IDg5Ljc2NTdDNjIuMzk0NCA4OS42MzUzIDYyLjMyMDIgODkuNDg2IDYyLjI3NzEgODkuMzI2NkM2Mi4yMzM5IDg5LjE2NzEgNjIuMjIyOCA4OS4wMDA3IDYyLjI0NDMgODguODM2OUM2Mi4yNjU4IDg4LjY3MzEgNjIuMzE5NyA4OC41MTUyIDYyLjQwMjYgODguMzcyNEM2Mi41NzM1IDg4LjA4NCA2Mi44NTAzIDg3Ljg3NDMgNjMuMTczNiA4Ny43ODgzQzYzLjQ5NyA4Ny43MDIzIDYzLjg0MTEgODcuNzQ3IDY0LjEzMjEgODcuOTEyNkM2NC4yNzU2IDg3Ljk5MzggNjQuNDAxNiA4OC4xMDI3IDY0LjUwMjggODguMjMzMUM2NC42MDQgODguMzYzNSA2NC42NzgyIDg4LjUxMjcgNjQuNzIxNCA4OC42NzIyQzY0Ljc2NDUgODguODMxNiA2NC43NzU3IDg4Ljk5ODEgNjQuNzU0MSA4OS4xNjE5QzY0LjczMjYgODkuMzI1NyA2NC42Nzg3IDg5LjQ4MzYgNjQuNTk1OCA4OS42MjYzQzY0LjQyNSA4OS45MTQ5IDY0LjE0ODIgOTAuMTI0NyA2My44MjQ4IDkwLjIxMDhDNjMuNTAxNCA5MC4yOTY5IDYzLjE1NzQgOTAuMjUyMyA2Mi44NjY0IDkwLjA4NjdWOTAuMDg2MVoiIGZpbGw9IiM4NkMzREIiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAsIDE2KSIvPjxwYXRoIGlkPSJTbm93Zmxha2UgMyIgZD0iTTgyLjU3ODEgOTAuMzY2TDgxLjM3MzUgODkuNjc3NUM4MS40Nzk0IDg5LjIzMjYgODEuNDc4NiA4OC43Njg3IDgxLjM3MDggODguMzI0MUw4Mi41NzgxIDg3LjYzNDVDODIuNjczOCA4Ny41ODA1IDgyLjc1NzcgODcuNTA3OSA4Mi44MjUyIDg3LjQyMUM4Mi44OTI2IDg3LjMzNDIgODIuOTQyMyA4Ny4yMzQ3IDgyLjk3MTEgODcuMTI4NEM4Mi45OTk4IDg3LjAyMjEgODMuMDA3MSA4Ni45MTEyIDgyLjk5MjYgODYuODAyQzgyLjk3ODIgODYuNjkyOCA4Mi45NDIyIDg2LjU4NzYgODIuODg2OCA4Ni40OTI2QzgyLjc3MzIgODYuMjk5OCA4Mi41ODg2IDg2LjE1OTcgODIuMzcyOCA4Ni4xMDI1QzgyLjE1NyA4Ni4wNDUyIDgxLjkyNzYgODYuMDc1NCA4MS43MzM5IDg2LjE4NjZMODAuNTI3OCA4Ni44NzYzQzgwLjE5MzEgODYuNTU4NiA3OS43ODY4IDg2LjMyNjQgNzkuMzQzNyA4Ni4xOTk1Vjg0LjgyMDJDNzkuMzM2OCA4NC42MDAzIDc5LjI0NSA4NC4zOTE4IDc5LjA4NzUgODQuMjM4N0M3OC45MyA4NC4wODU2IDc4LjcxOTIgODQgNzguNDk5OCA4NEM3OC4yODA1IDg0IDc4LjA2OTkgODQuMDg1NiA3Ny45MTI0IDg0LjIzODdDNzcuNzU0OCA4NC4zOTE4IDc3LjY2MjggODQuNjAwMyA3Ny42NTYgODQuODIwMlY4Ni4xOTk1Qzc3LjIxNCA4Ni4zMjg5IDc2LjgwODEgODYuNTU5OCA3Ni40NzA2IDg2Ljg3NEw3NS4yNjYyIDg2LjE4NTNDNzUuMDcyNCA4Ni4wNzQyIDc0Ljg0MjggODYuMDQ0IDc0LjYyNyA4Ni4xMDEzQzc0LjQxMTMgODYuMTU4NSA3NC4yMjY3IDg2LjI5ODYgNzQuMTEzIDg2LjQ5MTNDNzQuMDU3NiA4Ni41ODY0IDc0LjAyMTcgODYuNjkxNiA3NC4wMDcyIDg2LjgwMDdDNzMuOTkyOCA4Ni45MDk5IDc0IDg3LjAyMDkgNzQuMDI4OCA4Ny4xMjcxQzc0LjA1NzUgODcuMjMzNCA3NC4xMDcyIDg3LjMzMjkgNzQuMTc0NyA4Ny40MTk4Qzc0LjI0MjEgODcuNTA2NyA3NC4zMjYgODcuNTc5MiA3NC40MjE3IDg3LjYzMzJMNzUuNjI2NCA4OC4zMjE2Qzc1LjUyMDQgODguNzY2NiA3NS41MjEzIDg5LjIzMDUgNzUuNjI5IDg5LjY3NUw3NC40MjE3IDkwLjM2NDdDNzQuMzI2IDkwLjQxODcgNzQuMjQyMSA5MC40OTEyIDc0LjE3NDcgOTAuNTc4MUM3NC4xMDcyIDkwLjY2NSA3NC4wNTc1IDkwLjc2NDUgNzQuMDI4OCA5MC44NzA4Qzc0IDkwLjk3NzEgNzMuOTkyOCA5MS4wODggNzQuMDA3MiA5MS4xOTcyQzc0LjAyMTcgOTEuMzA2MyA3NC4wNTc2IDkxLjQxMTUgNzQuMTEzIDkxLjUwNjZDNzQuMjI2NyA5MS42OTkyIDc0LjQxMTMgOTEuODM5MiA3NC42MjcgOTEuODk2NUM3NC44NDI4IDkxLjk1MzcgNzUuMDcyNCA5MS45MjM2IDc1LjI2NjIgOTEuODEyNkw3Ni40NzIxIDkxLjEyMjlDNzYuODA2MyA5MS40NDA5IDc3LjIxMjggOTEuNjcyNiA3Ny42NTYyIDkxLjc5NzlWOTMuMTc5OEM3Ny42NjMxIDkzLjM5OTcgNzcuNzU1IDkzLjYwODIgNzcuOTEyNiA5My43NjEzQzc4LjA3MDEgOTMuOTE0NCA3OC4yODA3IDk0IDc4LjUgOTRDNzguNzE5NCA5NCA3OC45MzAyIDkzLjkxNDQgNzkuMDg3NyA5My43NjEzQzc5LjI0NTIgOTMuNjA4MiA3OS4zMzcgOTMuMzk5NyA3OS4zNDM5IDkzLjE3OThWOTEuNzk3NUM3OS43ODUzIDkxLjY2ODMgODAuMTkwNyA5MS40Mzc4IDgwLjUyNzggOTEuMTI0Mkw4MS43MzQxIDkxLjgxMzhDODEuOTI3OCA5MS45MjQ4IDgyLjE1NzMgOTEuOTU1IDgyLjM3MyA5MS44OTc3QzgyLjU4ODggOTEuODQwNSA4Mi43NzMzIDkxLjcwMDUgODIuODg3IDkxLjUwNzlDODIuOTQyNCA5MS40MTI4IDgyLjk3ODQgOTEuMzA3NiA4Mi45OTI4IDkxLjE5ODRDODMuMDA3MyA5MS4wODkyIDgyLjk5OTggOTAuOTc4MyA4Mi45NzExIDkwLjg3MkM4Mi45NDIzIDkwLjc2NTcgODIuODkyOSA5MC42NjYyIDgyLjgyNTQgOTAuNTc5M0M4Mi43NTc5IDkwLjQ5MjUgODIuNjczOCA5MC40MTk5IDgyLjU3ODEgOTAuMzY2Wk03Ny44NjY0IDkwLjA4NjFDNzcuNzIyOSA5MC4wMDUgNzcuNTk2OCA4OS44OTYxIDc3LjQ5NTYgODkuNzY1N0M3Ny4zOTQ0IDg5LjYzNTMgNzcuMzIwMiA4OS40ODYgNzcuMjc3MSA4OS4zMjY2Qzc3LjIzMzkgODkuMTY3MSA3Ny4yMjI4IDg5LjAwMDcgNzcuMjQ0MyA4OC44MzY5Qzc3LjI2NTggODguNjczMSA3Ny4zMTk3IDg4LjUxNTIgNzcuNDAyNiA4OC4zNzI0Qzc3LjU3MzUgODguMDg0IDc3Ljg1MDMgODcuODc0MyA3OC4xNzM2IDg3Ljc4ODNDNzguNDk3IDg3LjcwMjMgNzguODQxMSA4Ny43NDcgNzkuMTMyMSA4Ny45MTI2Qzc5LjI3NTYgODcuOTkzOCA3OS40MDE2IDg4LjEwMjcgNzkuNTAyOCA4OC4yMzMxQzc5LjYwNCA4OC4zNjM1IDc5LjY3ODIgODguNTEyNyA3OS43MjE0IDg4LjY3MjJDNzkuNzY0NSA4OC44MzE2IDc5Ljc3NTcgODguOTk4MSA3OS43NTQxIDg5LjE2MTlDNzkuNzMyNiA4OS4zMjU3IDc5LjY3ODcgODkuNDgzNiA3OS41OTU4IDg5LjYyNjNDNzkuNDI1IDg5LjkxNDkgNzkuMTQ4MiA5MC4xMjQ3IDc4LjgyNDggOTAuMjEwOEM3OC41MDE0IDkwLjI5NjkgNzguMTU3NCA5MC4yNTIzIDc3Ljg2NjQgOTAuMDg2N1Y5MC4wODYxWiIgZmlsbD0iIzg2QzNEQiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgMCkiLz48L2c+PGcgaWQ9IlJhaW5kcm9wcyI+PHBhdGggaWQ9IlJhaW5kcm9wIDEiIGQ9Ik01MiA4OFY5MSIgc3Ryb2tlPSIjMEE1QUQ0IiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgMTYpIi8+PHBhdGggaWQ9IlJhaW5kcm9wIDIiIGQ9Ik02NCA4OFY5MSIgc3Ryb2tlPSIjMEE1QUQ0IiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgMCkiLz48cGF0aCBpZD0iUmFpbmRyb3AgMyIgZD0iTTc2IDg4VjkxIiBzdHJva2U9IiMwQTVBRDQiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLCAxNikiLz48L2c+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfMzk3MjgiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PGNsaXBQYXRoIGlkPSJjbGlwMV8yMDQ1XzM5NzI4Ij48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjwvZGVmcz48L3N2Zz4='], // overcast-sleet.svg
  ['hail', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0ib3ZlcmNhc3QtaGFpbCIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAwXzIwNDVfMzk2NjIpIj48ZyBpZD0iU2t5Ij48ZyBpZD0iQ2xvdWRzIiBjbGlwLXBhdGg9InVybCgjY2xpcDFfMjA0NV8zOTY2MikiPjxnIGlkPSJNYXNrIGdyb3VwIj48bWFzayBpZD0ibWFzazBfMjA0NV8zOTY2MiIgc3R5bGU9Im1hc2stdHlwZTphbHBoYSIgbWFza1VuaXRzPSJ1c2VyU3BhY2VPblVzZSIgeD0iMCIgeT0iMCIgd2lkdGg9IjEyOCIgaGVpZ2h0PSIxMjgiPjxnIGlkPSJDbG91ZCBNYXNrIj48cGF0aCBpZD0iU3VidHJhY3QiIGZpbGwtcnVsZT0iZXZlbm9kZCIgY2xpcC1ydWxlPSJldmVub2RkIiBkPSJNMTI4IDBIMFYxMjhIMTI4VjBaTTM3Ljk1MTkgOTNIOTAuOTc1MkMxMDAuMjI3IDkzIDEwNy45OTggODUuMzUzIDEwNy45OTggNzYuMDI4MUMxMDcuOTk4IDY4LjAyMTcgMTAyLjMwNSA2MS4zNTAxIDk0LjkyNDggNTkuNTUxMkM5NS4zNjE5IDQ5LjkwMDUgODkuNjc0NCA0MC42MDkzIDgwLjU1MDkgMzYuNzkyMkM3MS4xMDcxIDMyLjg0MTEgNjAuMDY2NCAzNS42MTE5IDUzLjUzMDUgNDMuMjM4NEM0OC41NzAyIDQxLjU5NTYgNDIuOTgxNSA0Mi4yOTU3IDM4LjU3NDEgNDUuMjkwN0MzNC4xNDU5IDQ4LjI5OTggMzEuNDMwNSA1My4yODA5IDMxLjE4NDYgNTguNTM3OUMyNC4wNjMzIDYxLjQ2MyAxOS4zMjc4IDY4Ljg1MDYgMjAuMDc3NiA3Ni43ODM5QzIwLjk0MiA4NS45Mjk1IDI4LjgyODUgOTMuMDAxOCAzNy45NTE5IDkzWiIgZmlsbD0iYmxhY2siLz48L2c+PC9tYXNrPjxnIG1hc2s9InVybCgjbWFzazBfMjA0NV8zOTY2MikiPjxnIGlkPSJTZWNvbmRhcnkgQ2xvdWQiPjxwYXRoIGlkPSJDbG91ZCIgZD0iTTEwMS4xOTQgNTUuNTYyMUMxMDIuMzY3IDUxLjA1IDk5Ljc2MDIgNDYuNDIyNSA5NS41MDQzIDQ0LjcxMzNDOTEuMTkxOSA0Mi45ODEzIDg1Ljk2MTIgNDQuNDc0MyA4My40MTg2IDQ4LjQyM0M4MS4yNjQ4IDQ3LjE3OTcgNzguNDk2IDQ3LjI0OTYgNzYuNDExOSA0OC42MDlDNzQuMzgwOCA0OS45MzQgNzMuMjQzNCA1Mi4zNzIgNzMuNjc1IDU0Ljc3ODlDNzAuMjk5OCA1NS4zOTExIDY3LjY4NzQgNTguNDY4OCA2OC4wMzA3IDYxLjk1NjFDNjguMzc0OCA2NS40NTExIDcxLjUzOTQgNjguMDAwOCA3NC45NzY3IDY4QzgzLjgxMjYgNjggOTIuNjUxNCA2Ny45OTI1IDEwMS40ODggNjhDMTA0LjkxMSA2OCAxMDggNjUuMjg0OSAxMDggNjEuNzc0QzEwOCA1OC4xNDI4IDEwNC43MjEgNTUuNDE0MiAxMDEuMTk0IDU1LjU2MjFaIiBmaWxsPSIjQjBCQ0NEIi8+PC9nPjwvZz48L2c+PGcgaWQ9IkNsb3VkXzIiPjxwYXRoIGlkPSJDbG91ZF8zIiBkPSJNOTAuMzg4NiA2My4wODU2QzkyLjY4MzggNTMuODgxOSA4Ny43NDA4IDQ0LjEzNTcgNzkuMDA4NSA0MC40ODIyQzcwLjI2NTMgMzYuODI0MiA1OS44Mjc3IDQwLjEzNzUgNTQuODM3MiA0OC4yMTE1QzUwLjUzNjMgNDUuNjI1IDQ0Ljk3NTIgNDUuNzc4MSA0MC44MjM5IDQ4LjU5OTFDMzYuNjgzMiA1MS40MTI4IDM0LjQ5OTYgNTYuNTE0MyAzNS4zNDk5IDYxLjQ1MzlDMjguMzkyNiA2Mi43Njg1IDIzLjM5MzQgNjkuMzM5MyAyNC4wNjE0IDc2LjQwNzZDMjQuNzI5NyA4My40Nzc2IDMwLjg3MTggODkuMDAxOCAzNy45NTM0IDg5QzU1LjYwNjYgODkgNzMuMzA2IDg5IDkwLjk3NjcgODlDOTguMDQ0NiA4OSAxMDQgODMuMTE4OSAxMDQgNzYuMDI4MUMxMDQgNjguNzAxNSA5Ny42Nzc1IDYyLjc2NzQgOTAuMzg4NiA2My4wODU2WiIgZmlsbD0iI0U2RUZGQyIvPjwvZz48L2c+PC9nPjxnIGlkPSJQcmVjaXBpdGF0aW9uIj48ZyBpZD0iSWNlIGJhbGxzIj48cGF0aCBpZD0iSWNlIEJhbGwgMSIgZD0iTTUyIDg2QzUxLjQwNjcgODYgNTAuODI2NiA4Ni4xNzU5IDUwLjMzMzMgODYuNTA1NkM0OS44Mzk5IDg2LjgzNTIgNDkuNDU1NCA4Ny4zMDM4IDQ5LjIyODMgODcuODUyQzQ5LjAwMTMgODguNDAwMSA0OC45NDE5IDg5LjAwMzMgNDkuMDU3NyA4OS41ODUzQzQ5LjE3MzQgOTAuMTY3MiA0OS40NTkxIDkwLjcwMTggNDkuODc4NyA5MS4xMjEzQzUwLjI5ODMgOTEuNTQwOSA1MC44MzI5IDkxLjgyNjYgNTEuNDE0OCA5MS45NDI0QzUxLjk5NjggOTIuMDU4MSA1Mi41OTk4IDkxLjk5ODcgNTMuMTQ4IDkxLjc3MTZDNTMuNjk2MSA5MS41NDQ2IDU0LjE2NDcgOTEuMTYwMSA1NC40OTQ0IDkwLjY2NjdDNTQuODI0IDkwLjE3MzQgNTUgODkuNTkzMyA1NSA4OUM1NSA4OC4yMDQ0IDU0LjY4MzkgODcuNDQxMyA1NC4xMjEzIDg2Ljg3ODdDNTMuNTU4NyA4Ni4zMTYxIDUyLjc5NTcgODYgNTIgODZaIiBmaWxsPSIjODZDM0RCIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLCA4KSIvPjxwYXRoIGlkPSJJY2UgQmFsbCAyIiBkPSJNNjQgODZDNjMuNDA2NyA4NiA2Mi44MjY2IDg2LjE3NTkgNjIuMzMzMyA4Ni41MDU2QzYxLjgzOTkgODYuODM1MiA2MS40NTU0IDg3LjMwMzggNjEuMjI4MyA4Ny44NTJDNjEuMDAxMyA4OC40MDAxIDYwLjk0MTkgODkuMDAzMyA2MS4wNTc3IDg5LjU4NTNDNjEuMTczNCA5MC4xNjcyIDYxLjQ1OTEgOTAuNzAxOCA2MS44Nzg3IDkxLjEyMTNDNjIuMjk4MyA5MS41NDA5IDYyLjgzMjkgOTEuODI2NiA2My40MTQ4IDkxLjk0MjRDNjMuOTk2OCA5Mi4wNTgxIDY0LjU5OTggOTEuOTk4NyA2NS4xNDggOTEuNzcxNkM2NS42OTYxIDkxLjU0NDYgNjYuMTY0NyA5MS4xNjAxIDY2LjQ5NDQgOTAuNjY2N0M2Ni44MjQgOTAuMTczNCA2NyA4OS41OTMzIDY3IDg5QzY3IDg4LjIwNDQgNjYuNjgzOSA4Ny40NDEzIDY2LjEyMTMgODYuODc4N0M2NS41NTg3IDg2LjMxNjEgNjQuNzk1NyA4NiA2NCA4NloiIGZpbGw9IiM4NkMzREIiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDAsIDApIi8+PHBhdGggaWQ9IkljZSBCYWxsIDMiIGQ9Ik03NiA4NkM3NS40MDY3IDg2IDc0LjgyNjYgODYuMTc1OSA3NC4zMzMzIDg2LjUwNTZDNzMuODM5OSA4Ni44MzUyIDczLjQ1NTQgODcuMzAzOCA3My4yMjgzIDg3Ljg1MkM3My4wMDEzIDg4LjQwMDEgNzIuOTQxOSA4OS4wMDMzIDczLjA1NzcgODkuNTg1M0M3My4xNzM0IDkwLjE2NzIgNzMuNDU5MSA5MC43MDE4IDczLjg3ODcgOTEuMTIxM0M3NC4yOTgzIDkxLjU0MDkgNzQuODMyOSA5MS44MjY2IDc1LjQxNDggOTEuOTQyNEM3NS45OTY4IDkyLjA1ODEgNzYuNTk5OCA5MS45OTg3IDc3LjE0OCA5MS43NzE2Qzc3LjY5NjEgOTEuNTQ0NiA3OC4xNjQ3IDkxLjE2MDEgNzguNDk0NCA5MC42NjY3Qzc4LjgyNCA5MC4xNzM0IDc5IDg5LjU5MzMgNzkgODlDNzkgODguMjA0NCA3OC42ODM5IDg3LjQ0MTMgNzguMTIxMyA4Ni44Nzg3Qzc3LjU1ODcgODYuMzE2MSA3Ni43OTU3IDg2IDc2IDg2WiIgZmlsbD0iIzg2QzNEQiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMCwgOCkiLz48L2c+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfMzk2NjIiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PGNsaXBQYXRoIGlkPSJjbGlwMV8yMDQ1XzM5NjYyIj48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjwvZGVmcz48L3N2Zz4='], // overcast-hail.svg
  ['fog', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0iZm9nIiBjbGlwLXBhdGg9InVybCgjY2xpcDBfMjA0NV8zOTc4NSkiPjxnIGlkPSJTa3kiPjxnIGlkPSJDbG91ZHMiPjxnIGlkPSJDbG91ZCI+PHBhdGggaWQ9IkNsb3VkXzIiIGQ9Ik05MC4zODg2IDYzLjA4NTZDOTIuNjgzOCA1My44ODE5IDg3Ljc0MDggNDQuMTM1NyA3OS4wMDg1IDQwLjQ4MjJDNzAuMjY1MyAzNi44MjQyIDU5LjgyNzcgNDAuMTM3NSA1NC44MzcyIDQ4LjIxMTVDNTAuNTM2MyA0NS42MjUgNDQuOTc1MiA0NS43NzgxIDQwLjgyMzkgNDguNTk5MUMzNi42ODMyIDUxLjQxMjggMzQuNDk5NiA1Ni41MTQzIDM1LjM0OTkgNjEuNDUzOUMyOC4zOTI2IDYyLjc2ODUgMjMuMzkzNCA2OS4zMzkzIDI0LjA2MTQgNzYuNDA3NkMyNC43Mjk3IDgzLjQ3NzYgMzAuODcxOCA4OS4wMDE4IDM3Ljk1MzQgODlDNTUuNjA2NiA4OSA3My4zMDYgODkgOTAuOTc2NyA4OUM5OC4wNDQ2IDg5IDEwNCA4My4xMTg5IDEwNCA3Ni4wMjgxQzEwNCA2OC43MDE1IDk3LjY3NzUgNjIuNzY3NCA5MC4zODg2IDYzLjA4NTZaIiBmaWxsPSIjRTZFRkZDIi8+PC9nPjwvZz48L2c+PGcgaWQ9IlByZWNpcGl0YXRpb24iPjxwYXRoIGlkPSJMaW5lIDIiIGQ9Ik00MCA5NUg4OCIgc3Ryb2tlPSIjRTJFOEYwIiBzdHJva2Utd2lkdGg9IjMiIHN0cm9rZS1taXRlcmxpbWl0PSIxMCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PHBhdGggaWQ9IkxpbmUgMSIgZD0iTTQwIDEwM0g4OCIgc3Ryb2tlPSIjRTJFOEYwIiBzdHJva2Utd2lkdGg9IjMiIHN0cm9rZS1taXRlcmxpbWl0PSIxMCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfMzk3ODUiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PC9kZWZzPjwvc3ZnPg=='], // fog.svg
  ['windy', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48Zz48Zz48cGF0aCBkPSJNODcuNzkgNDAuMTM1MkM5My45NzU2IDMzLjM0NyAxMDUgMzguNDA0OSAxMDUgNDcuNDQ2M0MxMDUgNTMuMjc0NiAxMDAuNTIyIDU4IDk1IDU4SDI0IiBzdHJva2U9IiNFMkU4RjAiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLW1pdGVybGltaXQ9IjEwIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48cGF0aCBkPSJNNjAuMTI4MSA4Ny44NjhDNjYuNDIwMiA5NC41MTg2IDc4IDg5Ljg3MTcgNzggODAuNTU1NkM3OCA3NC43MjYzIDczLjM1MDMgNzAgNjcuNjE1NCA3MEM2MS44ODA1IDcwIDI0IDcwIDI0IDcwIiBzdHJva2U9IiNFMkU4RjAiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLW1pdGVybGltaXQ9IjEwIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48L2c+PC9nPjwvc3ZnPg=='], // wind.svg
  ['windy-variant', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0idW1icmVsbGEtd2luZCIgY2xpcC1wYXRoPSJ1cmwoI2NsaXAwXzIwNDVfNDg1MDIpIj48ZyBpZD0iVW1icmVsbGEiPjxwYXRoIGlkPSJVbWJyZWxsYSBTdGljayIgZD0iTTM4LjE0NzUgNzcuMTI0NkMzNi4zMjQzIDc4Ljk0NzggMzUuMjY2NyA4MS45MzU3IDM3LjQ4MzUgODQuMTUyNUMzOS43MDAzIDg2LjM2OTMgNDIuNjg4MyA4NS4zMTE3IDQ0LjUxMTQgODMuNDg4Nkw4Ni42Mjc0IDQxLjM3MjYiIHN0cm9rZT0iIzcxNzE3QSIgc3Ryb2tlLXdpZHRoPSIzIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48ZyBpZD0iVW1icmVsbGEgVG9wIj48cGF0aCBpZD0iVmVjdG9yIiBkPSJNNjAuMjA3NSA1Mi44NzA4QzY3LjMxMTcgNTUuNTg5NyA3Mi4zNzU5IDYwLjU5NzYgNzUuMTI5NiA2Ny43OTI5Qzc1LjM0MjUgNjguMzQ5MSA3NS43NzU0IDY4Ljc5NTQgNzYuMzI4OSA2OS4wMTUxQzc2Ljg1OSA2OS4yMjU1IDc3LjM4MjggNjkuNDQzNSA3Ny44OTk1IDY5LjY3MDJDODkuOTMyMyA2MS4wMjggODYuNjI3NiA0MS4zNzI4IDg2LjYyNzYgNDEuMzcyOEM4Ni42Mjc2IDQxLjM3MjggNjYuOTc2NSAzOC4wNjg4IDU4LjMzMjkgNTAuMDk3MkM1OC41NTg5IDUwLjYxNjMgNTguNzc2MiA1MS4xNDE0IDU4Ljk4NTkgNTEuNjcxNEM1OS4yMDQ5IDUyLjIyNTIgNTkuNjUxMyA1Mi42NTc5IDYwLjIwNzUgNTIuODcwOFoiIGZpbGw9IiNGMUY1RjkiLz48ZyBpZD0iVmVjdG9yXzIiPjxwYXRoIGQ9Ik05NC45ODI2IDgzLjg5OTlDMTAzLjE2NyA3Mi44NjY2IDk5LjgwMiA1NC41NDcyIDg2LjYyNzQgNDEuMzcyNkM4Ni42Mjc0IDQxLjM3MjYgODkuOTMyMSA2MS4wMjc4IDc3Ljg5OTMgNjkuNjdDODMuODM0MSA3Mi4yNzM5IDg4LjgyMzggNzYuMDE4OCA5MS40NDA5IDgyLjM0MDFMOTEuODU2MiA4My4zNzk1QzkyLjM5MiA4NC43MjA1IDk0LjEyMDggODUuMDYxNiA5NC45ODI2IDgzLjg5OTlaIiBmaWxsPSIjRUY0NDQ0Ii8+PHBhdGggZD0iTTg2LjYyNzQgNDEuMzcyNkM3My40NTI4IDI4LjE5NzkgNTUuMTMzNCAyNC44MzI1IDQ0LjEwMDEgMzMuMDE3M0M0Mi45MzgzIDMzLjg3OTIgNDMuMjc5NSAzNS42MDggNDQuNjIwNSAzNi4xNDM4TDQ1LjY1OTkgMzYuNTU5MUM1Mi4wNzY1IDM5LjA5NjggNTUuNzY3NiA0NC4yMDYzIDU4LjMzMjcgNTAuMDk3QzY2Ljk3NjIgMzguMDY4NiA4Ni42Mjc0IDQxLjM3MjYgODYuNjI3NCA0MS4zNzI2WiIgZmlsbD0iI0VGNDQ0NCIvPjwvZz48L2c+PC9nPjxnIGlkPSJXaW5kIj48cGF0aCBpZD0iV2luZCBMaW5lIDEiIGQ9Ik00NC4zNTExIDQ3Ljg0MzZDNDcuMTAwMyA0NC45MzQ0IDUyIDQ3LjEwMjEgNTIgNTAuOTc3QzUyIDUzLjQ3NDggNTAuMDEgNTUuNSA0Ny41NTU2IDU1LjVIMTYiIHN0cm9rZT0iI0UyRThGMCIgc3Ryb2tlLXdpZHRoPSIzIiBzdHJva2UtbWl0ZXJsaW1pdD0iMTAiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjxwYXRoIGlkPSJXaW5kIExpbmUgMV8yIiBkPSJNMzIuMDU2OSA2OS4xNTc3QzM0Ljg1MzQgNzIuMDA4IDQwIDcwLjAxNjUgNDAgNjYuMDIzOEM0MCA2My41MjU2IDM3LjkzMzUgNjEuNSAzNS4zODQ2IDYxLjVDMzIuODM1OCA2MS41IDE2IDYxLjUgMTYgNjEuNSIgc3Ryb2tlPSIjRTJFOEYwIiBzdHJva2Utd2lkdGg9IjMiIHN0cm9rZS1taXRlcmxpbWl0PSIxMCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfNDg1MDIiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PC9kZWZzPjwvc3ZnPg=='], // umbrella-wind.svg
  ['exceptional', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0idGhlcm1vbWV0ZXItYWxlcnQiIGNsaXAtcGF0aD0idXJsKCNjbGlwMF8yMDQ1XzQ5MzAxKSI+PGcgaWQ9IlRoZXJtb21ldGVyIE1lcmN1cnkiPjxjaXJjbGUgaWQ9IlJlc2Vydm9pciIgY3g9IjY0IiBjeT0iODMiIHI9IjkiIGZpbGw9IiNEQzI2MjYiLz48cmVjdCBpZD0iVmFsdWUiIHg9IjYxIiB5PSI1MCIgd2lkdGg9IjYiIGhlaWdodD0iMjkiIHJ4PSIzIiBmaWxsPSIjREMyNjI2Ii8+PC9nPjxnIGlkPSJUaGVybW9tZXRlciBHbGFzcyI+PHBhdGggaWQ9IkdsYXNzIiBkPSJNNTAuNSA4My4xOTE0QzUwLjQ5NTIgODEuMDU2NiA1MS4wMTc1IDc4Ljk1MSA1Mi4wMjM0IDc3LjA1MThDNTMuMDI5NCA3NS4xNTI1IDU0LjQ5MDEgNzMuNTE0IDU2LjI4NDIgNzIuMjc1NEM1Ni40MTkzIDcyLjE4MjEgNTYuNDk5OSA3Mi4wMjg0IDU2LjUgNzEuODY0M1YzOC43NzkzQzU2LjUgMzYuODUzNCA1Ny4yODY0IDM1LjAwMjkgNTguNjkxNCAzMy42MzY3QzYwLjA5NjkgMzIuMjcgNjIuMDA2NCAzMS41IDY0IDMxLjVDNjUuOTkzNiAzMS41IDY3LjkwMzEgMzIuMjcgNjkuMzA4NiAzMy42MzY3QzcwLjcxMzYgMzUuMDAyOSA3MS41IDM2Ljg1MzQgNzEuNSAzOC43NzkzVjQyLjA0NjlINjVDNjQuNzIzOSA0Mi4wNDY5IDY0LjUgNDIuMjcwOCA2NC41IDQyLjU0NjlDNjQuNSA0Mi44MjMgNjQuNzIzOSA0My4wNDY5IDY1IDQzLjA0NjlINzEuNVY0OS44MjYySDY1QzY0LjcyMzkgNDkuODI2MiA2NC41IDUwLjA1IDY0LjUgNTAuMzI2MkM2NC41MDAxIDUwLjYwMjIgNjQuNzIzOSA1MC44MjYyIDY1IDUwLjgyNjJINzEuNVY1Ny42MDQ1SDY1QzY0LjcyNCA1Ny42MDQ1IDY0LjUwMDMgNTcuODI4NiA2NC41IDU4LjEwNDVDNjQuNSA1OC4zODA2IDY0LjcyMzkgNTguNjA0NSA2NSA1OC42MDQ1SDcxLjVWNzEuODM5OEM3MS41IDcyLjAwNCA3MS41ODA4IDcyLjE1NzYgNzEuNzE1OCA3Mi4yNTFDNzMuNTEzMiA3My40OTE5IDc0Ljk3NjMgNzUuMTM0NCA3NS45ODI0IDc3LjAzODFDNzYuOTg4NCA3OC45NDE2IDc3LjUwODYgODEuMDUxOCA3Ny41IDgzLjE5MDRWODMuMTkyNEM3Ny40OTk5IDkwLjU0MzEgNzEuNDgwMSA5Ni41IDY0IDk2LjVDNTYuNTE5OSA5Ni41IDUwLjUwMDEgOTAuNTQzMSA1MC41IDgzLjE5MjRWODMuMTkxNFoiIGZpbGw9IiNEQkVBRkUiIGZpbGwtb3BhY2l0eT0iMC4yNSIgc3Ryb2tlPSIjQkZEQkZFIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48ZyBpZD0iQWxlcnQiPjxwYXRoIGlkPSJFeGNsYW1hdGlvbiIgZD0iTTkxLjQwMTkgNDguNUM5Mi41NTY2IDQ2LjUgOTUuNDQzNCA0Ni41IDk2LjU5ODEgNDguNUwxMDguNzIyIDY5LjVDMTA5Ljg3NyA3MS41IDEwOC40MzQgNzQgMTA2LjEyNCA3NEg4MS44NzU2Qzc5LjU2NjIgNzQgNzguMTIyOSA3MS41IDc5LjI3NzYgNjkuNUw5MS40MDE5IDQ4LjVaIiBmaWxsPSIjMjAyOTM5Ii8+PHBhdGggaWQ9IkV4Y2xhbWF0aW9uTWFyayIgZD0iTTk0Ljc1ODIgNjQuNTlIOTMuMjY0Mkw5Mi40MTgyIDU5LjU2OFY1Ni4xODRIOTUuNTg2MlY1OS41NjhMOTQuNzU4MiA2NC41OVpNOTUuNjA0MiA2OUg5Mi40MDAyVjY1Ljk5NEg5NS42MDQyVjY5WiIgZmlsbD0id2hpdGUiLz48L2c+PC9nPjwvZz48ZGVmcz48Y2xpcFBhdGggaWQ9ImNsaXAwXzIwNDVfNDkzMDEiPjxyZWN0IHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiBmaWxsPSJ3aGl0ZSIvPjwvY2xpcFBhdGg+PC9kZWZzPjwvc3ZnPg=='], // thermometer-alert.svg
  ['unknown', 'PHN2ZyB2aWV3Qm94PSIwIDAgMTI4IDEyOCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBpZD0idGhlcm1vbWV0ZXIiIGNsaXAtcGF0aD0idXJsKCNjbGlwMF8yMDQ1XzQ5Mjg2KSI+PGcgaWQ9IlRoZXJtb21ldGVyIE1lcmN1cnkiPjxjaXJjbGUgaWQ9IlJlc2Vydm9pciIgY3g9IjY0IiBjeT0iODMiIHI9IjkiIGZpbGw9IiNEQzI2MjYiLz48cmVjdCBpZD0iVmFsdWUiIHg9IjYxIiB5PSI1MCIgd2lkdGg9IjYiIGhlaWdodD0iMjkiIHJ4PSIzIiBmaWxsPSIjREMyNjI2Ii8+PC9nPjxnIGlkPSJUaGVybW9tZXRlciBHbGFzcyI+PHBhdGggaWQ9IkdsYXNzIiBkPSJNNTAuNSA4My4xOTE0QzUwLjQ5NTIgODEuMDU2NiA1MS4wMTc1IDc4Ljk1MSA1Mi4wMjM0IDc3LjA1MThDNTMuMDI5NCA3NS4xNTI1IDU0LjQ5MDEgNzMuNTE0IDU2LjI4NDEgNzIuMjc1NEM1Ni40MTkyIDcyLjE4MjEgNTYuNDk5OSA3Mi4wMjg0IDU2LjUgNzEuODY0M1YzOC43NzkzQzU2LjUgMzYuODUzNCA1Ny4yODY0IDM1LjAwMjkgNTguNjkxNCAzMy42MzY3QzYwLjA5NjkgMzIuMjcgNjIuMDA2NCAzMS41IDY0IDMxLjVDNjUuOTkzNSAzMS41IDY3LjkwMyAzMi4yNyA2OS4zMDg2IDMzLjYzNjdDNzAuNzEzNiAzNS4wMDI5IDcxLjUgMzYuODUzNCA3MS41IDM4Ljc3OTNWNDIuMDQ2OUg2NUM2NC43MjM5IDQyLjA0NjkgNjQuNSA0Mi4yNzA4IDY0LjUgNDIuNTQ2OUM2NC41IDQyLjgyMyA2NC43MjM4IDQzLjA0NjkgNjUgNDMuMDQ2OUg3MS41VjQ5LjgyNjJINjVDNjQuNzIzOCA0OS44MjYyIDY0LjUgNTAuMDUgNjQuNSA1MC4zMjYyQzY0LjUwMDEgNTAuNjAyMiA2NC43MjM5IDUwLjgyNjIgNjUgNTAuODI2Mkg3MS41VjU3LjYwNDVINjVDNjQuNzI0IDU3LjYwNDUgNjQuNTAwMiA1Ny44Mjg2IDY0LjUgNTguMTA0NUM2NC41IDU4LjM4MDYgNjQuNzIzOCA1OC42MDQ1IDY1IDU4LjYwNDVINzEuNVY3MS44Mzk4QzcxLjUgNzIuMDA0IDcxLjU4MDcgNzIuMTU3NiA3MS43MTU4IDcyLjI1MUM3My41MTMyIDczLjQ5MTkgNzQuOTc2MyA3NS4xMzQ0IDc1Ljk4MjQgNzcuMDM4MUM3Ni45ODg0IDc4Ljk0MTYgNzcuNTA4NiA4MS4wNTE4IDc3LjUgODMuMTkwNFY4My4xOTI0Qzc3LjQ5OTkgOTAuNTQzMSA3MS40ODAxIDk2LjUgNjQgOTYuNUM1Ni41MTk5IDk2LjUgNTAuNSA5MC41NDMxIDUwLjUgODMuMTkyNFY4My4xOTE0WiIgZmlsbD0iI0RCRUFGRSIgZmlsbC1vcGFjaXR5PSIwLjI1IiBzdHJva2U9IiNCRkRCRkUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjwvZz48L2c+PGRlZnM+PGNsaXBQYXRoIGlkPSJjbGlwMF8yMDQ1XzQ5Mjg2Ij48cmVjdCB3aWR0aD0iMTI4IiBoZWlnaHQ9IjEyOCIgZmlsbD0id2hpdGUiLz48L2NsaXBQYXRoPjwvZGVmcz48L3N2Zz4='], // thermometer.svg
]);

if (!customElements.get(CARD)) {
  customElements.define(CARD+'-editor',FamilyHubLiveEditor);
  customElements.define(CARD,FamilyHubLive);
  (window.customCards ??= []).push({type:CARD,name:'Family Hub Live',description:'Family calendar, quick actions and live widgets'});
}
