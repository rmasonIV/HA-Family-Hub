const assert = require('node:assert/strict');
const {join} = require('node:path');
const {mkdir} = require('node:fs/promises');
const {test} = require('node:test');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const url = pathToFileURL(join(__dirname, 'live.html'));
url.search = '?capture&frame=retro_tv&seasonal_accent=christmas_retro';

test('the calendar stays usable inside the frame from phone to wall display', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const touch = await browser.newContext({hasTouch:true});
  for (const [width, height] of [[320,568],[390,844],[768,1024],[1366,768],[1920,1080],[2560,1440]]) {
    await t.test(width+'×'+height, async t => {
      const page = await touch.newPage();
      t.after(() => page.close());
      await page.setViewportSize({width, height});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route(/^https?:/, route => route.abort());
      await page.goto(url.href);
      const calendar = page.locator('.calendar');
      const surround = page.locator('.calendar-surround');
      const antenna = surround.locator('.tv-antenna');
      await calendar.locator('#month-grid .event').first().waitFor();
      const assertFit = async () => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok(await calendar.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
        const screen = await calendar.boundingBox();
        const outer = await surround.boundingBox();
        const aerial = await antenna.boundingBox();
        assert.ok(screen.x > outer.x && screen.x + screen.width < outer.x + outer.width);
        assert.ok(Math.abs(aerial.y + aerial.height - outer.y) <= 1);
        for (const holly of await surround.locator('.christmas-holly').all()) {
          const sprig = await holly.boundingBox();
          assert.ok(sprig.y + sprig.height <= screen.y + 1);
        }
      };
      await assertFit();
      await calendar.locator('.month-day[data-day="10"]').tap();
      assert.ok(await calendar.locator('#day-details').isVisible());
      await assertFit();
      await calendar.locator('#week-view').tap();
      await calendar.locator('#week-days .forecast-icon').first().waitFor();
      await assertFit();
      await calendar.locator('.day-heading').first().tap();
      assert.ok(await page.locator('#week-day-details').isVisible());
      await page.locator('#week-day-details button[aria-label="Close day details"]').tap();
      assert.ok(await page.locator('#widget-panel strong').last().isVisible());
      assert.deepEqual(errors, []);
    });
  }
});

test('Quick Actions stay compact and keep thermostat targets usable on touch displays', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({hasTouch:true, viewport:{width:1366,height:768}});
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(join(__dirname, 'live.html')).href);
  await page.locator('#month-grid .event').first().waitFor();
  await page.locator('family-hub-live').evaluate(card => {
    const id = 'climate.demo';
    card.hass = {...card.hass, states:{...card.hass.states, [id]:{
      state:'heat', attributes:{
        friendly_name:'Thermostat', current_temperature:70, temperature:72,
        min_temp:55, max_temp:85, supported_features:3, hvac_modes:['heat','heat_cool']
      }
    }}};
    card.setConfig({...card.config, actions:['light.living_room', id], ribbon_default:'expanded'});
  });
  const ribbon = page.locator('#quick-actions');
  const light = ribbon.locator('button.quick-control');
  const climate = ribbon.locator('.quick-climate');
  const heading = climate.locator('.quick-climate-heading');
  const assertStepper = async row => {
    const minus = await row.locator('button').first().boundingBox();
    const plus = await row.locator('button').last().boundingBox();
    const target = await row.locator('.quick-climate-value').boundingBox();
    for (const button of [minus, plus]) {
      assert.equal(button.width, 44);
      assert.equal(button.height, 44);
    }
    assert.ok(Math.abs(minus.x + minus.width + 4 - target.x) < 1);
    assert.ok(Math.abs(target.x + target.width + 4 - plus.x) < 1);
  };
  await assertStepper(climate.locator('.quick-climate-setpoint:visible'));
  const wide = await ribbon.boundingBox();
  const tile = await climate.boundingBox();
  assert.ok(wide.height <= 130);
  assert.equal(tile.y, (await light.boundingBox()).y);
  assert.ok(tile.x + tile.width < wide.x + wide.width / 2);
  assert.ok((await heading.boundingBox()).x < tile.x + tile.width / 2);
  const activeDay = await page.locator('.month-day.is-current-week').first().boundingBox();
  const otherDay = await page.locator('.month-day:not(.is-current-week)').first().boundingBox();
  assert.ok(activeDay.height >= otherDay.height + 5);

  await page.locator('family-hub-live').evaluate(card => {
    const id = 'climate.demo';
    const entity = card.hass.states[id];
    card.hass = {...card.hass, states:{...card.hass.states, [id]:{
      state:'heat_cool', attributes:{...entity.attributes, target_temp_low:67, target_temp_high:75,
        friendly_name:'Upstairs Hallway Thermostat'}
    }}};
  });
  const [low, high] = await climate.locator('.quick-climate-setpoint:visible').all();
  assert.equal((await low.boundingBox()).y, (await high.boundingBox()).y);
  assert.ok((await ribbon.boundingBox()).height <= wide.height + 2);

  await page.setViewportSize({width:320, height:568});
  const narrow = await climate.boundingBox();
  assert.ok(narrow.y >= (await light.boundingBox()).y + (await light.boundingBox()).height);
  assert.ok(narrow.x + narrow.width <= 320);
  const rows = await climate.locator('.quick-climate-setpoint:visible').all();
  assert.equal(rows.length, 2);
  for (const row of rows) await assertStepper(row);
  await ribbon.locator('#quick-toggle').tap();
  assert.equal(await climate.isVisible(), false);
  const previews = ribbon.locator('.quick-previews');
  const [lightPreview, thermostatPreview] = await previews.getByRole('button').all();
  const lightBox = await lightPreview.boundingBox();
  const thermostatBox = await thermostatPreview.boundingBox();
  assert.equal(lightBox.y, thermostatBox.y);
  assert.ok(lightBox.height >= 44);
  assert.ok(await previews.evaluate(element => element.scrollWidth > element.clientWidth));
  assert.ok((await ribbon.boundingBox()).height < wide.height);
  await thermostatPreview.tap();
  assert.equal(await climate.isVisible(), true);
  await ribbon.locator('#quick-toggle').press('Space');
  await lightPreview.press('Enter');
  assert.equal(await climate.isVisible(), true);
  assert.equal(await ribbon.locator('#quick-toggle').evaluate(button =>
    button.getRootNode().activeElement === button), true);

  await page.setViewportSize({width:1366,height:768});
  await page.locator('family-hub-live').evaluate(card => {
    const id = 'switch.porch';
    card.setConfig({...card.cardConfig,
      actions:['light.living_room','climate.demo',id],
      action_appearance:{[id]:{name:'TP-LINK Smart Plug for the Porch Hanging Lights and Outdoor Decoration'}}});
  });
  const tiles = await ribbon.locator('#quick-controls > .quick-control').all();
  const boxes = await Promise.all(tiles.map(control => control.boundingBox()));
  assert.equal(boxes.length, 3);
  assert.ok(boxes[2].height > 62, 'the porch label wraps and needs a taller tile');
  for (const box of boxes) {
    assert.equal(box.y, boxes[2].y);
    assert.equal(box.height, boxes[2].height);
  }
});

