// Pass 3 DOM integration test (jsdom, no WebGL needed): drives the real panels.js against index.html markup.
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/<script type="module"[\s\S]*?<\/script>/g, '');
const dom = new JSDOM(html, { url: 'https://local.test/', pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Event = dom.window.Event;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };
const $ = (s) => dom.window.document.querySelector(s);
const $$ = (s) => Array.from(dom.window.document.querySelectorAll(s));
const click = (el) => { if (!el) throw new Error('click: element missing'); el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const { storage } = await import('../src/core/storage.js');
const { account } = await import('../src/core/account.js');
const { settings } = await import('../src/core/settings.js');
const { initPanels } = await import('../src/ui/panels.js');

const toasts = [];
const panels = initPanels({ toast: (t) => toasts.push(t), banner: () => {}, sfx: () => {} });

// ---------- markup injection ----------
ok('shop + quests views injected', !!$('#view-shop') && !!$('#view-quests'));
ok('auth, settings and pack modals injected', !!$('#auth-modal') && !!$('#settings-modal') && !!$('#pack-reveal'));
ok('header starts logged out', $('#account-name').textContent === 'Log In');

// ---------- shop: cars ----------
panels.onRoute('shop');
ok('shop cars tab renders 12 cards', $$('#shop-body .shop-car-card').length === 12, String($$('#shop-body .shop-car-card').length));
const pageLabel = $('#shop-body .shop-page-label')?.textContent || '';
ok('pagination label shows total roster', /Page 1 \/ \d+ · [\d,]+ cars/.test(pageLabel), pageLabel);
const totalCars = Number(((pageLabel.match(/· ([\d,]+) cars/) || [])[1] || '0').replace(/,/g, ''));
ok('roster total 1,000+ in shop', totalCars >= 1000, String(totalCars));
click($('#shop-body [data-shop-act="page"][data-page="2"]'));
ok('next page changes page label', /Page 2 \//.test($('#shop-body .shop-page-label').textContent));

// search
const search = $('#shop-search');
search.value = 'cobra';
search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
await wait(260);
ok('search filters to Cobra Thunderrun', $$('#shop-body .shop-car-card').length >= 1 && $('#shop-body').textContent.includes('Cobra Thunderrun'), String($$('#shop-body .shop-car-card').length));
click($('#shop-body [data-shop-act="page"]') || null);

// buy a car from search result (test profile needs funds: starter wallet cannot afford a 34k car)
const poorBtn = $('#shop-body [data-shop-act="buy-car"][data-car="force-cobra"]');
ok('unaffordable car shows a disabled Buy button', !!poorBtn && poorBtn.disabled);
storage.addCredits(500000);
panels.renderShop();
const buyBtn = $('#shop-body [data-shop-act="buy-car"][data-car="force-cobra"]');
ok('affordable car shows an enabled Buy button', !!buyBtn && !buyBtn.disabled);
const creditsBefore = storage.state.credits;
click(buyBtn);
ok('buying a roster car deducts price and owns it', storage.ownsCar('force-cobra') && storage.state.credits === creditsBefore - 34000, `${creditsBefore} → ${storage.state.credits}`);
ok('purchased car becomes selected', storage.state.selectedCar === 'force-cobra');
ok('purchase toast shown', toasts.some((t) => /purchased/i.test(t.title || '')));

// ---------- shop: engines / turbos / underglow ----------
click($('[data-shop-tab="engine"]'));
ok('engines tab lists 5 engines', $$('#shop-body .shop-row').length === 5 && $('#shop-body').textContent.includes('V12 Sovereign'));
const c0 = storage.state.credits;
click($('#shop-body [data-shop-act="buy-part"][data-kind="engine"][data-id="v10"]'));
ok('buy engine V10 charges 26000 & equips', storage.state.credits === c0 - 26000 && storage.state.inventory.equipped.engine === 'v10', String(storage.state.credits - c0));
ok('equipped chip appears after purchase', $('#shop-body').textContent.includes('Equipped'));

click($('[data-shop-tab="turbo"]'));
ok('turbos tab lists 5 turbos', $$('#shop-body .shop-row').length === 5 && $('#shop-body').textContent.includes('Quad Turbo'));
click($('[data-shop-tab="underglow"]'));
ok('underglow tab lists 9 colours incl. Rainbow premium', $$('#shop-body .shop-row').length === 9 && $('#shop-body').textContent.includes('Rainbow RGB') && $('#shop-body').textContent.includes('Premium'));

// ---------- packs ----------
click($('[data-shop-tab="packs"]'));
ok('packs tab lists 3 packs', $$('#shop-body .pack-card').length === 3);
const c1 = storage.state.credits;
click($('#shop-body [data-shop-act="open-pack"][data-pack="street"]'));
ok('pack reveal opens with 3 cards', !$('#pack-reveal').classList.contains('hidden') && $$('#pack-cards .reveal-card').length === 3);
ok('pack price deducted', storage.state.credits <= c1 - 3500 + 3 * 60000);
await wait(1900);
ok('cards flip (sequence completes)', $$('#pack-cards .reveal-card.flipped').length === 3, String($$('#pack-cards .reveal-card.flipped').length));
click($('#pack-done'));
ok('pack reveal closes and recent pulls shown', $('#pack-reveal').classList.contains('hidden') && $$('#shop-body .recent-card').length >= 3);

// ---------- upgrades ----------
click($('[data-shop-tab="upgrades"]'));
ok('upgrades tab lists 4 parts for the owned car', $$('#shop-body .upgrade-row').length === 4 && $('#shop-body').textContent.includes('Engine Internals'));
const c2 = storage.state.credits;
click($('#shop-body [data-shop-act="buy-upgrade"][data-part="engine"]'));
ok('buying upgrade tier charges 2500', storage.state.credits === c2 - 2500, String(storage.state.credits - c2));

// ---------- auth ----------
click($('#btn-account'));
ok('account button opens auth modal', !$('#auth-modal').classList.contains('hidden'));
click($('[data-auth-tab="signup"]'));
ok('sign-up tab shows required nickname field', !!$('#auth-nick') && /Sign Up/.test($('#auth-title').textContent));
$('#auth-nick').value = 'x';
$('#auth-pass').value = 'abcd';
$('#auth-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
await wait(30);
ok('short nickname shows validation error', /at least 2/i.test($('#auth-msg').textContent), $('#auth-msg').textContent);
$('#auth-nick').value = 'Nitro Queen';
$('#auth-pass').value = 'fastcar1';
$('#auth-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
await wait(80);
ok('sign up creates account + logs in', account.current()?.nickname === 'Nitro Queen');
ok('nickname synced to profile + header', storage.state.name === 'Nitro Queen' && $('#account-name').textContent === 'Nitro Queen' && $('#auth-body').textContent.includes('Signed in'));
await wait(750);
ok('auth modal closes after signup', $('#auth-modal').classList.contains('hidden'));

// ---------- quests ----------
panels.onRoute('quests');
ok('quest board has 3 cadence columns × 3 quests', $$('#quest-board .quest-col').length === 3 && $$('#quest-board .quest-card').length === 9);
ok('quest timers displayed', $$('#quest-board .quest-timer').every((e) => /⏱/.test(e.textContent)));
const t0 = toasts.length;
const crBeforeClaim = storage.state.credits;
const doneList = panels.trackRace({ pos: 1, driftXp: 4000, distance: 4000 }, { crashes: 0, shortcuts: 3, nitro: 20 });
ok('trackRace completes some quests', doneList.length >= 1, 'done=' + doneList.length);
const badge = $('#quests-badge');
ok('header quest badge shows claimable count', !badge.classList.contains('hidden') && Number(badge.textContent) >= 1, badge.textContent);
panels.onRoute('quests');
const claimBtn = $('#quest-board [data-quest-claim]');
ok('claim button rendered for a completed quest', !!claimBtn);
click(claimBtn);
ok('claiming quest adds credits', storage.state.credits > crBeforeClaim, `${crBeforeClaim} → ${storage.state.credits}`);
ok('claim removes button / marks claimed', !!$('#quest-board .claimed-chip'));
ok('claim toast shown', toasts.length > t0);

// ---------- settings ----------
click($('#btn-settings'));
ok('settings modal opens', !$('#settings-modal').classList.contains('hidden'));
const ep = $('#set-epilepsy');
ep.checked = true;
ep.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
ok('epilepsy toggle updates settings + body class', settings.all.epilepsy === true && dom.window.document.body.classList.contains('epilepsy-safe'));
click($('[data-quality="low"]'));
ok('quality preset switches to low', settings.all.quality === 'low' && $('[data-quality="low"]').classList.contains('active'));
const steer = $('#set-steer');
steer.value = '1.5';
steer.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
ok('steering sensitivity slider updates settings', Math.abs(settings.all.steerSens - 1.5) < 1e-9);
const vol = $('#set-vol-music');
vol.value = '0.25';
vol.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
ok('music slider updates volume', Math.abs(settings.all.volumes.music - 0.25) < 1e-9);
// keybind capture
click($('[data-keybind="drift"]'));
ok('keybind button enters capture mode', /Press a key/.test($('[data-keybind="drift"]').textContent));
dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true }));
ok('keybind captured KeyQ for drift', settings.all.keybinds.drift === 'KeyQ', settings.all.keybinds.drift);
click($('#set-reset-keys'));
ok('reset keybinds restores Space drift / ShiftLeft nitro', settings.all.keybinds.drift === 'Space' && settings.all.keybinds.nitro === 'ShiftLeft');
$('#set-nickname').value = 'Apex Racer';
click($('#set-nickname-save'));
ok('nickname change in settings updates account + header', account.current()?.nickname === 'Apex Racer' && $('#account-name').textContent === 'Apex Racer');
// persistence
settings.reload();
ok('settings persisted (epilepsy on, quality low)', settings.all.epilepsy === true && settings.all.quality === 'low');

// ---------- logout ----------
click($('#btn-account'));
click($('#auth-logout'));
ok('logout clears session + header', account.current() === null && $('#account-name').textContent === 'Log In');

// ---------- shop: era filter, year sort and 1,000+ roster total ----------
click($('[data-shop-tab="cars"]'));
const eraSel = $('#shop-era');
ok('shop has an era filter with "all" + six eras', !!eraSel && eraSel.options.length === 7, eraSel ? String(eraSel.options.length) : 'missing');
const sortSel = $('#shop-sort');
ok('shop sort offers year ascending & descending', !!sortSel && !!sortSel.querySelector('option[value="year-asc"]') && !!sortSel.querySelector('option[value="year-desc"]'));
const s2 = $('#shop-search');
s2.value = '';
s2.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
await wait(260);
const totalAll = ($('#shop-body .shop-page-label') || {}).textContent || '';
ok('cars tab reports 1,000+ cars in total', /1,\d{3} cars/.test(totalAll), totalAll);
$('#shop-era').value = 'pioneer';
$('#shop-era').dispatchEvent(new dom.window.Event('change', { bubbles: true }));
await wait(30);
const pioneerCards = $$('#shop-body .shop-car-card');
ok('era filter narrows the list to pioneer cars (1900–1949)', pioneerCards.length > 0 && pioneerCards.every((c) => { const m = c.textContent.match(/· (19\d\d) ·/); return m && +m[1] <= 1949; }), `${pioneerCards.length} cards`);
ok('era label shown on car cards', $('#shop-body').textContent.includes('Pioneers'));
const pLabel = ($('#shop-body .shop-page-label') || {}).textContent || '';
ok('era filter reports a smaller total than the full roster', /(\d+) cars/.test(pLabel) && +pLabel.match(/(\d+) cars/)[1] < 1000, pLabel);
$('#shop-sort').value = 'year-asc';
$('#shop-sort').dispatchEvent(new dom.window.Event('change', { bubbles: true }));
await wait(30);
const firstCard = $('#shop-body .shop-car-card');
const fy = firstCard ? firstCard.textContent.match(/· (19\d\d) ·/) : null;
ok('year-asc sort puts the oldest pioneer car first', !!fy && +fy[1] <= 1910, firstCard ? firstCard.textContent.replace(/\s+/g, ' ').slice(0, 70) : 'none');
$('#shop-era').value = 'all';
$('#shop-era').dispatchEvent(new dom.window.Event('change', { bubbles: true }));
await wait(20);
ok('clearing the era filter restores the full roster', /1,\d{3} cars/.test(($('#shop-body .shop-page-label') || {}).textContent || ''));

console.log(`\nPass 3 DOM harness: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
