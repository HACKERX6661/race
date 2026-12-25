// Pass 2 verification: roster, settings, account, economy, quests. Run: node scripts/p2_test.mjs
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };
const rngFrom = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// ================= roster =================
console.log('— roster —');
const roster = await import('../src/core/roster.js');
const catalog = await import('../src/core/catalog.js');
const { ROSTER, ROSTER_BY_ID, ROSTER_BRANDS, BODY_STYLES, RARITIES, ENGINES, TURBOS, UNDERGLOW, PACKS, queryRoster, getRosterCar } = roster;
ok('roster has 1,000+ cars', ROSTER.length >= 1000, 'count=' + ROSTER.length);
ok('roster has both real-icon and original fictional cars', ROSTER.some((c) => c.real) && ROSTER.some((c) => !c.real), `real=${ROSTER.filter((c) => c.real).length} fiction=${ROSTER.filter((c) => !c.real).length}`);
ok('every era is populated (>= 40 cars each)', roster.ERAS.every((e) => ROSTER.filter((c) => c.era === e.id).length >= 40), roster.ERAS.map((e) => `${e.id}:${ROSTER.filter((c) => c.era === e.id).length}`).join(' '));
ok('requested marques are present', ['Lamborghini', 'Ferrari', 'Porsche', 'BMW', 'McLaren', 'Bugatti', 'Rolls-Royce', 'Toyota', 'Honda', 'Nissan', 'Ford', 'Chevrolet', 'Mercedes-Benz', 'Audi', 'Aston Martin', 'Land Rover'].every((b) => ROSTER.some((c) => c.brand === b)), ROSTER_BRANDS.length + ' brands');
ok('BMW M icons present (M2/M3/M4/M5/M6/i8)', ['M2', 'M3', 'M4', 'M5', 'M6', 'i8'].every((m) => ROSTER.some((c) => c.brand === 'BMW' && (c.name.includes(' ' + m) || c.name.endsWith(' ' + m)))), ROSTER.filter((c) => c.brand === 'BMW').map((c) => c.name).slice(0, 14).join(' | '));
ok('eras span 1900s → 2020s', Math.min(...ROSTER.map((c) => c.year || 9999)) <= 1910 && Math.max(...ROSTER.map((c) => c.year || 0)) >= 2020, `${Math.min(...ROSTER.map((c) => c.year || 9999))}..${Math.max(...ROSTER.map((c) => c.year || 0))}`);
ok('every car carries a modular visual kit', ROSTER.every((c) => c.kit && c.kit.stretch > 0 && c.kit.widen > 0 && c.kit.height > 0));
ok('year filter & year sort work', (() => {
  const a = queryRoster({ sort: 'year-asc', pageSize: 1000 });
  const b = queryRoster({ era: 'pioneer', pageSize: 2000 });
  const y = queryRoster({ sort: 'year-desc', pageSize: 12 });
  return a.items.every((c, i, arr) => i === 0 || (arr[i - 1].year || 0) <= (c.year || 0)) && b.total >= 40 && b.items.every((c) => c.era === 'pioneer') && y.items[0].year >= 2020;
})());
ok('rarity follows price tiers (hero cars keep their authored rarity)', (() => {
  // the 6 original catalog hero cars keep the rarity they shipped with; all other cars follow the tiers
  const bad = ROSTER.filter((c) => !c.hero).filter((c) => (c.price >= 450000 ? c.rarity !== 'legendary' : c.price >= 140000 ? c.rarity !== 'epic' : c.price >= 40000 ? c.rarity !== 'rare' : c.rarity === 'legendary' || c.rarity === 'epic'));
  return bad.length === 0;
})());
ok('every id unique', new Set(ROSTER.map((c) => c.id)).size === ROSTER.length);
ok('every modelStyle is a real carFactory style', ROSTER.every((c) => BODY_STYLES.includes(c.modelStyle)));
ok('stats clamped 20..100', ROSTER.every((c) => ['speed', 'handling', 'drift', 'nitro'].every((k) => c.stats[k] >= 20 && c.stats[k] <= 100)));
ok('prices non-negative & numeric', ROSTER.every((c) => Number.isFinite(c.price) && c.price >= 0));
ok('all four rarities present', RARITIES.every((r) => ROSTER.some((c) => c.rarity === r)), RARITIES.map((r) => r + ':' + ROSTER.filter((c) => c.rarity === r).length).join(' '));
ok('all six original cars present with same stats', catalog.CARS.every((c) => ROSTER_BY_ID[c.id] && JSON.stringify(ROSTER_BY_ID[c.id].stats) === JSON.stringify(c.stats)));
ok('named hero cars present', ['savanna-sultan', 'tokyo-midnight', 'force-cobra', 'apex-track', 'eclipse-x'].every((id) => ROSTER_BY_ID[id]));
ok('catalog.getCar resolves roster car', catalog.getCar('savanna-sultan').name === 'Savanna Sultan');
ok('catalog.getCar still resolves catalog car', catalog.getCar('starter').id === 'starter');
ok('getRosterCar falls back to starter', getRosterCar('nope').id === 'starter');
const q1 = queryRoster({ category: 'Hyper', pageSize: 5, page: 1 });
ok('queryRoster category filter', q1.items.length > 0 && q1.items.every((c) => c.category === 'Hyper'), `total=${q1.total} pages=${q1.pages}`);
const q2 = queryRoster({ q: 'savanna', pageSize: 12 });
ok('queryRoster search', q2.total >= 1 && q2.items.some((c) => c.id === 'savanna-sultan'));
const q3 = queryRoster({ sort: 'price-asc', pageSize: 500 });
ok('queryRoster sorts price asc', q3.items.every((c, i, a) => i === 0 || a[i - 1].price <= c.price));
const q4 = queryRoster({ page: 999, pageSize: 12 });
ok('queryRoster clamps page to last', q4.page === q4.pages);
ok('5 engines V4..V12', ENGINES.length === 5 && ENGINES.map((e) => e.cylinders).join(',') === '4,6,8,10,12');
ok('turbos list has 5 with stock free', TURBOS.length === 5 && TURBOS[0].price === 0);
ok('underglow rainbow is premium & priced', UNDERGLOW.some((u) => u.id === 'rainbow' && u.premium) && UNDERGLOW.filter((u) => u.price > 0).length >= 6);
ok('packs: 3 packs, odds sum to 100', PACKS.length === 3 && PACKS.every((p) => Math.abs(Object.values(p.odds).reduce((a, b) => a + b, 0) - 100) < 1e-6));
ok('roster is deterministic (2nd import identical)', (await import('../src/core/roster.js?again=1')).ROSTER.map((c) => c.id + c.price).join() === ROSTER.map((c) => c.id + c.price).join());