test('Mealie recipe opens above the calendar and leaves the selected day in place', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({hasTouch:true, viewport:{width:390,height:844}});
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(join(__dirname, 'live.html')).href+'?mealie');
  // Explicitly put the calendars in the dialog so font metrics do not decide
  // whether this test exercises overflow.
  await page.locator('family-hub-live').evaluate(card =>
    card.setConfig({...card.cardConfig,pinned_calendars:[]}));
  const calendar = page.locator('.calendar');
  const header = page.locator('#quick-actions .quick-header');
  await page.locator('#quick-toggle').tap();
  assert.equal(await page.locator('#quick-toggle').getAttribute('aria-expanded'),'false');
  const box = await header.boundingBox();
  await page.touchscreen.tap(box.x+box.width-2,box.y+box.height/2);
  assert.equal(await page.locator('#quick-toggle').getAttribute('aria-expanded'),'true');
  const overflow = page.getByRole('button', {name:/Other Calendars/});
  assert.ok((await overflow.boundingBox()).height >= 44);
  await overflow.tap();
  const filters = page.getByRole('dialog', {name:'Other Calendars'});
  assert.equal(await filters.getByRole('checkbox').count(), 3);
  await filters.getByRole('button', {name:'Done'}).tap();
  const widget = page.locator('.household-widget').filter({hasText:"Tonight's dinner"});
  const trigger = widget.getByRole('button',{name:/View recipe/});
  await trigger.waitFor();
  assert.equal(await trigger.count(), 1);
  assert.match(await widget.textContent(), /Leftovers/);
  const dimensions = await calendar.evaluate(node => [node.offsetWidth, node.offsetHeight]);
  await trigger.tap();
  const recipe = page.locator('#recipe-details');
  await recipe.getByText('Chickpeas',{exact:true}).waitFor();
  assert.deepEqual(await calendar.evaluate(node => [node.offsetWidth, node.offsetHeight]),dimensions);
  assert.equal(await page.evaluate(() => window.familyHubRecipeDialogs.size),1);
  await page.keyboard.press('Escape');
  await recipe.waitFor({state:'hidden'});
  await page.waitForFunction(() => window.familyHubRecipeDialogs.size === 0, null, {timeout:5000});
  assert.equal(await trigger.evaluate(node => node.getRootNode().activeElement === node),true);
  const selected = page.locator('.month-day[aria-expanded="true"]');
  assert.equal(await selected.getAttribute('data-day'),'10');
  await page.locator('#day-details').getByRole('button',{name:/View recipe/}).tap();
  await recipe.getByText('Chickpeas',{exact:true}).waitFor();
  await recipe.getByRole('button',{name:'Close recipe'}).tap();
  await recipe.waitFor({state:'hidden'});
  await page.waitForFunction(() => window.familyHubRecipeDialogs.size === 0, null, {timeout:5000});
  await page.locator('#week-view').tap();
  await page.getByRole('button',{name:'View events for Wed 10',exact:true}).tap();
  const week = page.locator('#week-day-details');
  await week.getByRole('button',{name:/View recipe/}).tap();
  await recipe.getByText('Chickpeas',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await recipe.waitFor({state:'hidden'});
  await page.waitForFunction(() => window.familyHubRecipeDialogs.size === 0, null, {timeout:5000});
  assert.ok(await week.isVisible());
});

