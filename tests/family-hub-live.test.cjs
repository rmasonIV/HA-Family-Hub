const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const {JSDOM} = require(process.env.JSDOM_PATH || 'jsdom');

const source = readFileSync(join(__dirname, '../custom_components/family_hub/card/family-hub-live.js'), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(t, config, overrides = {}) {
  const dom = new JSDOM('', {runScripts:'outside-only', url:'http://localhost/'});
  t.after(() => dom.window.close());
  const {window} = dom;
  window.Date.now = () => Date.parse('2026-11-21T02:00:00Z');
  window.eval(source);
  const card = window.document.createElement('family-hub-live');
  const root = card.attachShadow({mode:'open'});
  const callbacks = [];
  let stops = 0;
  const calls = [];
  const event = (summary, start, end) => ({summary, start, end, description:'Sample notes'});
  const events = {
    'calendar.family': [event('Evening walk', {dateTime:'2026-11-21T02:00:00Z'}, {dateTime:'2026-11-21T03:00:00Z'})],
    'calendar.school': [event('Library day', {date:'2026-11-20'}, {date:'2026-11-21'})]
  };
  const hass = {
    config:{time_zone:'America/Chicago', unit_system:{temperature:'°F'}},
    states:{
      'calendar.family':{attributes:{friendly_name:'Family'}},
      'calendar.school':{attributes:{friendly_name:'School'}},
      'weather.home':{attributes:{temperature:62}},
      'light.office':{state:'on',attributes:{friendly_name:'Office'}}
    },
    connection:{async subscribeMessage(callback, request) {
      assert.equal(request.forecast_type, 'daily');
      callbacks.push(callback);
      return () => { stops++; };
    }},
    async callApi(method, path) {
      calls.push(path);
      return events[decodeURIComponent(path.split('/')[1].split('?')[0])] ?? [];
    },
    ...overrides,
    ...(overrides.callWS ? {callWS(request) {
      if (request.type === 'family_hub/calendar_settings' && !overrides.calendarSettings) return Promise.resolve(null);
      return overrides.callWS(request);
    }} : {})
  };
  card.setConfig({type:'custom:family-hub-live', ...config});
  card.hass = hass;
  window.document.body.append(card);
  const find = selector => root.querySelector(selector);
  return {window, card, root, find, hass, callbacks, calls, stops:() => stops};
}

test('one HA-zone forecast feeds Week, Month and the selected day without losing today or event notes', async t => {
  const {card, find, callbacks, calls, stops, hass} = setup(t, {
    calendars:['calendar.family','calendar.school'], default_view:'month', weather_entity:'weather.home'
  });
  await tick();
  assert.equal(callbacks.length, 1);
  assert.match(decodeURIComponent(calls[0]), /start=2026-11-01T05:00:00.000Z&end=2026-12-01T06:00:00.000Z/);
  assert.equal(find('.month-day[aria-current]').dataset.day, '20');
  assert.equal(find('#month-grid .forecast-icon'), null);
  find('[data-day="20"]').click();
  assert.match(find('#day-events').textContent, /Evening walk/);
  assert.match(find('#day-events').textContent, /8:00/);
  find('#day-events details').open = true;
  callbacks[0]({forecast:[
    {datetime:'2026-11-21T02:00:00Z', condition:'partlycloudy', temperature:72, templow:50},
    {datetime:'2026-11-22', condition:'rainy', temperature:61}
  ]});
  const partlyCloudy = find('[data-day="20"] .forecast-icon');
  const rain = find('[data-day="22"] .forecast-icon');
  assert.equal(partlyCloudy.alt, 'Partly cloudy');
  assert.equal(rain.alt, 'Rainy');
  assert.equal(find('[data-day="21"] .forecast-icon'), null);
  assert.notEqual(partlyCloudy.src, rain.src);
  const svg = Buffer.from(partlyCloudy.src.split(',')[1], 'base64').toString('utf8');
  assert.match(svg, /<svg/);
  assert.match(svg, /fill="#[0-9a-f]{6}"/i);
  assert.equal(find('#day-weather .forecast-icon').src, partlyCloudy.src);
  assert.equal(find('#day-weather .forecast-icon').alt, '');
  assert.equal(find('#day-events details').open, true);
  assert.equal(find('#day-weather .forecast-condition').textContent, 'Partly cloudy');
  assert.deepEqual([...find('#day-weather .forecast-temperatures').children].map(node => node.textContent.trim()),
    ['50°F', '', '72°F']);
  assert.ok(find('#day-weather .range .current'));
  card.hass = {...hass, states:{...hass.states, 'weather.home':{attributes:{temperature:72}}}};
  assert.equal(find('#day-weather .current').style.getPropertyValue('--position'), '0%');
  find('[data-day="22"]').click();
  assert.equal(find('.month-day[aria-current]').dataset.day, '20');
  assert.equal(find('.month-day[aria-expanded="true"]').dataset.day, '22');
  assert.match(find('#day-weather').textContent, /61°F/);
  assert.equal(find('#day-weather .range'), null);
  find('#week-view').click();
  assert.ok(find('#week-days .weather .range'));
  assert.equal(find('#week-days .forecast-icon').src, partlyCloudy.src);
  assert.equal(callbacks.length, 1);
  find('#month-view').click();
  callbacks[0]({forecast:[]});
  assert.equal(find('#month-grid .forecast-icon'), null);
  assert.equal(find('#day-weather').textContent, '');
  card.remove();
  await tick();
  assert.equal(stops(), 1);
});

test('Month emphasizes the current week using the configured start and HA date', t => {
  const {root, find} = setup(t, {default_view:'month', week_start:'sunday'});
  const emphasizedDays = () => [...root.querySelectorAll('.month-day.is-current-week')]
    .map(day => Number(day.dataset.day));
  assert.deepEqual(emphasizedDays(), [15, 16, 17, 18, 19, 20, 21]);
  find('[data-day="25"]').click();
  assert.deepEqual(emphasizedDays(), [15, 16, 17, 18, 19, 20, 21]);
  find('#next-month').click();
  assert.deepEqual(emphasizedDays(), []);
});

test('Month with details opens today, follows a day rollover, and allows closing or picking another date', async t => {
  const {window, card, find} = setup(t, {default_view:'month_details'});
  assert.equal(find('#month').hidden, false);
  assert.equal(find('#day-details').hidden, false);
  assert.equal(find('.month-day[aria-expanded="true"]').dataset.day, '20');

  window.Date.now = () => Date.parse('2026-11-21T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('.month-day[aria-current]').dataset.day, '21');
  assert.equal(find('.month-day[aria-expanded="true"]').dataset.day, '21');

  find('[data-day="18"]').click();
  window.Date.now = () => Date.parse('2026-11-22T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('.month-day[aria-expanded="true"]').dataset.day, '18');

  find('#close-day').click();
  window.Date.now = () => Date.parse('2026-12-01T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('.month-day[aria-current]').dataset.day, '1');
  assert.equal(find('#day-details').hidden, true);
});

test('a pane showing today follows the first day of a new month', async t => {
  const {window, card, find} = setup(t, {default_view:'month_details'});
  window.Date.now = () => Date.parse('2026-11-30T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('.month-day[aria-expanded="true"]').dataset.day, '30');
  window.Date.now = () => Date.parse('2026-12-01T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('.month-day[aria-expanded="true"]').dataset.day, '1');
  assert.match(find('#month-title').textContent, /December/);
});

test('Week fits whole events and reserves a touch target only for overflow', t => {
  const {window} = setup(t, {calendars:['calendar.family']});
  const fit = window.eval('visibleWeekEvents');
  assert.equal(fit([], 180, 44, 6), 0);
  assert.equal(fit([100, 94], 200, 44, 6), 2);
  assert.equal(fit([100, 95], 200, 44, 6), 1);
  assert.equal(fit([151, 60], 200, 44, 6), 0);
  assert.equal(fit([150, 60], 200, 44, 6), 1);
});

test('Compact Week reflows measured events, opens full details and respects filters', async t => {
  const {window,root,find,callbacks} = setup(t, {
    calendars:['calendar.family','calendar.school'],week_height:'compact',
    default_view:'week',weather_entity:'weather.home'
  }, {async callApi(method,path) {
    if (path.includes('calendar.school')) return [{summary:'Break',start:{date:'2026-11-19'},end:{date:'2026-11-21'}}];
    return Array.from({length:5}, (_,i) => ({summary:'Practice '+i,
      start:{dateTime:'2026-11-21T02:00:00Z'},end:{dateTime:'2026-11-21T03:00:00Z'}}));
  }});
  await tick();
  const grid = find('#week-days');
  Object.defineProperty(grid,'clientWidth',{value:1100});
  window.getComputedStyle = () => ({paddingBottom:'8px',borderBottomWidth:'1px',rowGap:'6px'});
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return {top:this.matches('.events') ? 60 : 0, bottom:this.matches('.weather') ? 250 : 0,
      height:this.matches('.week-more') ? 44 : this.textContent.includes('Practice 0') ? 80 : 50};
  };
  const friday = '#week-days .day:nth-child(5) ';
  const more = () => find(friday+'.week-more');
  const resize = height => {
    window.innerHeight = height;
    window.dispatchEvent(new window.Event('resize'));
  };
  resize(800);
  assert.equal(more().textContent,'+4 more');
  assert.equal(root.querySelectorAll(friday+'.event[hidden]').length,4);
  assert.match(find(friday+'.event').textContent,/Break/);
  assert.ok(find('#week-days .day:nth-child(4) .week-more').hidden);
  resize(190);
  assert.equal(more().textContent,'+5 more');
  callbacks[0]({forecast:[{datetime:'2026-11-21T02:00:00Z',condition:'rainy',temperature:70,templow:55}]});
  assert.equal(more().textContent,'+4 more');
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  more().click();
  assert.equal(root.querySelectorAll('#week-day-events .event').length,6);
  find('#week-day-details').open = false;
  find('#calendar-legend button').click();
  assert.equal(more().textContent,'+3 more');
  assert.doesNotMatch(find(friday+'.events').textContent,/Break/);
});

test('Week orders all-day before overnight and timed events in every display mode', async t => {
  const timed = (summary, start, end) => ({summary,
    start:{dateTime:'2026-11-20T'+start+':00Z'},end:{dateTime:'2026-11-20T'+end+':00Z'}});
  for (const mode of [undefined,'start','hidden']) {
    const {root,find} = setup(t, {calendars:['calendar.family','calendar.school'],
      default_view:'week',week_event_time:mode}, {
      locale:{language:'en-US',time_format:'12'},
      async callApi(method,path) {
        return path.includes('calendar.family')
          ? [timed('Lunch','17:30','19:00'),timed('Night shift','04:00','08:00')]
          : [timed('Tie','17:30','18:00'),timed('Midnight','06:00','07:00'),
             {summary:'Holiday',start:{date:'2026-11-20'},end:{date:'2026-11-21'}}];
      }
    });
    await tick();
    const cards = [...root.querySelectorAll('#week-days .day:nth-child(5) .event')];
    assert.deepEqual(cards.map(el => el.lastChild.textContent),['Holiday','Night shift','Midnight','Lunch','Tie']);
    assert.equal(root.querySelectorAll('#week-days .day:nth-child(6) .event').length,0);
    if (mode === 'hidden') assert.equal(find('.week-time'),null);
    else {
      assert.equal(cards[0].querySelector('.week-time').textContent,'All day');
      assert.match(cards[1].textContent,mode ? /Continues/ : /Until 2:00\sAM/);
      assert.match(cards[2].textContent,/12:00/);
      if (mode) assert.equal(cards[3].querySelector('.week-time').textContent,'11:30 AM');
      else assert.match(cards[3].querySelector('.week-range').textContent,/11:30\sAM.*1:00\sPM/);
    }
    find("#week-day-details").showModal = function () { this.open = true; };
    find('[data-week-day="4"]').click();
    assert.match(find('#week-day-events').textContent,/11:30\sAM.*1:00\sPM/);
  }
});

test('Week respects a 24-hour HA clock and the configured zone', async t => {
  const {find} = setup(t, {calendars:['calendar.family'],default_view:'week'},
    {locale:{language:'en-US',time_format:'24'}});
  await tick();
  assert.match(find('#week-days .week-range').textContent,/20:00.*21:00/);
});

test('legend isolates one calendar across both views and both event detail displays without fetching', async t => {
  const {window, root, find, calls} = setup(t, {
    calendars:['calendar.family','calendar.school'], default_view:'week', calendar_colors:{'calendar.family':'#123456'}
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  const callsBefore = calls.length;
  const [family, school] = root.querySelectorAll('#calendar-legend button');
  family.click();
  assert.equal(family.getAttribute('aria-pressed'), 'true');
  assert.doesNotMatch(find('#week-days').textContent, /Library day/);
  find('[data-week-day="4"]').click();
  assert.match(find('#week-day-events').textContent, /Evening walk/);
  assert.doesNotMatch(find('#week-day-events').textContent, /Library day/);
  assert.equal(find('#week-day-events .event').style.getPropertyValue('--event-color'), '#123456');
  find('#month-view').click();
  find('[data-day="20"]').click();
  assert.doesNotMatch(find('#day-events').textContent, /Library day/);
  school.click();
  assert.equal(family.getAttribute('aria-pressed'), 'false');
  assert.equal(school.getAttribute('aria-pressed'), 'true');
  assert.match(find('#day-events').textContent, /Library day/);
  assert.doesNotMatch(find('#day-events').textContent, /Evening walk/);
  school.click();
  assert.match(find('#day-events').textContent, /Library day/);
  assert.match(find('#day-events').textContent, /Evening walk/);
  assert.equal(calls.length, callsBefore);
});

test('config skips malformed entries, deduplicates before applying limits and preserves ribbon and layout', async t => {
  const {window, card, root, find} = setup(t, {
    calendars:['calendar.family', null, 'calendar.family', 'light.office'],
    actions:['light.office','light.office','calendar.school','switch.one','script.two','button.three','cover.four'],
    widgets:['sensor.outside',{entity:'sensor.outside',type:'sensor'},'weather.home','climate.house','binary_sensor.door',
      {type:'entities',entities:['sensor.outside']},{type:'custom:example'},{type:'grid',cards:[]},
      {type:'entities',entities:[{type:'custom:example'}]}, {type:'tile',entity:'sensor.x',card:{type:'tile'}}],
    default_view:'invalid', ribbon_default:'collapsed', widget_layout:'wide', weather_entity:'sensor.outside'
  });
  const created = [];
  window.loadCardHelpers = async () => ({createCardElement(config) {
    created.push(config);
    return window.document.createElement('div');
  }});
  await tick();
  assert.deepEqual([...card.config.calendars], ['calendar.family']);
  assert.equal(root.querySelectorAll('.quick-control').length, 4);
  assert.ok(find('#quick-controls').hidden);
  assert.ok(find('.widget-grid.wide[data-count="4"]'));
  assert.deepEqual(created.map(config => config.type), ['sensor','weather-forecast','thermostat','tile']);
  assert.match(find('#config-status').textContent, /only the first 4 unique valid entries/);
  assert.match(find('#config-status').textContent, /weather_entity must/);
  assert.equal(find('#month').hidden, false);
  card.setConfig({widgets:'sensor.wrong', calendars:{}, actions:42});
  assert.ok(find('#widget-panel').hidden);
  assert.match(find('#config-status').textContent, /widgets must be a list/);
});

test('legacy card titles are ignored while the editor preserves widget titles', t => {
  const config = {title:'Legacy heading', widgets:[{type:'entities', title:'Entry', entities:['sensor.outside']}]};
  const {window, card, root, hass} = setup(t, config);
  assert.equal(Object.hasOwn(card.config, 'title'), false);
  assert.ok(root.querySelector('.calendar-header > #calendar-legend'));
  assert.ok(root.querySelector('.calendar-header > .view-toggle'));
  assert.equal(root.querySelector('.calendar-header h2'), null);

  const editor = card.constructor.getConfigElement();
  editor.setConfig(config);
  editor.hass = hass;
  let saved;
  editor.addEventListener('config-changed', event => { saved = event.detail.config; });
  const picker = editor.querySelector('select:has(option[value="month"])');
  picker.value = 'month';
  picker.dispatchEvent(new window.Event('change'));
  assert.equal(saved.default_view, 'month');
  assert.equal(Object.hasOwn(saved, 'title'), false);
  assert.equal(saved.widgets[0].title, 'Entry');
  assert.equal(config.title, 'Legacy heading');
});

test('native cards receive current hass, survive reconfiguration and isolate helper or card errors', async t => {
  const widgets = [{type:'gauge', entity:'sensor.level', max:100}, {type:'entities',entities:['binary_sensor.door']},
    {type:'tile',entity:'sensor.broken'}, {type:'weather-forecast',entity:'weather.error'}];
  const {window, card, root, find, hass} = setup(t, {widgets});
  let helperLoads = 0;
  let creations = 0;
  const updates = [];
  window.loadCardHelpers = async () => {
    helperLoads++;
    return {createCardElement(config) {
      creations++;
      if (config.entity === 'sensor.broken') throw new Error('Card unavailable');
      if (config.entity === 'weather.error') return window.document.createElement('hui-error-card');
      const child = window.document.createElement('div');
      child.dataset.type = config.type;
      Object.defineProperty(child, 'hass', {set(value) { updates.push([config.type, value]); }});
      return child;
    }};
  };
  await tick();
  assert.equal(helperLoads, 1);
  assert.equal(creations, 4);
  const gauge = find('[data-type="gauge"]');
  assert.ok(gauge);
  assert.equal(root.querySelectorAll('.widget-status').length, 2);
  assert.match(find('.widget-status').textContent, /sensor.broken/);
  const latest = {...hass};
  card.hass = latest;
  assert.equal(updates.filter(([type,value]) => type === 'gauge' && value === latest).length, 1);
  find('#month-view').click();
  card.setConfig({widgets:[widgets[1], {max:100,entity:'sensor.level',type:'gauge'}]});
  await tick();
  assert.equal(find('[data-type="gauge"]'), gauge);
  assert.equal(creations, 4);
  assert.ok(find('.widget-grid[data-count="2"]'));
});

test('a missing helper leaves a local error and can recover on a configuration edit', async t => {
  const config = {widgets:['sensor.temperature'], default_view:'month'};
  const {window, card, find} = setup(t, config);
  await tick();
  assert.match(find('.widget-status').textContent, /Could not load sensor.temperature/);
  assert.equal(find('#month').hidden, false);
  window.loadCardHelpers = async () => ({createCardElement:() => window.document.createElement('ha-card')});
  card.setConfig(config);
  await tick();
  assert.ok(find('.widget-slot ha-card'));
});

const mealieSettings = {
  calendar:'calendar.mealie_dinner', config_entry_id:'entry-test', url:'https://meals.example.test/mealie', group:'family'
};
const dinnerDay = '2026-11-20';
const dinnerCalendarEvent = summary => ({summary, start:{date:dinnerDay}, end:{date:'2026-11-21'}});
const dinnerRecipe = (name, slug, image = 'cache-key', description = null) =>
  ({entry_type:'dinner', mealplan_date:dinnerDay, recipe:{name, slug, recipe_id:'recipe-uuid', image, description}});

test('Mealie enriches only existing dinner events and shares the lookup between Month and Week', async t => {
  const requests = [];
  const description = 'Roasted chickpeas & <b>lemon</b> over rice.';
  const {find, window} = setup(t, {
    default_view:'month_details', calendars:['calendar.mealie_dinner','calendar.family'], mealie:mealieSettings, daily_briefing:true
  }, {
    async callApi(_, path) {
      return path.includes('calendar.mealie_dinner')
        ? [
          {...dinnerCalendarEvent('Chickpea bowls'), end:{date:dinnerDay}, description},
          ...['Takeout', 'Soup', 'Ambiguous'].map(dinnerCalendarEvent)
        ]
        : [dinnerCalendarEvent('Chickpea bowls')];
    },
    async callWS(message) {
      if (message.type === 'family_hub/assistant/status') return {visible:false};
      requests.push(message);
      return {response:{mealplan:[
        dinnerRecipe('Chickpea bowls', 'chickpea-bowls', 'new + cover', description),
        dinnerRecipe('Soup', 'soup', null),
        dinnerRecipe('Ambiguous', 'first'),
        dinnerRecipe('Ambiguous', 'second'),
        {entry_type:'dinner', mealplan_date:dinnerDay, title:'Takeout', recipe:null}
      ]}};
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{
    type:'call_service', domain:'mealie', service:'get_mealplan', return_response:true,
    service_data:{config_entry_id:'entry-test', start_date:dinnerDay, end_date:dinnerDay}
  }]);
  const list = find('#day-events');
  assert.equal(list.querySelectorAll('article').length, 5);
  assert.equal(list.querySelectorAll('.meal-recipe a').length, 2);
  const link = list.querySelector('.meal-recipe a');
  const photo = list.querySelector('.meal-recipe img');
  assert.equal(link.href, 'https://meals.example.test/mealie/g/family/r/chickpea-bowls');
  assert.equal(link.target, '_blank');
  const preview = list.querySelector('.meal-recipe-description');
  assert.equal(link.closest('article').querySelector('strong').textContent, 'Chickpea bowls');
  assert.equal(preview.textContent, description);
  assert.equal(preview.childElementCount, 0);
  assert.equal(list.querySelectorAll('.meal-recipe-description').length, 1);
  assert.equal(link.closest('article').querySelector('.description-preview'), null);
  assert.equal(link.closest('article').querySelector('.description-full').textContent, description);
  assert.equal(list.querySelectorAll('.meal-recipe img').length, 1);
  assert.equal(photo.src, 'https://meals.example.test/mealie/api/media/recipes/recipe-uuid/images/min-original.webp?version=new+%2B+cover');
  photo.dispatchEvent(new window.Event('error'));
  assert.ok(photo.isConnected);
  assert.equal(photo.src, 'https://meals.example.test/mealie/api/media/recipes/recipe-uuid/images/original.webp?version=new+%2B+cover');
  photo.dispatchEvent(new window.Event('error'));
  assert.ok(!photo.isConnected && link.isConnected && preview.isConnected);
  find('#week-view').click();
  find('[data-week-day="4"]').click();
  await tick();
  assert.equal(find('#week-day-events .meal-recipe a').href, link.href);
  assert.equal(find('#week-day-events .meal-recipe-description').textContent, description);
  assert.equal(find('#week-day-details .briefing').hidden, false);
  assert.equal(requests.length, 1);
});

test('missing permissions and invalid Mealie URLs leave the dinner event readable', async t => {
  const {card, find} = setup(t, {
    default_view:'month_details', calendars:['calendar.mealie_dinner'], mealie:mealieSettings
  }, {
    async callApi() { return [dinnerCalendarEvent('Pasta night')]; },
    async callWS() { throw new Error('Not permitted'); }
  });
  await tick();
  assert.match(find('#day-events').textContent, /Pasta night/);
  assert.match(find('#day-events').textContent, /Recipe details unavailable/);
  card.setConfig({
    default_view:'month_details', calendars:['calendar.mealie_dinner'],
    mealie:{...mealieSettings, url:'javascript:alert(1)'}
  });
  await tick();
  assert.match(find('#config-status').textContent, /Mealie recipe details/);
  assert.match(find('#day-events').textContent, /Pasta night/);
  assert.equal(find('.meal-recipe'), null);
});

test('Week navigation honors Sunday start and keeps browsed weeks through refreshes and view changes', async t => {
  const {window, card, find, calls} = setup(t, {
    calendars:['calendar.family','calendar.school'], default_view:'week', week_start:'sunday'
  });
  await tick();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 15');
  assert.match(find('#week-days').textContent, /Evening walk/);
  const currentLabel = find('#week-title').textContent;

  find('#previous-week').click();
  await tick();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 8');
  assert.doesNotMatch(find('#week-days').textContent, /Evening walk/);
  find('#month-view').click();
  find('#week-view').click();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 8');
  find('#next-week').click();
  await tick();
  assert.equal(find('#week-title').textContent, currentLabel);
  assert.match(find('#week-days').textContent, /Evening walk/);

  for (let i = 0; i < 3; i++) find('#next-week').click();
  await tick();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 6');
  assert.ok(calls.some(path => decodeURIComponent(path).includes(
    'start=2026-12-06T06:00:00.000Z&end=2026-12-13T06:00:00.000Z')));
  window.Date.now = () => Date.parse('2026-11-23T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 6');
  find('#current-week').click();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 22');
  window.Date.now = () => Date.parse('2026-11-30T06:01:00Z');
  await card.view.loadCalendar();
  assert.equal(find('[data-week-day="0"]').textContent, 'Sun 29');
});

test('briefings are opt-in, plain text, shared today and transient for future dates', async t => {
  const calls = [];
  const {card, find, hass} = setup(t, {
    calendars:['calendar.family','calendar.school'], default_view:'month_details', daily_briefing:true
  }, {
    async callWS(message) {
      if (message.type === 'family_hub/assistant/status') return {visible:false};
      if (message.type === 'family_hub/mealie_read') return null;
      calls.push(message);
      if (calls.length > 1) throw new Error('Provider unavailable');
      return {response:{status:'ok', day:'2026-11-21', text:'No events are scheduled.',
        generated_at:'2026-11-21T02:00:00Z'}};
    }
  });
  await tick();
  assert.equal(find('#day-details .briefing').hidden, false);
  assert.match(find('#day-details .briefing-text').textContent, /setup is incomplete/);
  assert.equal(find('#day-details .briefing-refresh').disabled, true);
  hass.states['script.family_hub_generate_briefing'] = {state:'off'};
  hass.states['input_boolean.family_hub_briefing_enabled'] = {state:'off'};
  hass.states['sensor.family_hub_daily_briefing'] = {state:'empty',attributes:{}};
  card.hass = {...hass};
  assert.match(find('#day-details .briefing-text').textContent, /Briefing is off/);
  hass.states['input_boolean.family_hub_briefing_enabled'] = {state:'on'};
  card.hass = {...hass};
  assert.match(find('#day-details .briefing-text').textContent, /No briefing yet/);
  assert.equal(find('#day-details .briefing-refresh').disabled, false);
  hass.states['sensor.family_hub_daily_briefing'].attributes.failure = {day:'2026-11-20',status:'calendar_error'};
  card.hass = {...hass};
  assert.match(find('#day-details .briefing-text').textContent, /Check the calendar IDs/);
  hass.states['sensor.family_hub_daily_briefing'] = {state:'2026-11-20',attributes:{briefing:{
    text:'<img src=x onerror=alert(1)>', generated_at:'2026-11-20T11:00:00Z'
  }}};
  card.hass = {...hass};
  assert.equal(find('#day-details .briefing-text').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(find('#day-details .briefing-text img'), null);
  assert.equal(find('#day-details time').hidden, false);
  assert.equal(calls.length, 0);

  find('[data-day="21"]').click();
  assert.match(find('#day-events').textContent, /No events/);
  find('#day-details .briefing-refresh').click();
  await tick();
  assert.equal(calls[0].return_response, true);
  assert.equal(calls[0].service_data.briefing_date, '2026-11-21');
  assert.match(find('#day-details .briefing-text').textContent, /No events are scheduled/);
  find('#day-details .briefing-refresh').click();
  await tick();
  assert.match(find('#day-details .briefing-text').textContent, /could not be updated/);
  assert.match(find('#day-events').textContent, /No events/);

  find('[data-day="20"]').click();
  assert.equal(find('#day-details .briefing-text').textContent, '<img src=x onerror=alert(1)>');
  find('[data-day="19"]').click();
  assert.equal(find('#day-details .briefing').hidden, true);

  card.setConfig({calendars:['calendar.family'], default_view:'month_details'});
  assert.equal(find('#day-details .briefing').hidden, true);
});

test('timed overlaps appear independently of AI and exclude adjoining and all-day events', async t => {
  const timed = (summary, start, end) => ({
    summary, start:{dateTime:`2026-11-20T${start}:00-06:00`},
    end:{dateTime:`2026-11-20T${end}:00-06:00`}
  });
  const {find} = setup(t, {calendars:['calendar.family'], default_view:'month_details'}, {
    async callApi() {
      return [timed('Appointment', '08:00', '09:00'), timed('Practice','08:30','09:30'),
        timed('Shopping','09:30','10:00'),
        {summary:'Holiday',start:{date:'2026-11-20'},end:{date:'2026-11-21'}}];
    }
  });
  await tick();
  assert.equal(find('#day-details .briefing').hidden, true);
  assert.equal(find('#day-details .overlaps li').textContent, 'Appointment overlaps Practice');
  assert.equal(find('#day-details .overlaps ul').children.length, 1);
});

test('integration settings enable briefings without card YAML or package entities', async t => {
  const requests = [];
  let briefingStatus;
  let unsubscribed = false;
  const {card, find, hass} = setup(t, {calendars:['calendar.family','calendar.school'], default_view:'month_details'}, {
    locale:{language:'en-US', time_format:'language'},
    connection:{async subscribeMessage(callback, request) {
      assert.equal(request.type, 'family_hub/briefing/subscribe');
      briefingStatus = callback;
      return () => { unsubscribed = true; };
    }},
    async callWS(request) {
      if (request.type === 'family_hub/assistant/status') return {visible:false};
      if (request.type === 'family_hub/mealie_read') return null;
      requests.push(request);
      return {status:'ok', day:request.day, text:'A sample briefing.', calendars:['calendar.family'], generated_at:'2026-11-21T02:00:00Z'};
    }
  });
  await tick();
  const section = find('#day-details .briefing');
  const button = section.querySelector('button');
  assert.equal(section.hidden, true);
  briefingStatus({mode:'ready', revision:'first', calendars:['calendar.family']});
  assert.doesNotMatch(section.textContent, /Briefing calendars:|Manage calendar scope/);
  assert.match(section.querySelector('.briefing-scope').textContent, /outside the briefing scope/);
  assert.equal(section.hidden, false);
  assert.equal(button.disabled, false);
  button.click();
  await tick();
  assert.equal(requests[0].type, 'family_hub/briefing/generate');
  assert.equal(requests[0].day, '2026-11-20');
  assert.match(section.textContent, /A sample briefing/);
  assert.equal(section.querySelector('.briefing-sources summary').title,'Family');
  const timestamp = section.querySelector('time');
  assert.equal(timestamp.dateTime, '2026-11-21T02:00:00Z');
  assert.equal(timestamp.textContent, 'Generated 11/20/26, 8:00 PM');
  card.hass = {...hass, locale:{language:'en-GB', time_format:'language'}};
  assert.equal(timestamp.textContent, 'Generated 20/11/2026, 20:00');
  card.hass = {...hass, locale:{language:'en-US', time_format:'24'}};
  assert.equal(timestamp.textContent, 'Generated 11/20/26, 20:00');
  card.hass = {...hass, locale:{language:'en', time_format:'language'},
    config:{...hass.config, country:'GB'}};
  assert.equal(timestamp.textContent, 'Generated 20/11/2026, 20:00');
  assert.equal(timestamp.dateTime, '2026-11-21T02:00:00Z');

  briefingStatus({mode:'ready', revision:'second'});
  assert.doesNotMatch(section.textContent, /A sample briefing/);
  briefingStatus({mode:'disabled'});
  assert.equal(section.hidden, true);
  card.remove();
  await tick();
  assert.equal(unsubscribed, true);
});

test('Cached briefing dots describe generated sources independently of current scope and filters', async t => {
  let publish;
  const {find,root,window} = setup(t, {calendars:['calendar.family','calendar.school'],
    calendar_colors:{'calendar.family':'#abcdef','calendar.school':'#abcdef'},default_view:'month_details'}, {
    connection:{async subscribeMessage(callback) { publish = callback; return () => {}; }}
  });
  await tick();
  const briefing = {text:'Saved summary',generated_at:'2026-11-21T02:00:00Z',
    calendars:['calendar.family','calendar.school','calendar.extra','calendar.family']};
  const status = {mode:'ready',revision:'one',calendars:['calendar.school'],briefing};
  publish(status);
  const panel = find('#day-details .briefing-sources');
  const dots = () => [...panel.querySelectorAll('summary .briefing-dot')];
  assert.deepEqual(dots().map(dot => dot.style.getPropertyValue('--source-color')),['#abcdef','#abcdef','#808080']);
  assert.equal(panel.open,false);
  assert.equal(panel.querySelector('summary').title,'Family, School, calendar.extra');
  panel.querySelector('summary').click();
  assert.ok(panel.open);
  assert.equal(panel.querySelectorAll('li').length,3);
  find('#calendar-legend button').click();
  assert.equal(dots().length,3);
  assert.ok(find('#day-details .briefing-scope').hidden);
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  find('#week-view').click();
  find('[data-week-day="4"]').click();
  assert.equal(root.querySelectorAll('#week-day-details summary .briefing-dot').length,3);
  publish({...status,briefing:{...briefing,calendars:undefined}});
  assert.equal(find('#week-day-details .briefing-sources').hidden,true);
  assert.equal(find('#week-day-details .briefing-text').textContent,'Saved summary');
});

test('Regional settings format the HA day independently of the browser and preserve ISO transport', async t => {
  for (const [date_format,time_format,expected] of [
    ['MM/DD/YYYY','12','12/19/2026, 9:45 AM'],
    ['DD/MM/YYYY','24','19/12/2026, 09:45'],
    ['YYYY-MM-DD','24','2026-12-19, 09:45']
  ]) {
    const {card,find,window,calls} = setup(t, {calendars:['calendar.family'],date_format,time_format,
      default_view:'month_details',daily_briefing:true}, {locale:{language:'en-US',time_format:time_format === '12' ? '24' : '12'}});
    await tick();
    const stamp = window.eval('displayTimestamp');
    assert.equal(stamp(card,new Date('2026-12-19T15:45:00Z'),'America/Chicago'),expected);
    const local = stamp(card,new Date('2026-11-21T02:00:00Z'),'America/Chicago');
    assert.match(local,/11\/20\/2026|20\/11\/2026|2026-11-20/);
    assert.match(find('#day-events').textContent,time_format === '12' ? /8:00 PM/ : /20:00/);
    assert.match(decodeURIComponent(calls[0]),/2026-11-01T05:00:00.000Z/);
    find('#week-view').click();
    assert.match(find('#week-title').textContent,/11\/16\/2026|16\/11\/2026|2026-11-16/);
    assert.match(find('.week-range').textContent,time_format === '12' ? /9:00\sPM/ : /21:00/);
  }
});

test('calendar appearance is optional, independent and safe to reconfigure', async t => {
  const config = {
    type:'custom:family-hub-live', calendars:['calendar.family','calendar.school'],
    calendar_colors:{'calendar.family':'#a43560'}, default_view:'month_details',
    actions:['light.office'], widgets:['light.office']
  };
  const {card, find} = setup(t, config);
  await tick();
  assert.equal(find('.calendar-surround'), null);
  assert.equal(find('.calendar').parentElement.id, 'layout');

  for (const [frame, seasonal_accent] of [
    ['retro_tv','off'], ['off','christmas_retro'], ['retro_tv','christmas_retro']
  ]) {
    card.setConfig({...config, appearance:{frame, seasonal_accent}});
    await tick();
    const surround = find('.calendar-surround');
    assert.equal(surround.dataset.frame, frame);
    assert.equal(surround.dataset.seasonalAccent, seasonal_accent);
    assert.equal(surround.querySelectorAll('.tv-antenna').length, frame === 'off' ? 0 : 1);
    assert.equal(surround.querySelectorAll('.christmas-holly').length, seasonal_accent === 'off' ? 0 : 2);
    assert.ok([...surround.querySelectorAll('svg')].every(svg => svg.getAttribute('aria-hidden') === 'true'));
    assert.equal(find('.calendar').parentElement, surround);
    assert.equal(find('#widget-panel').parentElement.id, 'layout');
    assert.ok(find('#quick-controls .quick-control'));
    assert.match(find('#day-events').textContent, /Evening walk/);
    assert.equal(find('#month-grid [style*="#a43560"]').style.getPropertyValue('--event-color'), '#a43560');
    find('#week-view').click();
    assert.equal(find('#week').hidden, false);
    find('#next-week').click();
    await tick();
    find('#month-view').click();
    assert.equal(find('#month').hidden, false);
  }

  card.setConfig({...config, appearance:{frame:'constructor', seasonal_accent:'christmas_retro'}});
  assert.equal(find('.calendar-surround').dataset.frame, 'off');
  assert.match(find('#config-status').textContent, /appearance\.frame/);
  card.setConfig({...config, appearance:['retro_tv']});
  assert.equal(find('.calendar-surround'), null);
  assert.match(find('#config-status').textContent, /appearance must be a mapping/);
  card.setConfig({...config, appearance:{frame:false, seasonal_accent:'off'}});
  assert.equal(find('.calendar-surround'), null);
  assert.equal(find('#config-status').hidden, true);
});

test('visual editor changes one appearance setting and preserves the other card options', t => {
  const {card, hass} = setup(t, {});
  const editor = card.constructor.getConfigElement();
  const config = {appearance:{frame:'retro_tv', seasonal_accent:'christmas_retro'}, daily_briefing:true};
  editor.setConfig(config);
  editor.hass = hass;
  const [frame, accent, layout] = [...editor.querySelectorAll('fieldset')].find(
    fieldset => fieldset.querySelector('legend').textContent === 'Calendar appearance'
  ).querySelectorAll('select');
  assert.equal(frame.value, 'retro_tv');
  assert.equal(accent.value, 'christmas_retro');
  let saved;
  editor.addEventListener('config-changed', event => { saved = event.detail.config; });
  assert.equal(layout.value, 'standard');
  layout.value = 'adaptive';
  layout.onchange();
  assert.equal(saved.appearance.month_view_layout, 'adaptive');
  editor.setConfig(saved);
  assert.equal(editor.querySelector('option[value="adaptive"]').parentElement.value, 'adaptive');
  frame.value = 'off';
  frame.onchange();
  assert.equal(saved.appearance.frame, 'off');
  assert.equal(saved.appearance.seasonal_accent, 'christmas_retro');
  assert.equal(saved.daily_briefing, true);
});

test('Assistant reviews a text-only proposal and confirms just its ID once', async t => {
  const requests = [];
  let resolveSave;
  let calendarEvents = [];
  let calendarReads = 0;
  const event = {summary:'<img src=x>', start_date_time:'2026-11-27T18:00:00-06:00',
    end_date_time:'2026-11-27T20:00:00-06:00', description:'Bring water'};
  const {find, window} = setup(t, {calendars:['calendar.family'], default_view:'month_details'}, {
    async callApi() {
      calendarReads++;
      return calendarEvents;
    },
    async callWS(message) {
      switch (message.type) {
        case 'family_hub/assistant/status':
          return {visible:true, configured:true, calendars:{'calendar.family':'Family'}};
        case 'family_hub/assistant/propose':
          requests.push(message);
          return {
            status:'proposal', id:'test-id', calendar:'Family', timezone:'America/Chicago',
            default_minutes:null, event,
          };
        case 'family_hub/assistant/confirm':
          requests.push(message);
          return new Promise(resolve => { resolveSave = resolve; });
        default:
          throw new Error(message.type);
      }
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  await tick();
  assert.equal(find('#assistant-open').hidden, false);
  find('#assistant-open').click();
  find('#assistant-request').value = 'Practice Friday at 6 PM for two hours';
  find('#assistant-propose').click();
  await tick();
  assert.equal(requests.length, 1);
  const preview = find('#assistant-preview');
  assert.equal(preview.querySelector('img'), null);
  assert.match(preview.textContent, /<img src=x>[\s\S]*Family[\s\S]*120 minutes[\s\S]*Bring water/);
  find('#assistant-confirm').click();
  find('#assistant-confirm').click();
  assert.deepEqual(JSON.parse(JSON.stringify(requests[1])), {
    type:'family_hub/assistant/confirm', proposal_id:'test-id',
  });
  assert.equal(requests.length, 2);
  const readsBeforeConfirmation = calendarReads;
  const timers = new Map();
  window.setTimeout = (callback, delay) => {
    const id = timers.size + 1;
    timers.set(id, {callback, delay});
    return id;
  };
  window.clearTimeout = id => timers.delete(id);
  resolveSave({status:'created', calendar_id:'calendar.family', event});
  await tick();
  assert.equal(find('#assistant-dialog').open, false);
  assert.equal(find('#assistant-notice').textContent, 'Event created.');
  assert.ok(calendarReads > readsBeforeConfirmation);
  find('[data-day="27"]').click();
  assert.match(find('#day-events').textContent, /<img src=x>/);
  assert.equal(find('#day-events').querySelector('img'), null);

  const retry = [...timers.values()].find(timer => timer.delay === 2000);
  assert.ok(retry);
  calendarEvents = [{summary:event.summary, description:event.description,
    start:{dateTime:'2026-11-28T00:00:00Z'}, end:{dateTime:'2026-11-28T02:00:00Z'}}];
  window.Date.now = () => Date.parse('2026-11-21T02:00:02Z');
  retry.callback();
  await tick();
  assert.equal(find('#day-events').textContent.split(event.summary).length - 1, 1);
  assert.ok(![...timers.values()].some(timer => timer.delay === 3000));
  assert.equal(requests.length, 2);
});

const thermostatId = 'climate.smart_thermostat_250721009116476012';
const switchId = 'switch.living_room';

function setupThermostat(t, callService) {
  const {card, root, hass} = setup(t, {
    actions:[switchId, thermostatId],
    action_appearance:{[thermostatId]:{name:'Thermostat'}}
  }, {callService});
  const attributes = {
    friendly_name:'Wall Thermostat', current_temperature:19.5, temperature:20,
    min_temp:18, max_temp:21, target_temp_step:0.5, temperature_unit:'°C',
    supported_features:3, hvac_modes:['heat','cool','heat_cool','off','auto']
  };
  function publish(state, overrides = {}) {
    card.hass = {...hass, states:{...hass.states,
      [switchId]:{state:'off', attributes:{friendly_name:'Living room'}},
      [thermostatId]:{state, attributes:{...attributes, ...overrides}}
    }};
  }
  publish('heat');
  const tile = root.querySelector('.quick-climate');
  const buttons = key => [...tile.querySelectorAll('.quick-climate-setpoint')][key].querySelectorAll('button');
  return {card, tile, buttons, publish, toggle:root.querySelector('button.quick-control')};
}

test('collapsed previews follow configured actions and only expand the ribbon', async t => {
  const services = [];
  const details = [];
  const {card, root, find, hass} = setup(t, {
    actions:['light.office', thermostatId, switchId],
    ribbon_default:'collapsed',
    action_appearance:{[thermostatId]:{name:'Thermostat', icon:'mdi:thermometer'}}
  }, {callService:async (...args) => services.push(args)});
  card.addEventListener('hass-more-info', event => details.push(event.detail.entityId));
  const toggle = find('#quick-toggle');
  const previews = find('#quick-previews');
  const controls = find('#quick-controls');
  const buttons = [...previews.querySelectorAll('button')];
  assert.deepEqual(buttons.map(button => button.textContent), ['Office', 'Thermostat', switchId]);
  assert.equal(buttons[1].querySelector('ha-icon').icon, 'mdi:thermometer');
  assert.equal(buttons[2].querySelector('ha-icon').icon, 'mdi:toggle-switch');
  card.hass = {...hass, states:{...hass.states, [switchId]:{
    state:'unavailable', attributes:{friendly_name:'Living Room'}
  }}};
  assert.deepEqual(buttons.map(button => button.textContent), ['Office', 'Thermostat', 'Living Room']);
  assert.equal(controls.hidden, true);
  toggle.parentElement.click();
  assert.equal(controls.hidden, false);
  assert.equal(root.activeElement, toggle);
  assert.deepEqual(services, []);
  assert.deepEqual(details, []);
  toggle.click();
  for (const button of buttons) {
    assert.equal(previews.hidden, false);
    assert.equal(button.getAttribute('aria-controls'), controls.id);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(button.getAttribute('aria-label'), 'Expand Quick Actions: ' + button.textContent);
    button.click();
    assert.equal(previews.hidden, true);
    assert.equal(controls.hidden, false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(root.activeElement, toggle);
    assert.deepEqual(services, []);
    assert.deepEqual(details, []);
    toggle.click();
  }
  buttons[0].click();
  controls.querySelector('button.quick-control').click();
  await tick();
  assert.equal(services.length, 1);
  assert.equal(services[0][0], 'light');
  assert.equal(services[0][1], 'toggle');
});

test('thermostat displays reported values, applies its step and limits, and preserves switch toggles', async t => {
  const requests = [];
  let finish;
  const {buttons, tile, toggle, publish} = setupThermostat(t, (...args) => {
    requests.push(JSON.parse(JSON.stringify(args)));
    if (args[0] === 'climate') return new Promise(resolve => { finish = resolve; });
  });
  const [decrease, increase] = buttons(0);
  assert.equal(tile.getAttribute('aria-label'), 'Thermostat');
  assert.match(tile.textContent, /Indoor 19.5°C.*Target20°C/);
  assert.equal(increase.getAttribute('aria-label'), 'Increase Thermostat target');
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  toggle.click();
  increase.click();
  assert.equal(decrease.disabled, true);
  assert.equal(increase.disabled, true);
  increase.click();
  assert.deepEqual(requests, [
    ['switch','toggle',{entity_id:switchId}],
    ['climate','set_temperature',{entity_id:thermostatId, temperature:20.5}]
  ]);
  finish();
  await tick();
  assert.match(tile.textContent, /Target20°C/);
  publish('heat', {temperature:21, current_temperature:20});
  assert.match(tile.textContent, /Indoor 20°C.*Target21°C/);
  assert.equal(increase.disabled, true);
  assert.equal(decrease.disabled, false);
  publish('heat', {temperature:18});
  assert.equal(decrease.disabled, true);
});

test('the thermostat heading opens HA details independently of its stepper', async t => {
  const details = [];
  const requests = [];
  const {card, tile, buttons} = setupThermostat(t, (...args) => requests.push(args));
  card.addEventListener('hass-more-info', event => details.push(event.detail.entityId));
  const heading = tile.querySelector('.quick-climate-heading');
  assert.equal(heading.getAttribute('aria-label'), 'Open Thermostat details. Indoor 19.5°C');
  heading.click();
  assert.deepEqual(details, [thermostatId]);
  assert.equal(requests.length, 0);
  buttons(0)[1].click();
  await tick();
  assert.equal(requests.length, 1);
  assert.deepEqual(details, [thermostatId]);
});

test('thermostat supports range mode, read-only modes, missing features, and service failures', async t => {
  const requests = [];
  const {buttons, tile, publish} = setupThermostat(t, async (...args) => {
    requests.push(JSON.parse(JSON.stringify(args)));
    if (requests.length === 1) throw new Error('Service unavailable');
  });
  for (const mode of ['off','auto','unavailable','unknown']) {
    publish(mode, {temperature:null});
    assert.equal(buttons(0)[1].disabled, true, mode);
  }
  assert.match(tile.textContent, /Unavailable/);
  publish('cool', {hvac_modes:['heat']});
  assert.equal(buttons(0)[1].disabled, true);
  publish('cool', {supported_features:2});
  assert.equal(buttons(0)[1].disabled, true);
  publish('cool', {temperature:null});
  assert.equal(buttons(0)[1].disabled, true);
  publish('heat_cool', {target_temp_low:19, target_temp_high:20, temperature_unit:undefined});
  assert.match(tile.textContent, /Low target19°F.*High target20°F/);
  const increaseLow = buttons(1)[1];
  increaseLow.click();
  await tick();
  const status = tile.querySelector('[role=status]');
  assert.equal(status.textContent, 'Could not set the temperature.');
  assert.equal(status.hidden, false);
  assert.equal(increaseLow.disabled, false);
  increaseLow.click();
  await tick();
  assert.equal(status.hidden, true);
  assert.deepEqual(requests, Array.from({length:2}, () =>
    ['climate','set_temperature',{entity_id:thermostatId, target_temp_low:19.5, target_temp_high:20}]
  ));
  publish('heat_cool', {target_temp_low:19.5, target_temp_high:20});
  assert.equal(increaseLow.disabled, true);
  assert.equal(buttons(2)[0].disabled, true);
});

test('the Quick Actions editor offers climate entities alongside switches', t => {
  const {window, hass} = setup(t, {actions:[switchId]});
  const editor = window.customElements.get('family-hub-live').getConfigElement();
  editor.setConfig({actions:[switchId]});
  editor.hass = {...hass, states:{...hass.states,
    [switchId]:{attributes:{friendly_name:'Living room'}},
    [thermostatId]:{attributes:{friendly_name:'Thermostat'}}
  }};
  const picker = editor.querySelector('[aria-label="Choose quick actions entity"]');
  assert.ok([...picker.options].some(option => option.value === thermostatId));
  assert.ok(![...picker.options].some(option => option.value === switchId));
  let config;
  editor.addEventListener('config-changed', event => { config = event.detail.config; });
  picker.value = thermostatId;
  picker.dispatchEvent(new window.Event('change'));
  picker.nextElementSibling.click();
  assert.deepEqual(Array.from(config.actions), [switchId, thermostatId]);
});

test('pins, visibility and briefing scope remain independent as calendars are edited', async t => {
  const family = 'calendar.family';
  const school = 'calendar.school';
  const config = {calendars:[family, school], pinned_calendars:[family], daily_briefing:true, default_view:'week'};
  const {window, card, find, hass, calls} = setup(t, config);
  await tick();
  const callsBefore = calls.length;
  const familyButton = find('#calendar-legend li:not([hidden]) .legend-label').parentElement;
  familyButton.click();
  assert.doesNotMatch(find('#week-days').textContent, /Evening walk/);
  assert.match(find('#week-days').textContent, /Library day/);
  assert.equal(calls.length, callsBefore);
  assert.equal(card.config.daily_briefing, true);

  const editor = window.document.createElement('family-hub-live-editor');
  editor.hass = hass;
  editor.setConfig(config);
  window.document.body.append(editor);
  let saved = config;
  editor.addEventListener('config-changed', ({detail}) => {
    saved = detail.config;
    editor.setConfig(saved);
    card.setConfig(saved);
  });
  editor.querySelector('[aria-label="Pin Family to legend"]').click();
  await tick();
  assert.deepEqual([...saved.pinned_calendars], []);
  assert.equal(saved.daily_briefing, true);
  assert.equal(find('#other-calendars-button').textContent, 'Other (1/2)');
  assert.doesNotMatch(find('#week-days').textContent, /Evening walk/);

  editor.querySelector('[aria-label="Remove Family"]').click();
  await tick();
  assert.deepEqual([...saved.calendars], [school]);
  assert.equal(find('#other-calendars-button').textContent, 'Other (1/1)');
  const picker = editor.querySelector('[aria-label="Choose calendars entity"]');
  picker.value = family;
  picker.dispatchEvent(new window.Event('change'));
  picker.nextElementSibling.click();
  await tick();
  assert.deepEqual([...saved.calendars], [school, family]);
  assert.deepEqual([...saved.pinned_calendars], []);
  assert.equal(find('#other-calendars-button').textContent, 'Other (2/2)');
  assert.match(find('#week-days').textContent, /Evening walk/);

  card.setConfig({...saved, show_legend:false});
  await tick();
  assert.equal(find('#calendar-legend').hidden, true);
  assert.match(find('#week-days').textContent, /Evening walk/);
  assert.match(find('#week-days').textContent, /Library day/);
});

test('Profiles ribbon uses server state and submits a shared chore occurrence in one tap', async t => {
  const requests = [];
  const child = {id:'profile-k',name:'Alex',role:'child',avatar:'girl',color:'#9acdf5',enabled:true,coins:40};
  const chore = {id:'dishes',title:'Unload dishwasher',coins:15,icon:'mdi:dishwasher',expectation:'Empty the rack',open:true,occurrence:2};
  const state = {profiles:[child],chores:[chore],history:{},catalog:[{id:'game',title:'Game time',cost_stars:60}],requests:[],parent:false};
  const {window, find} = setup(t, {profiles:true, calendars:['calendar.family']}, {
    user:{id:'kiosk'},
    async callWS(message) {
      requests.push(JSON.parse(JSON.stringify(message)));
      if (message.op === 'submit') {
        chore.open = false;
        chore.last = {at:'2026-11-21T02:00:00Z',status:'pending',name:'Alex',profile_id:child.id,coins:15};
      }
      return structuredClone(state);
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  assert.equal(find('#profiles').nextElementSibling.id, 'quick-actions');
  find('#profiles-toggle').click();
  assert.equal(find('#profile-buttons').hidden, true);
  assert.equal(find('#quick-toggle').getAttribute('aria-expanded'), 'true');
  find('#profiles-toggle').click();
  assert.equal(find('[data-action=settings]'), null);
  find('[data-action=profile]').click();
  await tick();
  find('[data-action=submit]').click();
  await tick();
  assert.deepEqual(requests.at(-1).data, {profile_id:'profile-k',item_id:'dishes',occurrence:2});
  assert.match(find('#profile-body').textContent, /Pending approval/);
  assert.equal(find('[data-action=submit]'), null);
  find('[data-key=rewards]').click();
  await tick();
  assert.match(find('#profile-body').textContent, /20 more coins to go/);
});

test('Chore cards use selected-profile availability independently of claim history', async t => {
  const profiles = [
    {id:'kendall',name:'Kendall',role:'child',avatar:'girl',color:'#9acdf5',enabled:true,coins:1},
    {id:'kamryn',name:'Kamryn',role:'child',avatar:'girl',color:'#f1c1e5',enabled:true,coins:1},
  ];
  const base = {coins:1,icon:'mdi:checkbox-marked-outline',occurrence:0};
  const approved = {profile_id:'kendall',status:'approved',at:'2026-11-21T02:00:00Z',awarded_coins:1};
  const available = {status:'available'};
  const repeatable = {...base,id:'laundry',title:'Laundry',claim_mode:'repeatable',claims:[approved],
    availability:{kendall:available,kamryn:{status:'pending'}}};
  const individual = {...base,id:'bed',title:'Make bed',claim_mode:'individual',claims:[approved],
    availability:{kendall:{status:'approved',next_at:'2026-11-22T00:00:00-06:00'},kamryn:available}};
  const shared = {...base,id:'pet',title:'Feed pet',claim_mode:'shared',claims:[approved],
    availability:{kendall:{status:'approved'},kamryn:{status:'household_done'}}};
  const requests = [];
  const state = {profiles,chores:[repeatable,individual,shared],history:{},catalog:[],requests:[],parent:false};
  const {find,window} = setup(t,{profiles:true},{
    user:{id:'kiosk'},
    async callWS(message) {
      if (message.op === 'submit') {
        requests.push(JSON.parse(JSON.stringify(message.data)));
        repeatable.availability.kendall = {status:'pending'};
      }
      return structuredClone(state);
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  find('[data-action=profile][data-key=kendall]').click();
  await tick();
  assert.equal(find('.chore-quest header .profile-coins').textContent,'1 coin available');
  assert.ok(find('[data-action=submit][data-key=laundry]'));
  assert.equal(find('[data-action=submit][data-key=bed]'), null);
  assert.match(find('#profile-body').textContent,/Next scheduled reset/);
  assert.match(find('#profile-body').textContent,/Available again/);
  assert.match(find('#profile-body').textContent,/Last completed/);
  assert.match(find('#profile-body').textContent,/\+1 coin\b(?!s)/);
  assert.ok([...find('#profile-body').querySelectorAll('summary')].some(el => el.textContent === 'Completion history'));
  find('[data-action=submit][data-key=laundry]').click();
  await tick();
  assert.equal(find('[data-action=submit][data-key=laundry]'), null);
  assert.equal(requests[0].profile_id,'kendall');
  assert.match(requests[0].request_id,/^[a-f0-9]{32}$/);
  find('[data-action=profile][data-key=kamryn]').click();
  await tick();
  assert.ok(find('[data-action=submit][data-key=bed]'));
  assert.equal(find('[data-action=submit][data-key=laundry]'), null);
  assert.match(find('#profile-body').textContent,/Completed by another household member/);
});

test('Approve all confirms and sends each pending claim ID', async t => {
  const claims = ['Kendall','Kamryn'].map(name => ({id:`laundry:${name}`,profile_id:name,name,title:'Laundry',
    status:'pending',coins:4,at:'2026-11-21T02:00:00Z'}));
  const chore = {id:'laundry',title:'Laundry',coins:4,claims,occurrence:3};
  const state = {profiles:[],chores:[chore],history:{},catalog:[],requests:[],parent:true};
  const requests = [];
  const {window,find} = setup(t,{profiles:true},{
    user:{id:'admin',is_admin:true},
    async callWS(message) {
      if (message.type === 'family_hub/list_users') return {users:[]};
      if (message.type === 'family_hub/dashboard_tasks/kiosk_users') return {users:[]};
      if (message.op) requests.push(JSON.parse(JSON.stringify(message.data)));
      if (message.op === 'review_claims') {
        claims.forEach(claim => { claim.status = 'approved'; });
        chore.can_reset = true;
      }
      if (message.op === 'reopen') chore.can_reset = false;
      return structuredClone(state);
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  find('[data-action=settings]').click();
  await tick();
  assert.match(find('[data-claim-approvals]').textContent,/Kendall · Laundry/);
  assert.match(find('[data-claim-approvals]').textContent,/Kamryn · Laundry/);
  window.confirm = () => false;
  find('[data-action=approve-all-claims]').click();
  await tick();
  assert.equal(requests.length,0);
  window.confirm = () => true;
  find('[data-action=approve-all-claims]').click();
  await tick();
  assert.deepEqual(requests,[{claim_ids:['laundry:Kendall','laundry:Kamryn'],decision:'approve'}]);
  find('[data-claim-approvals] [data-action=reopen]').click();
  await tick();
  assert.deepEqual(requests[1],{item_id:'laundry',occurrence:3});
  assert.equal(find('[data-claim-approvals] [data-action=reopen]'),null);
});

test('Profile forms show role-specific fields and keep advanced options out of the main form', async t => {
  const profiles = [
    {id:'alex',name:'Alex',role:'child',avatar:'girl',color:'#9acdf5',enabled:true,coins:5},
  ];
  const state = {profiles,chores:[],history:{},catalog:[],requests:[],parent:true};
  const saves = [];
  const {window,find} = setup(t,{profiles:true},{
    user:{id:'admin',is_admin:true},
    async callWS(message) {
      if (message.type === 'family_hub/list_users') return {users:[{id:'linked',name:'Linked account'}]};
      if (message.type === 'family_hub/dashboard_tasks/kiosk_users') return {users:[]};
      if (message.op === 'save_profile') {
        const data = JSON.parse(JSON.stringify(message.data));
        saves.push(data);
        if (data.profile_id) Object.assign(profiles[0],data);
      }
      return structuredClone(state);
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  find('[data-action=settings]').click();
  await tick();
  const create = find('[data-disclosure="new-profile"] form');
  create.closest('details').open = true;
  assert.equal(create.elements.role.value,'parent');
  assert.equal(create.querySelector('[data-adult-fields]').hidden,false);
  assert.equal(create.querySelector('details').open,false);
  assert.equal(create.querySelector('[data-pet-fields]').hidden,true);
  const setRole = role => {
    create.elements.role.value = role;
    create.elements.role.dispatchEvent(new window.Event('change',{bubbles:true}));
  };
  setRole('child');
  assert.equal(create.querySelector('[data-adult-fields]').hidden,true);
  assert.equal(create.querySelector('[data-human-fields]').hidden,false);
  setRole('pet');
  assert.equal(create.querySelector('[data-human-fields]').hidden,true);
  assert.equal(create.querySelector('[data-pet-fields]').hidden,false);
  create.elements.name.value = 'Scout';
  create.elements.species.value = 'dog';
  create.elements.pet_avatar.value = 'dog';
  create.querySelector('details').open = true;
  create.elements.ha_user_id.value = 'linked';
  create.requestSubmit();
  await tick();
  assert.deepEqual(saves[0],{name:'Scout',role:'pet',species:'dog',color:'#9acdf5',
    avatar:'dog',ha_user_id:'linked',enabled:true});

  const entry = () => find('[data-disclosure="profile:alex"]');
  entry().open = true;
  const form = entry().querySelector('form');
  assert.equal(entry().querySelector('[data-disclosure="profile-coins:alex"]').open,false);
  form.querySelector('details').open = true;
  form.elements.name.value = 'Alexandra';
  form.elements.archived.checked = true;
  form.requestSubmit();
  await tick();
  assert.equal(saves[1].enabled,false);
  assert.equal(saves[1].role,'child');
  assert.equal(entry().open,true);
  assert.match(entry().firstElementChild.textContent,/Alexandra.*Archived/s);
});

test('integration calendars supply display order, names and colors while YAML can override them', async t => {
  const {card, root, calls} = setup(t, {}, {
    calendarSettings:true,
    async callWS({type}) {
      if (type === 'family_hub/calendar_settings') return [
        {entity:'calendar.school', name:'School & sports', color:'#123abc', display:true},
        {entity:'calendar.family', name:'Household', color:'#234abc', display:true},
        {entity:'calendar.hidden', name:'Hidden', display:false},
      ];
      return null;
    }
  });
  await tick();
  const labels = () => [...root.querySelectorAll('.legend-label')].map(node => node.textContent);
  assert.deepEqual(labels(), ['School & sports','Household']);
  assert.equal(root.querySelector('.legend-label').parentNode.style.getPropertyValue('--event-color'), '#123abc');
  assert.ok(calls.some(path => decodeURIComponent(path).startsWith('calendars/calendar.school?')));
  assert.ok(!calls.some(path => decodeURIComponent(path).startsWith('calendars/calendar.hidden?')));
  card.setConfig({calendars:['calendar.family'], calendar_names:{'calendar.family':'On this dashboard'},
    calendar_colors:{'calendar.family':'#345abc'}});
  await tick();
  assert.deepEqual(labels(), ['On this dashboard']);
  assert.equal(root.querySelector('.legend-label').parentNode.style.getPropertyValue('--event-color'), '#345abc');
  card.setConfig({calendars:[]});
  assert.deepEqual(labels(), []);
});

test('Quick Action names and icons save per entity and appear in both ribbon states', t => {
  const id = 'switch.porch';
  const config = {actions:[id], action_appearance:{[id]:{on_color:'#123456'}}};
  const {window, card, find, hass} = setup(t, config);
  hass.states[id] = {state:'on',attributes:{friendly_name:'TP-Link Smart Plug Porch Hanging Lights'}};
  card.hass = hass;
  const editor = window.customElements.get('family-hub-live').getConfigElement();
  editor.setConfig(config);
  editor.hass = hass;
  let saved;
  editor.addEventListener('config-changed', event => { saved = event.detail.config; });
  const edit = (labelText, value) => {
    const label = [...editor.querySelectorAll('label')].find(node => node.textContent.trim() === labelText);
    const input = label.querySelector('input');
    input.value = value;
    input.dispatchEvent(new window.Event('change'));
    editor.setConfig(saved);
    card.setConfig(saved);
  };
  edit('Display name', '  Porch Lights  ');
  edit('Icon', 'mdi:string-lights');
  assert.equal(saved.action_appearance[id].on_color, '#123456');
  assert.equal(find('.quick-control > span').firstChild.textContent, 'Porch Lights');
  assert.equal(find('.quick-control ha-icon').icon, 'mdi:string-lights');
  find('#quick-toggle').click();
  assert.equal(find('.quick-preview').getAttribute('aria-label'), 'Expand Quick Actions: Porch Lights');
  assert.equal(find('.quick-preview ha-icon').icon, 'mdi:string-lights');
  edit('Display name', '   ');
  assert.equal(find('.quick-control > span').firstChild.textContent, hass.states[id].attributes.friendly_name);
  assert.equal(find('.quick-preview span').textContent, hass.states[id].attributes.friendly_name);
});

function voiceSetup(t, options = {}) {
  const frames = [], commands = [], tracks = [];
  let callback, processor, unsubscribed = 0;
  const socket = {readyState:1, send(frame) { frames.push(Array.from(frame)); }};
  const connection = {socket, async subscribeMessage(cb, command, opts) {
    if (command.type !== "assist_pipeline/run") return () => {};
    commands.push(JSON.parse(JSON.stringify(command)));
    assert.equal(opts.resubscribe, false);
    callback = cb;
    return () => { unsubscribed++; };
  }};
  const result = setup(t, {calendars:['calendar.family'], event_assistant_voice:true,
    ...(options.config ?? {})}, {connection, async callWS(message) {
    if (message.type === 'family_hub/assistant/status') return {visible:true, configured:true, dictate:options.allowed?.() ?? true, calendars:{'calendar.family':'Family'}};
    if (message.type === 'assist_pipeline/pipeline/list') return {pipelines:[
      {id:'local',name:'Local Whisper',stt_engine:'stt.whisper'}, {id:'text',name:'Text only'}]};
    throw new Error(message.type);
  }});
  const {window} = result;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false; this.dispatchEvent(new window.Event('close'));
  };
  Object.defineProperty(window, 'isSecureContext', {value:options.secure !== false});
  Object.defineProperty(window.navigator, 'mediaDevices', {value:{getUserMedia:options.getUserMedia ?? (async () => {
    const track = {stopped:false, stop() { this.stopped = true; }, addEventListener() {}};
    tracks.push(track);
    return {getTracks:() => [track]};
  })}});
  window.AudioContext = class {
    constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; }
    createMediaStreamSource() { return {connect(){},disconnect(){}}; }
    createScriptProcessor() { return processor = {connect(){},disconnect(){}}; }
    async resume() {}
    async close() { this.state = 'closed'; }
  };
  return {...result, frames, commands, tracks, event:e => callback(e),
    audio:samples => processor.onaudioprocess({inputBuffer:{getChannelData:() => samples}}),
    unsubscribed:() => unsubscribed};
}

test('voice dictation streams framed PCM, stops, appends and preserves manual review', async t => {
  const {find, frames, commands, tracks, event, audio, unsubscribed} = voiceSetup(t, {config:{event_assistant_pipeline:'local'}});
  await tick();
  find('#assistant-open').click();
  find('#assistant-request').value = 'Volleyball';
  find('#assistant-mic').click();
  await tick();
  assert.deepEqual(commands, [{type:'assist_pipeline/run',start_stage:'stt',end_stage:'stt',input:{sample_rate:16000},pipeline:'local'}]);
  audio([-1,0,1]);
  event({type:'run-start',data:{runner_data:{stt_binary_handler_id:7}}});
  assert.equal(frames.length,0);
  event({type:'stt-start'});
  assert.deepEqual(frames[0], [7,0,128,0,0,255,127]);
  assert.equal(find('#assistant-propose').disabled,true);
  find('#assistant-mic').click();
  assert.deepEqual(frames[1],[7]);
  assert.equal(tracks[0].stopped,true);
  assert.match(find('#assistant-voice-status').textContent,/Transcribing/);
  event({type:'stt-end',data:{stt_output:{text:'Thursday at six'}}});
  await tick();
  assert.equal(find('#assistant-request').value,'Volleyball Thursday at six');
  assert.equal(find('#assistant-propose').disabled,false);
  assert.equal(unsubscribed(),1);
  find('#assistant-mic').click();
  await tick();
  event({type:'run-start',data:{runner_data:{stt_binary_handler_id:8}}});
  event({type:'stt-start'});
  event({type:'stt-end',data:{stt_output:{text:'for 90 minutes'}}});
  assert.equal(find('#assistant-request').value,'Volleyball Thursday at six for 90 minutes');
  assert.equal(tracks[1].stopped,true);
});

test('voice cancel releases microphone and ignores late transcript; preferred pipeline is implicit', async t => {
  const {find, frames, commands, tracks, event, unsubscribed} = voiceSetup(t);
  await tick();
  find('#assistant-open').click();
  find('#assistant-mic').click();
  await tick();
  assert.equal('pipeline' in commands[0],false);
  event({type:'run-start',data:{runner_data:{stt_binary_handler_id:9}}});
  event({type:'stt-start'});
  find('#assistant-close').click();
  event({type:'stt-end',data:{stt_output:{text:'late result'}}});
  await tick();
  assert.deepEqual(frames,[[9]]);
  assert.equal(tracks[0].stopped,true);
  assert.equal(unsubscribed(),1);
  find('#assistant-open').click();
  assert.equal(find('#assistant-request').value,'');
});

test('disabled voice stays hidden and insecure contexts preserve typing', async t => {
  const disabled = voiceSetup(t,{config:{event_assistant_voice:false}});
  const insecure = voiceSetup(t,{secure:false});
  await tick();
  disabled.find('#assistant-open').click();
  assert.equal(disabled.find('#assistant-voice').hidden,true);
  insecure.find('#assistant-open').click();
  insecure.find('#assistant-request').value = 'Keep this';
  insecure.find('#assistant-mic').click();
  await tick();
  assert.match(insecure.find('#assistant-voice-status').textContent,/HTTPS/);
  assert.equal(insecure.find('#assistant-request').value,'Keep this');
  assert.equal(insecure.find('#assistant-propose').disabled,false);
  assert.equal(insecure.commands.length,0);
});

test('voice denied permission and STT errors recover without losing text', async t => {
  const denied = voiceSetup(t,{getUserMedia:async () => { throw Object.assign(new Error('denied'),{name:'NotAllowedError'}); }});
  const failed = voiceSetup(t);
  await tick();
  denied.find('#assistant-open').click();
  denied.find('#assistant-mic').click();
  await tick();
  assert.match(denied.find('#assistant-voice-status').textContent,/permission denied/);
  assert.equal(denied.find('#assistant-propose').disabled,false);
  failed.find('#assistant-open').click();
  failed.find('#assistant-request').value = 'Keep';
  failed.find('#assistant-mic').click();
  await tick();
  failed.event({type:'error',data:{message:'No STT provider'}});
  assert.equal(failed.find('#assistant-request').value,'Keep');
  assert.match(failed.find('#assistant-voice-status').textContent,/No STT provider/);
  assert.equal(failed.tracks[0].stopped,true);
});

test('voice editor offers preferred and STT pipelines only, preserves config', async t => {
  const {window,hass} = voiceSetup(t);
  const editor = window.document.createElement('family-hub-live-editor');
  editor.setConfig({type:'custom:family-hub-live', calendars:['calendar.family']});
  editor.hass = hass;
  await tick();
  const section = [...editor.querySelectorAll('fieldset')].find(e => e.querySelector('legend').textContent === 'Event Assistant');
  const picker = section.querySelector('select');
  assert.deepEqual([...picker.options].map(option=>option.value),['','local']);
  let saved;
  editor.addEventListener('config-changed',event => saved = event.detail.config);
  picker.value = 'local';
  picker.onchange();
  assert.equal(saved.event_assistant_pipeline,'local');
  assert.equal(saved.calendars[0],'calendar.family');
});

test('voice timeout restores typing and releases resources', async t => {
  const {window,find,tracks,event,frames} = voiceSetup(t);
  await tick();
  let timeout;
  const original = window.setTimeout.bind(window);
  window.setTimeout = (fn, delay) => {
    if (delay === 60000) timeout = fn;
    return original(fn, delay);
  };
  find('#assistant-open').click();
  find('#assistant-mic').click();
  await tick();
  event({type:'run-start',data:{runner_data:{stt_binary_handler_id:3}}});
  event({type:'stt-start'});
  timeout();
  assert.equal(tracks[0].stopped,true);
  assert.deepEqual(frames,[[3]]);
  assert.equal(find('#assistant-propose').disabled,false);
  assert.match(find('#assistant-voice-status').textContent,/timed out/);
});

test('automatically scoped calendar filters restore only on the same card position', async t => {
  const config = {
    calendars:['calendar.family','calendar.school'],
    pinned_calendars:['calendar.family','calendar.school'],
    remember_calendar_filters:true
  };
  const {window,card,hass} = setup(t,config);
  await tick();
  card.shadowRoot.querySelector('#calendar-legend button').click();
  assert.deepEqual([...card.hiddenCalendars],['calendar.family']);

  const mountCard = () => {
    const next = window.document.createElement('family-hub-live');
    next.setConfig(config);
    next.hass = hass;
    window.document.body.append(next);
    return next;
  };
  const other = mountCard();
  assert.equal(other.hiddenCalendars.size,0);
  assert.notEqual(other.calendarFilterKey,card.calendarFilterKey);

  other.remove();
  card.remove();
  const reloaded = mountCard();
  assert.deepEqual([...reloaded.hiddenCalendars],['calendar.family']);
  reloaded.setConfig({...config,calendars:['calendar.school']});
  reloaded.setConfig(config);
  assert.equal(reloaded.hiddenCalendars.size,0,'a removed calendar is not hidden if added back');
});

test('saved visibility waits for the integration calendar list rather than clearing it', async t => {
  let resolveSettings;
  const rows = ['calendar.family','calendar.school'].map(entity => ({entity,display:true}));
  const {window,card,hass} = setup(t,{calendars:rows.map(row => row.entity), remember_calendar_filters:true,
    calendar_filter_storage_id:'shared-list'}, {
    calendarSettings:true,
    callWS({type}) {
      if (type === 'family_hub/calendar_settings') return new Promise(resolve => { resolveSettings = resolve; });
      return Promise.resolve({});
    }
  });
  resolveSettings(rows);
  await tick();
  card.shadowRoot.querySelector('#calendar-legend button').click();
  assert.deepEqual([...card.hiddenCalendars],['calendar.school']);
  card.remove();

  const reloaded = window.document.createElement('family-hub-live');
  reloaded.setConfig({remember_calendar_filters:true,calendar_filter_storage_id:'shared-list'});
  reloaded.hass = hass;
  window.document.body.append(reloaded);
  assert.equal(reloaded.hiddenCalendars.size,0);
  resolveSettings([...rows,{entity:'calendar.new',display:true}]);
  await tick();
  assert.deepEqual([...reloaded.hiddenCalendars],['calendar.school'],'new calendars stay visible');
});

test('revoking dictation before capture leaves typed event creation usable', async t => {
  let allowed = true;
  const {find, tracks, commands} = voiceSetup(t, {allowed:() => allowed});
  await tick();
  find('#assistant-open').click();
  allowed = false;
  find('#assistant-mic').click();
  await tick();
  assert.equal(find('#assistant-voice').hidden, true);
  assert.equal(tracks.length, 0);
  assert.equal(commands.length, 0);
  assert.equal(find('#assistant-propose').disabled, false);
});

test('external HVAC transitions use only the live supported target and preserve range separation', async t => {
  const calls = [];
  const {buttons, publish, tile} = setupThermostat(t, async (_, service, data) => {
    assert.equal(service, 'set_temperature');
    calls.push(JSON.parse(JSON.stringify(data)));
  });
  for (const state of ['cool','heat','auto']) {
    publish(state, {hvac_modes:undefined, supported_features:1});
    for (const button of buttons(0)) {
      button.click();
      await tick();
    }
  }
  assert.deepEqual(calls, [19.5,20.5,19.5,20.5,19.5,20.5].map(temperature => ({entity_id:thermostatId,temperature})));
  const range = {target_temp_low:19,target_temp_high:20,min_temp_diff:1};
  publish('auto',range);
  assert.match(tile.textContent,/No adjustable target/);
  assert.ok(buttons(0)[0].disabled);
  publish('auto',{...range,temperature:null});
  assert.ok(buttons(1)[1].disabled && buttons(2)[0].disabled);
  buttons(2)[1].click();
  await tick();
  assert.deepEqual(calls.at(-1),{entity_id:thermostatId,target_temp_low:19,target_temp_high:20.5});
});

test('Reset All Chores confirms only approved manual chores without pending claims', async t => {
  const chores = [
    {id:'a',title:'A',claims:[],can_reset:true,occurrence:2},
    {id:'b',title:'B',claims:[{status:'pending',id:'b1',at:'2026-11-21'}],can_reset:true,occurrence:1}
  ];
  const requests = [];
  const {window,find} = setup(t,{profiles:true},{
    user:{id:'admin',is_admin:true},
    async callWS(message) {
      if (message.type.endsWith('users')) return {users:[]};
      if (message.op) {
        requests.push([message.op,JSON.parse(JSON.stringify(message.data))]);
        chores[0].can_reset = false;
      }
      return structuredClone({profiles:[],chores,history:{},catalog:[],requests:[],parent:true});
    }
  });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  await tick();
  find('[data-action=settings]').click();
  await tick();
  const reset = () => find('[data-action=reopen-all]');
  let prompt;
  window.confirm = message => { prompt = message; return false; };
  reset().click();
  await tick();
  assert.match(prompt,/Reset 1 approved manual chore.*pending approvals: 1/);
  assert.equal(requests.length,0);
  window.confirm = () => true;
  reset().click();
  await tick();
  assert.deepEqual(requests,[['reopen_all',{occurrences:[{item_id:'a',occurrence:2}]}]]);
  assert.equal(reset(),null);
  assert.ok(find('[data-action=reopen]'));
});

test('Week highlights the HA date at midnight and leaves browsed weeks unmarked', async t => {
  const {window,card,find} = setup(t,{default_view:'week'});
  await tick();
  const current = () => find('#week-days [aria-current=date] .day-heading');
  assert.equal(current().textContent,'Fri 20');
  let midnight;
  const original = window.setTimeout.bind(window);
  window.setTimeout = (fn,ms) => {
    if (ms === 4 * 3600000) midnight = fn;
    else return original(fn,ms);
  };
  await card.view.loadCalendar();
  window.Date.now = () => Date.parse('2026-11-21T06:00:00Z');
  await midnight();
  assert.equal(current().textContent,'Sat 21');
  find('#next-week').click();
  assert.equal(current(),null);
  find('#previous-week').click();
  assert.equal(current().textContent,'Sat 21');
  find('#previous-week').click();
  assert.equal(current(),null);
});

test('precipitation converts HA units, preserves temperature bars and distinguishes missing and dry forecasts', async t => {
  const {card,hass,find,callbacks,window} = setup(t,{weather_entity:'weather.home',default_view:'week'});
  await tick();
  const setUnits = (source,target) => {
    card.hass = {...hass,config:{...hass.config,unit_system:{temperature:'°F',accumulated_precipitation:target}},
      states:{...hass.states,'weather.home':{attributes:{precipitation_unit:source}}}};
  };
  setUnits('mm','in');
  const show = data => callbacks[0]({forecast:[{datetime:'2026-11-20',temperature:70,templow:50,...data}]});
  show({precipitation_probability:75,precipitation:12.7});
  assert.equal(find('.day .precip').getAttribute('aria-label'),'Precipitation chance 75% · Accumulation 0.5 in');
  assert.ok(find('.day .range'));
  find('#month-view').click();
  find('[data-day="20"]').click();
  assert.match(find('#day-weather .precip').textContent,/0.5 in/);
  setUnits('in','mm');
  show({precipitation:1});
  assert.equal(find('#day-weather .precip').textContent,'25.4 mm');
  find('#week-view').click();
  show({precipitation:0,precipitation_probability:30});
  assert.match(find('.day .precip').textContent,/0 mm/);
  show({precipitation_probability:30});
  assert.equal(find('.day .precip').textContent,'30%');
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  show({precipitation:0,precipitation_probability:0});
  assert.equal(find('.day .precip'),null);
  find('.weather-button').click();
  assert.match(find('#forecast-summary').textContent,/Accumulation 0 mm/);
  show({precipitation:null,precipitation_probability:120});
  assert.equal(find('.day .precip'),null);
  find('.weather-button').click();
  assert.doesNotMatch(find('#forecast-summary').textContent,/Accumulation|chance/);
});

test('Adaptive follows HA weeks, partial rows and month navigation independently of selection', async t => {
  for (const week_start of ['sunday','monday']) {
    const {card,window,find} = setup(t, {default_view:'month',week_start,appearance:{month_view_layout:'adaptive'}});
    const grid = find('#month-grid');
    const tracks = () => grid.style.gridTemplateRows;
    const original = tracks();
    assert.equal(grid.style.getPropertyValue('--weeks'),week_start === 'sunday' ? '5' : '6');
    find('[data-day="1"]').click();
    assert.equal(tracks(),original);
    find('#close-day').click();
    for (const direction of ['next','previous']) {
      find('#'+direction+'-month').click();
      assert.equal(grid.dataset.layout,undefined);
      assert.equal(tracks(),'');
      find(direction === 'next' ? '#previous-month' : '#next-month').click();
      assert.equal(tracks(),original);
    }
    window.Date.now = () => Date.parse('2026-11-22T06:01:00Z');
    await card.view.loadCalendar();
    assert.equal(tracks() !== original,week_start === 'sunday');
    window.Date.now = () => Date.parse('2027-02-01T06:01:00Z');
    await card.view.loadCalendar();
    assert.equal(grid.style.getPropertyValue('--weeks'),week_start === 'monday' ? '4' : '5');
    assert.ok(tracks().startsWith('auto minmax(96px,1.6fr)'));
  }
});

test('unknown Month layouts warn and fall back to Standard', t => {
  const {find} = setup(t,{default_view:'month',appearance:{month_view_layout:'tiny'}});
  assert.match(find('#config-status').textContent,/appearance\.month_view_layout/);
  assert.equal(find('#month-grid').dataset.layout,undefined);
});

function calendarTimers(window) {
  const jobs = new Map();
  let next = 0;
  const schedule = window.setTimeout.bind(window);
  const clear = window.clearTimeout.bind(window);
  window.setTimeout = (fn,ms,...args) => {
    if (![500,20000,30000,60000,120000].includes(ms)) return schedule(fn,ms,...args);
    jobs.set(--next,{fn,ms});
    return next;
  };
  window.clearTimeout = id => { if (!jobs.delete(id)) clear(id); };
  return {
    count: ms => [...jobs.values()].filter(job => job.ms === ms).length,
    fire(ms) {
      const entry = [...jobs].find(([,job]) => job.ms === ms);
      assert.ok(entry,'expected timer for '+ms);
      jobs.delete(entry[0]);
      return entry[1].fn();
    }
  };
}

test('Resume and HA ready signals coalesce, observe only calendar changes and stop on detach', async t => {
  const connection = new EventTarget();
  const {card,window,hass,calls,find} = setup(t,{calendars:['calendar.family'],default_view:'week'},{connection});
  await tick();
  const timers = calendarTimers(window);
  const before = calls.length;
  const visible = () => window.document.dispatchEvent(new window.Event('visibilitychange'));
  Object.defineProperty(window.document,'visibilityState',{value:'hidden',configurable:true});
  visible();
  card.hass = {...hass,states:{...hass.states,'light.office':{state:'on'}}};
  assert.equal(timers.count(500),0);
  Object.defineProperty(window.document,'visibilityState',{value:'visible'});
  visible();
  assert.equal(timers.count(500),1);
  window.dispatchEvent(new window.Event('online'));
  connection.dispatchEvent(new Event('ready'));
  assert.equal(timers.count(500),1);
  timers.fire(500);
  await tick();
  assert.equal(calls.length,before+1);
  card.hass = {...hass,states:{...hass.states,'calendar.family':{...hass.states['calendar.family'],last_updated:'2026-11-21T02:01:00Z'}}};
  timers.fire(500);
  await tick();
  assert.equal(calls.length,before+2);
  assert.match(find('#week-days').textContent,/Evening walk/);
  connection.dispatchEvent(new Event('ready'));
  assert.equal(timers.count(500),1);
  card.remove();
  connection.dispatchEvent(new Event('ready'));
  visible();
  assert.equal(timers.count(500),0);
});

test('A stalled calendar cannot block healthy results, override recovery or cache a denied read', async t => {
  const {card,window,find,hass} = setup(t,{calendars:['calendar.family','calendar.school'],default_view:'week'});
  await tick();
  const timers = calendarTimers(window);
  const read = hass.callApi;
  let late;
  const entry = summary => [{summary,start:{date:'2026-11-20'},end:{date:'2026-11-21'}}];
  hass.callApi = async (method,path) => path.includes('calendar.school')
    ? new Promise(resolve => { late = resolve; }) : entry('New practice');
  const pending = card.view.loadCalendar();
  await tick();
  timers.fire(20000);
  await pending;
  const events = () => find('#week-days').textContent;
  assert.match(events(),/New practice/);
  assert.match(events(),/Library day/);
  assert.match(find('#calendar-status').textContent,/School/);
  assert.equal(timers.count(30000),1);
  hass.callApi = async (method,path) => path.includes('calendar.school') ? entry('Updated schedule') : read(method,path);
  find('#calendar-status button').click();
  await tick();
  late(entry('Stale response'));
  await tick();
  assert.match(events(),/Updated schedule/);
  assert.doesNotMatch(events(),/Stale response|Library day/);
  assert.equal(timers.count(30000),0);
  assert.equal(find('#calendar-status').textContent,'');
  hass.callApi = async () => { throw Error('Forbidden'); };
  await card.view.loadCalendar();
  assert.doesNotMatch(events(),/Updated schedule|Evening walk/);
  await timers.fire(30000);
  await timers.fire(60000);
  assert.equal(timers.count(120000),1);
  hass.callApi = read;
  await timers.fire(120000);
  assert.match(events(),/Library day/);
  assert.equal(find('#calendar-status').textContent,'');
  assert.equal(timers.count(120000),0);
});

test('Expired calendar data is removed after a timeout and pending retries are cleaned up', async t => {
  const {card,window,find,hass} = setup(t,{calendars:['calendar.family'],default_view:'week'});
  await tick();
  const timers = calendarTimers(window);
  window.Date.now = () => Date.parse('2026-11-21T02:16:00Z');
  hass.callApi = () => new Promise(() => {});
  const pending = card.view.loadCalendar();
  await tick();
  timers.fire(20000);
  await pending;
  assert.doesNotMatch(find('#week-days').textContent,/Evening walk/);
  assert.equal(timers.count(30000),1);
  card.remove();
  assert.equal(timers.count(30000),0);
});

test('Calendar changes during a slow read queue one follow-up without starving the current result', async t => {
  const {card,window,find,hass} = setup(t,{calendars:['calendar.family'],default_view:'week'});
  await tick();
  const timers = calendarTimers(window);
  const reads = [];
  const event = summary => [{summary,start:{date:'2026-11-20'},end:{date:'2026-11-21'}}];
  hass.callApi = () => new Promise(resolve => reads.push(resolve));
  const first = card.view.loadCalendar();
  for (const state of ['on','off']) {
    card.hass = {...hass,states:{...hass.states,'calendar.family':{state,attributes:{friendly_name:'Family'}}}};
    timers.fire(500);
  }
  assert.equal(reads.length,1);
  reads[0](event('First update'));
  await first;
  assert.match(find('#week-days').textContent,/First update/);
  assert.equal(reads.length,2);
  reads[1](event('Second update'));
  await tick();
  assert.match(find('#week-days').textContent,/Second update/);
  assert.equal(reads.length,2);
  assert.equal(timers.count(20000),0);
});