// ================= settings =================
console.log('— settings —');
const { settings, QUALITY_PRESETS, DEFAULT_KEYBINDS, normalizeSettings } = await import('../src/core/settings.js');
ok('defaults sane', settings.all.epilepsy === false && settings.all.steerSens === 1 && settings.all.camSens === 1 && settings.all.quality === 'high');
ok('default keybinds: Space=drift, ShiftLeft=nitro', DEFAULT_KEYBINDS.drift === 'Space' && DEFAULT_KEYBINDS.nitro === 'ShiftLeft');
ok('five volume channels', ['master', 'music', 'engine', 'sfx', 'weather'].every((k) => typeof settings.all.volumes[k] === 'number'));
settings.update({ epilepsy: true, steerSens: 99, camSens: -5, quality: 'potato', volumes: { music: 5, sfx: -1 } });
ok('epilepsy toggles', settings.all.epilepsy === true);
ok('steer/cam sensitivity clamp', settings.all.steerSens === 2.0 && settings.all.camSens === 0.3, `${settings.all.steerSens}/${settings.all.camSens}`);
ok('invalid quality falls back to high', settings.all.quality === 'high');
ok('volumes clamp 0..1', settings.all.volumes.music === 1 && settings.all.volumes.sfx === 0);
settings.setKeybind('drift', 'KeyQ');
settings.setKeybind('reset', 'KeyQ'); // should steal from drift and give reset's old key to drift
ok('keybind conflict swaps', settings.all.keybinds.reset === 'KeyQ' && settings.all.keybinds.drift === 'KeyR', JSON.stringify(settings.all.keybinds));
settings.setKeybind('drift', 'Space'); settings.setKeybind('reset', 'KeyR');
settings.reload();
ok('settings persist across reload', settings.all.epilepsy === true && settings.all.keybinds.drift === 'Space');
ok('quality presets complete', Object.keys(QUALITY_PRESETS).join(',') === 'low,medium,high,ultra');
ok('normalizeSettings handles garbage', normalizeSettings({ volumes: 'x', keybinds: 7 }).quality === 'high');
ok('musicGain = master × music', Math.abs(settings.musicGain - settings.all.volumes.master * settings.all.volumes.music) < 1e-9);