test('calendar legend fits one row and keeps every calendar reachable as the card resizes', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({hasTouch:true, viewport:{width:1600,height:900}});
  await page.route(/^https?:/, route => route.abort());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(join(__dirname, 'live.html')).href+'?legend&capture');
  const legend = page.locator('#calendar-legend');
  const pins = legend.locator('button:not(#other-calendars-button):has(.legend-label):visible');
  const other = page.locator('#other-calendars-button');
  const dialog = page.locator('#other-calendars');
  const rows = dialog.getByRole('checkbox');
  const configure = (count, mode) => page.locator('family-hub-live').evaluate((card, {count,mode}) => {
    const calendars = Object.keys(card.hass.states).filter(id => id.startsWith('calendar.')).slice(0, count);
    const pinned_calendars = {all:calendars, none:[], mixed:calendars.slice(0, 5)}[mode];
    card.setConfig({...card.config, calendars, pinned_calendars});
  }, {count,mode});
  const assertReachable = async count => {
    const direct = await pins.count();
    if (direct === count) {
      assert.equal(await other.count(), 0);
    } else {
      await other.tap();
      assert.equal(await rows.count(), count - await pins.count());
      await dialog.getByRole('button', {name:'Done'}).tap();
    }
    assert.ok(await legend.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    assert.equal((await legend.boundingBox()).height, 44);
  };
  for (const count of [1,4,5,6,15]) {
    await configure(count, 'all');
    assert.equal(await pins.count(), Math.min(4,count));
    await assertReachable(count);
  }
  await configure(15, 'legacy');
  assert.equal(await pins.count(), 4);
  await assertReachable(15);
  await configure(15, 'all');
  await page.setViewportSize({width:390,height:844});
  await other.waitFor();
  assert.ok(await pins.count() < 15);
  await assertReachable(15);
  await page.setViewportSize({width:1366,height:768});
  await other.waitFor();
  await assertReachable(15);
  await configure(10, 'none');
  assert.equal(await pins.count(), 0);
  await assertReachable(10);
  await configure(15, 'mixed');
  assert.equal(await pins.count(), 4);
  await assertReachable(15);
  assert.deepEqual(errors, []);
});

test('legend and modal filter the same events and the editor saves pins across refresh', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({hasTouch:true, viewport:{width:1366,height:768}});
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(join(__dirname, 'live.html')).href+'?legend');
  const other = page.locator('#other-calendars-button');
  const dialog = page.locator('#other-calendars');
  const legend = page.locator('#calendar-legend');
  const family = legend.getByRole('button', {name:'Family', exact:true});
  const familyEvent = page.locator('#month-grid .event').filter({hasText:'Dinner with friends'});
  const libraryEvent = page.locator('#month-grid .event').filter({hasText:'Return library books'});
  await familyEvent.waitFor();
  await libraryEvent.waitFor();
  assert.equal(await other.textContent(), 'Other (11/11)');
  if (process.env.LEGEND_SCREENSHOTS) {
    await page.screenshot({path:join(process.env.LEGEND_SCREENSHOTS, 'calendar-legend-wall.png')});
  }
  await other.tap();
  const library = dialog.getByRole('checkbox', {name:'Library', exact:true});
  await library.uncheck();
  await libraryEvent.waitFor({state:'detached'});
  assert.equal(await other.textContent(), 'Other (10/11)');
  await dialog.getByRole('button', {name:'Hide All Calendars'}).tap();
  assert.equal(await dialog.locator('label:not([hidden]) input:checked').count(), 0);
  assert.equal(await other.textContent(), 'Other (0/11)');
  assert.equal(await familyEvent.count(), 0);
  await dialog.getByRole('button', {name:'Show All Calendars'}).tap();
  await libraryEvent.waitFor();
  await dialog.getByRole('button', {name:'Done'}).tap();
  await family.tap();
  await familyEvent.waitFor({state:'detached'});
  assert.equal(await libraryEvent.count(), 1);
  await page.locator('#week-view').click();
  assert.equal(await family.getAttribute('aria-pressed'), 'false');
  await page.locator('#month-view').click();
  assert.equal(await familyEvent.count(), 0);
  await family.tap();
  await familyEvent.waitFor();
  await page.locator('#calendar-settings summary').tap();
  const max = page.getByRole('spinbutton', {name:'Maximum primary calendars'});
  await max.fill('5');
  await max.dispatchEvent('change');
  await page.getByRole('combobox', {name:'Legend position for Family'}).evaluate(select => {
    select.value = '1';
    select.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const ordered = legend.locator('button:not(#other-calendars-button):has(.legend-label):visible');
  assert.equal(await ordered.nth(1).textContent(), 'Family');
  await page.reload();
  await familyEvent.waitFor();
  assert.equal(await ordered.count(), 5);
  assert.equal(await ordered.nth(1).textContent(), 'Family');
  await page.locator('#calendar-settings summary').tap();
  await page.getByRole('checkbox', {name:'Pin Family to legend',exact:true}).uncheck();
  assert.equal(await family.count(), 0);
  await familyEvent.waitFor();
  await page.reload();
  await familyEvent.waitFor();
  assert.equal(await family.count(), 0);
  assert.equal(await other.textContent(), 'Other (11/11)');
  await page.locator('#theme').tap();
  await page.setViewportSize({width:390,height:844});
  await other.press('Enter');
  assert.ok(await dialog.getByRole('checkbox', {name:'Family',exact:true}).isChecked());
  const surface = await dialog.evaluate(node => getComputedStyle(node).backgroundColor);
  assert.equal(surface, 'rgb(32, 41, 56)');
  if (process.env.LEGEND_SCREENSHOTS) {
    await page.screenshot({path:join(process.env.LEGEND_SCREENSHOTS, 'calendar-legend-mobile-dark.png')});
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
});

test('school lunch keeps the calendar visible and the weekly menu usable on a phone', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({hasTouch:true, viewport:{width:320,height:568}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  const demo = pathToFileURL(join(__dirname, 'live.html'));
  demo.search = '?lunch';
  await page.goto(demo.href);
  await page.getByText('Baked pasta · Chicken wraps', {exact:true}).waitFor();
  await page.locator('#day-details .lunch-day').getByText('Chickpea salad', {exact:true}).waitFor();
  assert.ok(await page.locator('#month-grid').isVisible());
  await page.getByRole('button', {name:'View weekly menu'}).tap();
  const dialog = page.getByRole('dialog', {name:'Weekly school lunch'});
  await dialog.getByText('Baked pasta', {exact:true}).waitFor();
  const box = await dialog.boundingBox();
  assert.ok(box.x > 0 && box.x + box.width < 320);
  const thursday = dialog.locator('[data-lunch-date="2026-06-11"]');
  assert.ok((await thursday.boundingBox()).height >= 44);
  await thursday.tap();
  await dialog.getByText('Rice bowls', {exact:true}).waitFor();
  await dialog.locator('[data-lunch-date="2026-06-09"]').tap();
  await dialog.getByText('Menu unavailable for this date.').waitFor();
  await dialog.getByRole('button', {name:'Close weekly menu'}).tap();
  await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});

test('the Profiles ribbon shares avatar identities with the dialog', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const profilesUrl = new URL('live.html?profiles', url);
  await page.goto(profilesUrl.href);
  const expanded = page.locator('#profile-buttons');
  const collapsed = page.locator('#profile-previews');
  const toggle = page.getByRole('button', {name:'Profiles', exact:true});
  const dialog = page.locator('#profile-dialog');

  const alex = expanded.getByRole('button', {name:'Alex 40 coins'});
  await alex.waitFor();
  assert.equal(await expanded.getByRole('button', {name:'Mom', exact:true}).count(), 0);
  await page.getByRole('button', {name:'Simulate admin session'}).click();

  const mom = expanded.getByRole('button', {name:'Mom', exact:true});
  const dad = expanded.getByRole('button', {name:'Dad', exact:true});
  const scout = expanded.getByRole('button', {name:'Scout', exact:true});
  assert.equal(await mom.locator('.block-avatar').getAttribute('data-avatar'), 'mom');
  assert.match(await mom.locator('.profile-identity').getAttribute('style'), /#8cc7a7/);
  assert.equal(await dad.locator('ha-icon').getAttribute('icon'), 'mdi:account-circle-outline');
  assert.equal(await scout.locator('ha-icon').getAttribute('icon'), 'mdi:dog');
  assert.equal(await alex.locator('.block-avatar').getAttribute('data-avatar'), 'girl');
  assert.equal(await alex.locator('.profile-identity').getAttribute('aria-hidden'), 'true');
  assert.equal(await expanded.locator('.profile-balance').count(), 2);

  await mom.click();
  await dialog.getByRole('heading', {name:'Mom', exact:true}).waitFor();
  await dialog.getByText('Pack the library books').waitFor();
  await dialog.getByRole('button', {name:'Close Family Tasks'}).click();

  await page.getByRole('button', {name:'Dark theme'}).click();
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await expanded.isVisible(), false);
  assert.equal(await collapsed.locator('.block-avatar').count(), 3);
  const collapsedAlex = collapsed.getByRole('button', {name:'Alex 40 coins'});
  const ribbonIdentity = await collapsedAlex.locator('.profile-identity').innerHTML();
  await collapsedAlex.focus();
  await page.keyboard.press('Enter');
  await dialog.getByRole('heading', {name:'Alex', exact:true}).waitFor();
  assert.equal(await dialog.locator('.chore-quest .profile-identity').innerHTML(), ribbonIdentity);
  await dialog.getByText('Unload the dishwasher', {exact:false}).waitFor();
  await dialog.getByRole('button', {name:'Close Family Tasks'}).click();

  await collapsed.getByRole('button', {name:'Scout', exact:true}).click();
  await dialog.getByRole('heading', {name:'Scout', exact:true}).waitFor();
  await dialog.getByRole('heading', {name:'Care summary'}).waitFor();
  await dialog.getByText('No recent pet care activity.').waitFor();
  assert.equal(await dialog.locator('.profile-coins').count(), 0);
  assert.equal(await dialog.getByText('Unload the dishwasher').count(), 0);
  await dialog.getByRole('button', {name:'Close Family Tasks'}).click();
  const clover = collapsed.getByRole('button', {name:'Clover', exact:true});
  assert.equal(await clover.locator('ha-icon').getAttribute('icon'), 'mdi:cat');
  await clover.click();
  await dialog.getByText('Cat profile').waitFor();
  await dialog.getByRole('button', {name:'Close Family Tasks'}).click();
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await collapsed.isVisible(), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('integration calendars leave pins and colors editable on the dashboard', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const demoUrl = pathToFileURL(join(__dirname, 'live.html'));
  demoUrl.search = '?managed-calendars';
  await page.goto(demoUrl.href);
  await page.locator('.legend-label', {hasText:'Family plans'}).waitFor();
  assert.deepEqual(await page.locator('button:not(#other-calendars-button) > .legend-label').allTextContents(), [
    'School & activities','Family plans','Dinner'
  ]);
  await page.getByText('Preview card settings').click();
  assert.equal(await page.getByRole('button', {name:'Remove School & activities'}).count(), 0);
  await page.getByRole('checkbox', {name:'Pin School & activities to legend'}).uncheck();
  await page.getByRole('button', {name:/Other/}).click();
  await page.locator('#other-calendars').getByText('School & activities').waitFor();
  assert.deepEqual(errors, []);
});

test('Kitchen uses the existing dinner, recipe and lunch data on wall and phone displays', async t => {
  for (const width of [1366,320]) {
    await t.test(String(width), async t => {
      const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
      t.after(() => browser.close());
      const page = await browser.newPage({viewport:{width,height:768},hasTouch:true});
      t.after(() => page.close());
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('https://mealie.example.test/api/media/**', route => route.fulfill({
        contentType:'image/png',
        body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdjYGBg+A8AAQQBAHAgZQsAAAAASUVORK5CYII=', 'base64')
      }));
      const kitchenUrl = pathToFileURL(join(__dirname,'live.html'));
      kitchenUrl.search = 'kitchen';
      await page.goto(kitchenUrl.href);
      const kitchen = page.locator('section#kitchen');
      await kitchen.getByText('Lemon chickpea bowls',{exact:true}).waitFor();
      await kitchen.getByText('Roasted chickpeas with cucumber and lemon over rice.').waitFor();
      await kitchen.locator('img').waitFor();
      assert.equal(await kitchen.locator('img').getAttribute('referrerpolicy'),'no-referrer');
      assert.ok(await kitchen.getByText('Leftovers',{exact:true}).isVisible());
      assert.ok(await kitchen.getByText(/Turkey taco bowls/).isVisible());
      assert.ok(await kitchen.getByText('Baked pasta',{exact:true}).isVisible());
      assert.equal(await kitchen.getByRole('link',{name:'Open Mealie'}).getAttribute('href'),'https://mealie.example.test/');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await kitchen.getByRole('button',{name:'View recipe: Lemon chickpea bowls'}).tap();
      const recipe = page.locator('#recipe-details');
      await recipe.getByText('Chickpeas',{exact:true}).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#month-view').tap();
      assert.ok(await page.locator('#month-grid').isVisible());
      await page.locator('#week-view').tap();
      assert.ok(await page.locator('#week-days').isVisible());
      await page.locator('#kitchen-view').tap();
      assert.ok(await kitchen.getByText(/Turkey taco bowls/).isVisible());
      assert.equal(await page.locator('#assistant-open').isVisible(),false);
      await page.locator('#month-view').tap();
      await page.locator('#assistant-open').waitFor();
      await page.locator('family-hub-live').evaluate(card =>
        card.setConfig({...card.cardConfig,kitchen_mealie_link:false}));
      await kitchen.getByText('Lemon chickpea bowls',{exact:true}).waitFor();
      assert.equal(await kitchen.locator('#kitchen-mealie').isVisible(),false);
      const recipeLinks = page.locator('.meal-recipe a');
      await kitchen.locator('.meal-recipe a').waitFor({state:'attached'});
      assert.ok(await recipeLinks.count() >= 2);
      for (const link of await recipeLinks.all()) assert.equal(await link.isVisible(),false);
      assert.ok(await kitchen.getByRole('button',{name:'View recipe: Lemon chickpea bowls'}).isVisible());
      await page.locator('#month-view').tap();
      await page.locator('#widget-panel .meal-recipe a').waitFor();
      await page.locator('#kitchen-view').tap();
      assert.ok(await kitchen.getByText(/Turkey taco bowls/).isVisible());
      assert.deepEqual(errors,[]);
    });
  }
});

test('Kitchen reports empty plans and missing sources, and is opt-in with Month as the default', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const preview = pathToFileURL(join(__dirname,'live.html'));
  preview.search = 'kitchen&empty-meals';
  await page.goto(preview.href);
  await page.locator('#kitchen-dinner').filter({hasText:'No dinner planned today.'}).waitFor();
  await page.getByText('No dinners planned for the next six days.').waitFor();
  preview.search = 'kitchen&mealie-unavailable&no-school-lunch';
  await page.goto(preview.href);
  await page.locator('#kitchen-status').filter({hasText:/No Kitchen sources enabled/}).waitFor();
  assert.equal(await page.locator('#kitchen-mealie').isVisible(),false);
  await page.locator('family-hub-live').evaluate(card => {
    const {default_view, ...config} = card.cardConfig;
    card.setConfig({...config,kitchen:false});
  });
  assert.equal(await page.locator('#kitchen-view').isVisible(),false);
  assert.equal(await page.locator('#month-view').getAttribute('aria-pressed'),'true');
});

test('pet care appears when reported and history filters preserve verification status', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/Chicago'});
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(join(__dirname,'live.html')).href+'?profiles');
  const ribbon = page.locator('#profile-buttons');
  const profile = page.locator('#profile-dialog');
  await ribbon.getByRole('button',{name:/^Alex/}).click();
  await profile.getByRole('listitem').filter({hasText:'Feed the dog'}).getByRole('button',{name:'Mark done'}).click();
  await profile.getByText('Saved.',{exact:true}).waitFor();
  await profile.getByRole('button',{name:'Scout',exact:true}).click();
  await profile.getByText(/Alex.*pending verification/).first().waitFor();
  assert.equal(await profile.getByText('Log care',{exact:true}).count(),0);
  await profile.getByRole('button',{name:'View activity history'}).click();
  const history = page.getByRole('dialog',{name:'Care activity history'});
  await history.getByText(/Alex.*pending verification/).waitFor();
  await history.getByLabel('Filter by activity').selectOption('walking');
  await history.getByText('No matching care activity.').waitFor();
  await history.getByLabel('Filter by activity').selectOption('feeding');
  await history.getByText(/Alex.*pending verification/).waitFor();
  await history.getByLabel('From date').fill('2099-01-01');
  await history.getByText('No matching care activity.').waitFor();
  await history.getByRole('button',{name:'Close history'}).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Simulate admin session'}).click();
  await ribbon.getByRole('button',{name:'Parent settings'}).click();
  await profile.getByRole('button',{name:'Approve',exact:true}).click();
  await profile.getByText('Saved.',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await ribbon.getByRole('button',{name:'Scout',exact:true}).click();
  await profile.getByText(/Alex.*Verified/).first().waitFor();
});