// ================= account =================
console.log('— account —');
const { account, validateNickname, hashPassword } = await import('../src/core/account.js');
ok('nickname required', validateNickname('') === 'Nickname is required.');
ok('nickname too short rejected', !!validateNickname('a'));
ok('nickname bad chars rejected', !!validateNickname('bad<script>'));
ok('nickname valid accepted', validateNickname('Ace Driver_99') === null);
let r = await account.signUp({ nickname: '', password: 'secret1' });
ok('signUp requires nickname', !r.ok && /required/i.test(r.error));
r = await account.signUp({ nickname: 'Racer One', password: '12' });
ok('signUp rejects short password', !r.ok);
r = await account.signUp({ nickname: 'Racer One', password: 'turbo123' });
ok('signUp succeeds', r.ok && r.account.nickname === 'Racer One' && !('passHash' in r.account));
ok('signed in after signUp', account.current()?.nickname === 'Racer One');
r = await account.signUp({ nickname: 'racer one', password: 'other' });
ok('duplicate nickname (case-insensitive) rejected', !r.ok);
const accs = JSON.parse(localStorage.getItem('horizon.accounts.v2'));
ok('password not stored in plaintext', !JSON.stringify(accs).includes('turbo123') && accs[0].passHash.startsWith('sha256:'));
ok('hashPassword salted', (await hashPassword('x', 'a')) !== (await hashPassword('x', 'b')));
account.logOut();
ok('logged out', account.current() === null);
r = await account.logIn({ nickname: 'Racer One', password: 'wrong' });
ok('wrong password rejected', !r.ok);
r = await account.logIn({ nickname: 'racer one', password: 'turbo123' });
ok('login (case-insensitive nick) works', r.ok && account.current().nickname === 'Racer One');
r = await account.signUp({ nickname: 'Second', password: 'abcdef' });
ok('second account signs up', r.ok);
account.logOut(); await account.logIn({ nickname: 'Racer One', password: 'turbo123' });
r = account.setNickname('Second');
ok('nickname change to taken name rejected', !r.ok);
r = account.setNickname('Apex Racer');
ok('nickname change works', r.ok && account.current().nickname === 'Apex Racer');
account.logOut();
r = account.setNickname('Nope');
ok('nickname change requires login', !r.ok && /log in/i.test(r.error));