test('shared display settings filter account choices without changing profile linking', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const url = pathToFileURL(join(__dirname,'live.html'));
  for (const empty of [false,true]) {
    url.search = empty ? 'profiles&no-kiosk' : 'profiles';
    await page.goto(url.href);
    await page.getByRole('button',{name:'Simulate admin session'}).click();
    await page.getByRole('button',{name:'Parent settings'}).click();
    const profiles = page.locator('#profile-dialog');
    await profiles.getByText('Profiles and shared display',{exact:true}).click();
    const account = profiles.locator('select[name=user_id]');
    assert.deepEqual(await account.locator('option').allTextContents(), empty ? ['None'] : ['None','Shared display']);
    if (empty) {
      assert.equal(await account.inputValue(), '');
      await profiles.getByText(/saved shared display account is no longer eligible/).waitFor();
      await profiles.getByText(/Add an active, non-admin Home Assistant user/).waitFor();
    }
    const addProfile = profiles.locator('[data-disclosure="new-profile"]');
    await addProfile.getByText('Add profile',{exact:true}).click();
    await addProfile.getByText('More options',{exact:true}).click();
    const profileLink = addProfile.getByLabel('Linked Home Assistant account');
    assert.deepEqual(await profileLink.locator('option').allTextContents(), ['None','Demo administrator','Shared display']);
  }
});