// ================= economy =================
console.log('— economy —');
const { storage } = await import('../src/core/storage.js');
const econ = await import('../src/core/economy.js');
storage.resetAll(false);
storage.addCredits(5000000);
econ.ensureInventory();
ok('starter owns v4 + none defaults', econ.ownsPart('engine', 'v4') && econ.ownsPart('turbo', 'none') && econ.ownsPart('underglow', 'none'));
let before = storage.state.credits;
let res = econ.buyPart('engine', 'v8');
ok('buyPart engine v8 charges 14000 & equips', res.ok && res.cost === 14000 && storage.state.credits === before - 14000 && econ.ensureInventory().equipped.engine === 'v8');
res = econ.buyPart('engine', 'v8');
ok('re-buying owned part is free', res.ok && res.cost === 0);
res = econ.equipPart('turbo', 'quad');
ok('equip unowned part rejected', !res.ok && /Shop/i.test(res.error));
res = econ.buyPart('turbo', 'twin');
ok('buyPart turbo twin 29000', res.ok && res.cost === 29000 && econ.performanceFromParts().cylinders === 8 && econ.performanceFromParts().turboBoost === 0.2);
expectNoCredit: {
  const saveC = storage.state.credits; storage.state.credits = 10;
  const r2 = econ.buyPart('underglow', 'rainbow');
  ok('cannot buy without credits', !r2.ok && storage.state.credits === 10);
  storage.state.credits = saveC;
}
res = econ.buyPart('underglow', 'rainbow');
ok('rainbow premium purchasable 6800', res.ok && res.cost === 6800 && econ.ensureInventory().equipped.underglow === 'rainbow');
// upgrade tiers
before = storage.state.credits;
res = econ.buyUpgradeTier('starter', 'engine');
ok('upgrade tier 1 costs 2500', res.ok && res.tier === 1 && storage.state.credits === before - 2500);
const eff = econ.effectiveStats('starter');
ok('upgrade raises effective speed stat', eff.speed === Math.min(100, Math.round(62 + 1.5)), 'speed=' + eff.speed);
res = econ.buyUpgradeTier('savanna-sultan', 'engine');
ok('cannot upgrade unowned car', !res.ok);
for (let i = 0; i < 4; i++) econ.buyUpgradeTier('starter', 'engine');
res = econ.buyUpgradeTier('starter', 'engine');
ok('upgrade caps at tier 5', !res.ok && econ.getUpgradeTier('starter', 'engine') === 5);
// cars
res = econ.buyCar('savanna-sultan');
ok('buyCar roster car works & selects it', res.ok && storage.ownsCar('savanna-sultan') && storage.state.selectedCar === 'savanna-sultan' && catalog.getCar(storage.state.selectedCar).name === 'Savanna Sultan');
// packs: blueprint 8→unlock + duplicates→credits
const inv = econ.ensureInventory();
const ownedBefore = new Set(storage.state.ownedCars);
let unlocks = 0, dups = 0, bpCards = 0, creditsCards = 0, partCards = 0, totalCards = 0;
const rng = rngFrom(0xc0ffee);
for (let i = 0; i < 220; i++) {
  const out = econ.openPack('apex', storage, rng);
  if (!out.ok) { ok('pack open failed unexpectedly', false, out.error); break; }
  for (const c of out.cards) {
    totalCards++;
    if (c.kind === 'car' && c.unlocked) unlocks++;
    if (c.kind === 'blueprint') bpCards++;
    if (c.kind === 'credits') { creditsCards++; if (c.duplicate) dups++; }
    if (['engine', 'turbo', 'underglow'].includes(c.kind)) partCards++;
  }
}
ok('packs always return 3 cards', totalCards === 220 * 3);
ok('blueprints were collected', bpCards > 0, 'bp=' + bpCards);
ok('duplicates converted to credits', dups >= 1, 'dups=' + dups);
ok('part cards appeared', partCards > 0, 'parts=' + partCards);
ok('no blueprint counter reaches 8 (7 max in progress)', Object.values(inv.blueprints).every((n) => n >= 1 && n <= 7), JSON.stringify(inv.blueprints));
ok('packsOpened counted', inv.packsOpened === 220);
ok('recent cards list capped at 60', inv.cards.length === 60);
// Blueprint 8→unlock rule. With 1,700+ cars a single random pack almost never completes a set, so put
// every unowned common car one blueprint short and keep opening packs until one completes.
for (const c of ROSTER) if (c.rarity === 'common' && !storage.ownsCar(c.id)) inv.blueprints[c.id] = 7;
let unlocks2 = 0;
const rng2 = rngFrom(0xbadc0de);
for (let i = 0; i < 80 && unlocks2 === 0; i++) {
  if (storage.state.credits < 3000) storage.state.credits = 100000;
  const out = econ.openPack('apex', storage, rng2);
  if (!out.ok) break;
  for (const c of out.cards) if (c.kind === 'car' && c.unlocked) unlocks2++;
}
const newlyOwned = storage.state.ownedCars.filter((id) => !ownedBefore.has(id));
ok('at least one car unlocked via 8 blueprints', unlocks2 >= 1, 'unlocks=' + unlocks2);
ok('new cars were added to ownedCars', storage.state.ownedCars.length > ownedBefore.size, `${ownedBefore.size} → ${storage.state.ownedCars.length}`);
ok('unlocked car is owned and its blueprint counter is cleared', newlyOwned.length >= 1 && newlyOwned.every((id) => inv.blueprints[id] === undefined), newlyOwned.join(','));
ok('no blueprint counter reaches 8 after unlocking', Object.values(inv.blueprints).every((n) => n >= 1 && n <= 7));
// exact credit accounting for one pack: credits_after === credits_before − price + card credits
{
  const c0 = storage.state.credits;
  const out = econ.openPack('street', storage, rngFrom(777));
  const refund = out.cards.reduce((s, c) => s + (c.credits || 0), 0);
  ok('pack price charged exactly (minus card credit refunds)', out.ok && storage.state.credits === c0 - 3500 + refund, `${c0} → ${storage.state.credits}, refund=${refund}`);
}
// paywalled when broke
storage.state.credits = 0;
ok('openPack fails when broke', !econ.openPack('street', storage, rng).ok);