test('Quick Actions and Profiles start independently, with expanded defaults', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const demo = pathToFileURL(join(__dirname, 'live.html'));
  const quick = page.locator('#quick-toggle');
  const profiles = page.locator('#profiles-toggle');
  const profilePreviews = page.locator('#profile-previews');

  for (const quickStart of ['expanded', 'collapsed']) {
    for (const profileStart of ['expanded', 'collapsed']) {
      demo.search = new URLSearchParams({profiles:'', 'quick-start':quickStart, 'profile-start':profileStart}).toString();
      await page.goto(demo.href);
      await page.getByRole('button', {name:'Alex 40 coins'}).waitFor();
      assert.equal(await quick.getAttribute('aria-expanded'), String(quickStart === 'expanded'));
      assert.equal(await profiles.getAttribute('aria-expanded'), String(profileStart === 'expanded'));
      assert.equal(await profilePreviews.isVisible(), profileStart === 'collapsed');
      await quick.click();
      assert.equal(await profiles.getAttribute('aria-expanded'), String(profileStart === 'expanded'));
      await profiles.click();
      assert.equal(await quick.getAttribute('aria-expanded'), String(quickStart !== 'expanded'));
    }
  }

  demo.search = 'profiles';
  await page.goto(demo.href);
  await page.locator('family-hub-live').evaluate(card => {
    const {ribbon_default, profiles_ribbon_default, ...config} = card.cardConfig;
    card.setConfig(config);
  });
  await page.getByRole('button', {name:'Alex 40 coins'}).waitFor();
  assert.equal(await quick.getAttribute('aria-expanded'), 'true');
  assert.equal(await profiles.getAttribute('aria-expanded'), 'true');
});

test('remembered calendar visibility survives reload and config changes without leaking to another card', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:768}});
  const demo = pathToFileURL(join(__dirname,'live.html'));
  const legend = page.locator('#calendar-legend');
  const family = legend.getByRole('button',{name:'Family',exact:true});
  const other = page.locator('#other-calendars-button');
  const dialog = page.locator('#other-calendars');
  const library = dialog.getByRole('checkbox',{name:'Library',exact:true});
  const familyEvent = page.locator('#month-grid .event').filter({hasText:'Dinner with friends'});
  const newEvent = page.locator('#month-grid .event').filter({hasText:'New calendar appointment'});

  demo.search = 'legend&filter-id=fixture-a';
  await page.goto(demo.href);
  await familyEvent.waitFor();
  await family.click();
  await familyEvent.waitFor({state:'detached'});
  await page.reload();
  await familyEvent.waitFor();

  demo.search = 'legend&remember-filters&filter-id=fixture-a';
  await page.goto(demo.href);
  await familyEvent.waitFor();
  await family.click();
  await other.click();
  await library.uncheck();
  await dialog.getByRole('button',{name:'Done'}).click();
  await page.reload();
  await page.locator('#month-grid .event').first().waitFor();
  assert.equal(await family.getAttribute('aria-pressed'),'false');
  assert.equal(await familyEvent.count(),0);
  await other.click();
  assert.equal(await library.isChecked(),false);
  await dialog.getByRole('button',{name:'Done'}).click();

  demo.search += '&reconfigured-calendars';
  await page.goto(demo.href);
  await newEvent.waitFor();
  assert.equal(await family.getAttribute('aria-pressed'),'false');
  await other.click();
  assert.equal(await library.count(),0);
  assert.equal(await dialog.getByRole('checkbox',{name:'New Calendar',exact:true}).isChecked(),true);
  await dialog.getByRole('button',{name:'Done'}).click();

  demo.search = 'legend&remember-filters&filter-id=fixture-b';
  await page.goto(demo.href);
  await familyEvent.waitFor();
  assert.equal(await family.getAttribute('aria-pressed'),'true');

  demo.search = 'legend&remember-filters&filter-id=fixture-a';
  await page.goto(demo.href);
  await other.click();
  await dialog.getByRole('button',{name:'Show All Calendars'}).click();
  await dialog.getByRole('button',{name:'Done'}).click();
  await page.reload();
  await familyEvent.waitFor();
  assert.equal(await family.getAttribute('aria-pressed'),'true');
  await other.click();
  assert.equal(await library.isChecked(),true);
});

test('Kitchen accepts Mealie only, school lunch only, both, or neither', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const demo = pathToFileURL(join(__dirname,'live.html'));
  const kitchen = page.locator('#kitchen');
  const planned = kitchen.getByText('Lemon chickpea bowls',{exact:true});
  const lunch = kitchen.locator('#kitchen-lunch');
  const warning = kitchen.locator('#kitchen-status');

  for (const [mealie, hasLunch] of [[true,false],[false,true],[true,true],[false,false]]) {
    demo.search = ['kitchen', ...(mealie ? [] : ['mealie-unavailable']), ...(hasLunch ? [] : ['no-school-lunch'])].join('&');
    await page.goto(demo.href);
    await kitchen.waitFor();
    if (mealie) await planned.waitFor();
    else if (hasLunch) await lunch.getByText('Baked pasta',{exact:true}).waitFor();
    else await warning.filter({hasText:/No Kitchen sources enabled/}).waitFor();
    assert.equal(await planned.isVisible(),mealie);
    assert.equal(await lunch.isVisible(),hasLunch);
    if (!mealie && hasLunch) {
      assert.equal(await warning.isVisible(),false);
      assert.equal(await kitchen.getByRole('link',{name:'Open Mealie'}).isVisible(),false);
      assert.equal(await page.locator('#widget-panel').getByText('School lunch',{exact:true}).count(),0);
    }
  }
});

test('a long Kitchen recipe title never overlaps its close button', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const demo = pathToFileURL(join(__dirname,'live.html'));
  demo.search = 'capture&kitchen&mealie&long-recipe-title';
  const output = process.env.DASHBOARD_SCREENSHOTS;
  if (output) await mkdir(output,{recursive:true});

  for (const [device, width, height] of [['phone',390,844],['wall',1366,768]]) {
    await t.test(device, async t => {
      const page = await browser.newPage({viewport:{width,height},hasTouch:true,deviceScaleFactor:1});
      t.after(() => page.close());
      await page.route(/^https?:/,route => route.abort());
      await page.goto(demo.href);
      const trigger = page.locator('#kitchen').getByRole('button',{name:/View recipe: Lemon chickpea bowls/});
      await trigger.waitFor();
      if (output) await page.screenshot({path:join(output,'family-hub-kitchen-'+device+'.png'),animations:'disabled'});
      await trigger.click();
      const recipe = page.locator('#recipe-details');
      await recipe.getByText('Chickpeas',{exact:true}).waitFor();
      const close = recipe.getByRole('button',{name:'Close recipe'});
      const title = recipe.getByRole('heading',{name:/Lemon chickpea bowls with roasted/});
      const [modalBox, titleBox, closeBox] = await Promise.all([recipe.boundingBox(),title.boundingBox(),close.boundingBox()]);
      assert.ok(Math.abs(titleBox.y - closeBox.y) <= 24);
      assert.ok(titleBox.x + titleBox.width <= closeBox.x + 1);
      assert.ok(closeBox.x + closeBox.width <= modalBox.x + modalBox.width);
      assert.ok(modalBox.x >= 0 && modalBox.x + modalBox.width <= width + 1);
      if (output) await page.screenshot({path:join(output,'family-hub-recipe-'+device+'.png'),animations:'disabled'});
      await close.tap();
      await recipe.waitFor({state:'hidden'});
    });
  }
});

test('visual editor reads YAML-shaped options and emits independent settings', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const demo = pathToFileURL(join(__dirname,'live.html'));
  demo.search = 'legend&profiles&quick-start=collapsed&profile-start=expanded';
  await page.goto(demo.href);
  await page.getByText('Preview card settings',{exact:true}).click();
  const startup = page.getByRole('group',{name:'Startup defaults'});
  const actions = startup.getByLabel('Quick Actions opens');
  const profiles = startup.getByLabel('Profiles opens');
  const kitchen = page.getByRole('group',{name:'Kitchen',exact:true});
  const schoolLunch = page.getByRole('group',{name:'School lunch',exact:true});
  const remember = page.getByLabel('Remember calendar visibility');

  assert.equal(await actions.inputValue(),'collapsed');
  assert.equal(await profiles.inputValue(),'expanded');
  assert.equal(await remember.isChecked(),false);
  assert.equal(await page.getByRole('button',{name:'+ School lunch',exact:true}).count(),1);
  await page.getByLabel('Date format',{exact:true}).selectOption('MM/DD/YYYY');
  await page.getByLabel('Time format',{exact:true}).selectOption('12');
  await profiles.selectOption('collapsed');
  await actions.selectOption('expanded');
  await remember.check();
  await kitchen.getByLabel('Show Mealie links in Kitchen').uncheck();
  await kitchen.getByLabel('Show school lunch in Kitchen').check();
  await schoolLunch.getByLabel('Show in selected day details').check();
  await page.reload();
  await page.getByText('Preview card settings',{exact:true}).click();

  assert.equal(await page.getByLabel('Date format',{exact:true}).inputValue(),'MM/DD/YYYY');
  assert.equal(await page.getByLabel('Time format',{exact:true}).inputValue(),'12');
  assert.equal(await actions.inputValue(),'expanded');
  assert.equal(await profiles.inputValue(),'collapsed');
  assert.equal(await remember.isChecked(),true);
  assert.equal(await kitchen.getByLabel('Show Mealie links in Kitchen').isChecked(),false);
  assert.equal(await kitchen.getByLabel('Show school lunch in Kitchen').isChecked(),true);
  assert.equal(await schoolLunch.getByLabel('Show in selected day details').isChecked(),true);
  assert.equal(await page.getByRole('button',{name:'+ School lunch',exact:true}).count(),1);
});