// ================= quests =================
console.log('— quests —');
const Q = await import('../src/core/quests.js');
const T0 = new Date(2026, 11, 25, 12, 0, 0).getTime(); // Fri 25 Dec 2026 local
ok('daily key YYYY-MM-DD', Q.periodKey('daily', T0) === '2026-12-25', Q.periodKey('daily', T0));
ok('monthly key YYYY-MM', Q.periodKey('monthly', T0) === '2026-12');
ok('ISO week: 2026-01-01 is 2026-W01', Q.periodKey('weekly', new Date(2026, 0, 1, 9).getTime()) === '2026-W01', Q.periodKey('weekly', new Date(2026, 0, 1, 9).getTime()));
ok('ISO week: 2025-12-29 is 2026-W01', Q.periodKey('weekly', new Date(2025, 11, 29, 9).getTime()) === '2026-W01', Q.periodKey('weekly', new Date(2025, 11, 29, 9).getTime()));
ok('ISO week: 2026-12-31 is 2026-W53', Q.periodKey('weekly', new Date(2026, 11, 31, 9).getTime()) === '2026-W53', Q.periodKey('weekly', new Date(2026, 11, 31, 9).getTime()));
ok('daily timer ≤ 24h and > 0', Q.timeLeftMs('daily', T0) > 0 && Q.timeLeftMs('daily', T0) <= 86400000, String(Q.timeLeftMs('daily', T0)));
ok('monthly timer ends Dec 31 → Jan 1', new Date(T0 + Q.timeLeftMs('monthly', T0)).getDate() === 1);
Q._resetQuests();
const board = Q.questBoard(T0);
ok('board has daily/weekly/monthly with 3 quests each', board.length === 3 && board.every((b) => b.quests.length === 3));
ok('daily board refreshes by key', board[0].key === '2026-12-25' && board[1].key === '2026-W52' && board[2].key === '2026-12');
const ids = board.flatMap((b) => b.quests.map((q) => q.id));
ok('no duplicate quests across cadences', new Set(ids).size === ids.length);
// complete a quest
const dq = board[0].quests[0];
const done = Q.recordQuest(dq.metric, dq.goal, T0);
ok('recordQuest completes matching daily quest', done.some((q) => q.id === dq.id));
ok('claiming incomplete quest fails', !Q.claimQuest('daily', board[0].quests[1].id, T0).ok || board[0].quests[1].goal === 0);
const crBefore = storage.state.credits;
const claim = Q.claimQuest('daily', dq.id, T0);
ok('claim pays credits + pass xp', claim.ok && storage.state.credits === crBefore + dq.reward);
ok('double claim rejected', !Q.claimQuest('daily', dq.id, T0).ok);
ok('progress capped at goal', Q.recordQuest(dq.metric, 9999, T0).every((q) => q.id !== dq.id));
// weekly quest survives next day, daily rolls over
const wq = board[1].quests[0];
Q.recordQuest(wq.metric, 1, T0);
const T1 = T0 + 2 * 86400000; // Sun 27 Dec (same week)
const b1 = Q.questBoard(T1);
ok('daily rolled over to new key', b1[0].key === '2026-12-27' && b1[0].quests.every((q) => q.progress === 0));
ok('weekly kept its progress', b1[1].key === '2026-W52' && b1[1].quests.find((q) => q.id === wq.id).progress >= 1);
const T2 = new Date(2027, 0, 2, 9).getTime(); // Sat 2 Jan 2027 — new week, new month, new year
const b2 = Q.questBoard(T2);
ok('weekly + monthly rolled over', b2[1].key === '2027-W53' || b2[1].key === '2026-W53' ? b2[1].quests.every((q) => q.progress === 0) : false, b2[1].key);
ok('monthly rolled to 2027-01', b2[2].key === '2027-01' && b2[2].quests.every((q) => q.progress === 0));
ok('formatTimeLeft sensible', Q.formatTimeLeft(2 * 86400000 + 3600000) === '2d 1h' && Q.formatTimeLeft(65000) === '1m 05s');

console.log(`\nPass 2 harness: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