test('the enabled recipe link opens the configured Mealie URL in a separate tab', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const context = await browser.newContext();
  const recipeUrl = 'https://mealie.example.test/g/family/r/lemon-chickpea-bowls';
  await context.route(recipeUrl, route => route.fulfill({
    contentType:'text/html',
    body:'<title>Recipe fixture</title><h1>Recipe fixture</h1>'
  }));
  await context.route('https://mealie.example.test/api/media/**',route => route.abort());
  const page = await context.newPage();
  const demo = pathToFileURL(join(__dirname,'live.html'));
  demo.search = 'kitchen&verify-external-link';
  await page.goto(demo.href);
  const link = page.locator('#kitchen .meal-recipe a').first();
  await link.waitFor();
  assert.equal(await link.getAttribute('href'),recipeUrl);
  assert.equal(await link.getAttribute('target'),'_blank');
  assert.deepEqual(new Set((await link.getAttribute('rel')).split(/\s+/)),new Set(['noopener','noreferrer']));
  const opened = context.waitForEvent('page');
  await link.click();
  const separate = await opened;
  await separate.getByRole('heading',{name:'Recipe fixture'}).waitFor();
  assert.equal(separate.url(),recipeUrl);
  assert.equal(await separate.evaluate(() => window.opener === null),true);
  assert.equal(await separate.evaluate(() => document.referrer),'');
  assert.equal(page.url(),demo.href);
});

test('Month layouts size whole weeks and keep event counts through panel changes and resize', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route(/^https?:/, route => route.abort());
  const grid = page.locator('#month-grid');
  const heights = () => grid.locator('.month-day').evaluateAll(days =>
    days.map(day => Math.round(day.getBoundingClientRect().height)));
  for (const layout of ['adaptive','compact']) {
    await page.goto(url.href+'&legend&month_view_layout='+layout);
    await grid.locator('.event').first().waitFor({state:'attached'});
    for (const [width,height] of [[1920,1080],[1366,768],[768,1024],[390,844],[320,568]]) {
      await page.setViewportSize({width,height});
      const before = await heights();
      if (layout === 'compact') {
        assert.equal(new Set(before).size, 1);
        assert.ok(before[0] < 64);
      } else {
        assert.ok(before[0] < before[13] && before[13] < before[6]);
        assert.equal(before[5],before[0]);
        assert.equal(before[12],before[6]);
        assert.equal(before[29],before[13]);
      }
      await grid.locator('[data-day="5"]').click();
      assert.deepEqual(await heights(),before);
      await grid.evaluate(node => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const counts = await grid.locator('.month-events').evaluateAll(groups => groups.map(group => {
        const more = group.querySelector('small');
        const hidden = group.querySelectorAll('.event[hidden]').length;
        return [hidden,more.hidden ? 0 : Number(more.textContent.split(' ')[0]),group.scrollHeight-group.clientHeight];
      }));
      assert.ok(counts.length);
      assert.equal(await grid.locator('.month-events:has(.event:only-of-type[hidden])').count(),0);
      if (layout === 'compact' && width === 1366) {
        assert.ok(await grid.locator('[data-day="10"] .event:visible').count() >= 1);
        assert.ok(counts.some(([hidden]) => hidden > 0));
      }
      for (const [hidden,count,extra] of counts) {
        assert.equal(count,hidden);
        assert.ok(extra <= 1, JSON.stringify({width,layout,extra}));
      }
      assert.ok(await grid.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      if (process.env.MONTH_CAPTURE) await page.locator('.calendar').screenshot({path:process.env.MONTH_CAPTURE+'/'+layout+width+'.png'});
      await page.locator('#close-day').click();
      assert.deepEqual(await heights(),before);
    }
  }
});

test('Briefing source names open with keyboard and touch on a narrow display', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:640},hasTouch:true});
  await page.route(/^https?:/, route => route.abort());
  await page.goto(url.href + '&briefing');
  await page.locator('#month-grid .event').first().waitFor();
  await page.locator('[data-day="10"]').tap();
  const footer = page.locator('#day-details .briefing-footer');
  const summary = footer.locator('summary');
  await summary.waitFor();
  assert.equal(await summary.locator('.briefing-dot').count(),4);
  assert.equal(await footer.locator('ul').isVisible(),false);
  await summary.press('Enter');
  assert.match(await footer.locator('ul').innerText(),/calendar.community/);
  assert.ok(await footer.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await summary.tap();
  assert.equal(await footer.locator('ul').isVisible(),false);
});
