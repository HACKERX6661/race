// Shop, Quests, Account and Settings panels. Self-contained: builds its own views + modals,
// binds its own events and talks to the core modules (roster, economy, account, settings, quests).
import { storage } from '../core/storage.js';
import {
  RARITIES, RARITY_INFO, CATEGORIES, ERAS, ENGINES, TURBOS, UNDERGLOW, PACKS, queryRoster, getRosterCar,
  BLUEPRINTS_TO_UNLOCK, UPGRADE_PARTS, UPGRADE_TIER_MAX, upgradeCost,
} from '../core/roster.js';
import * as econ from '../core/economy.js';
import { account, validateNickname } from '../core/account.js';
import { settings, QUALITY_PRESETS, KEYBIND_LABELS, DEFAULT_KEYBINDS } from '../core/settings.js';
import * as quests from '../core/quests.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();
const $id = (id) => document.getElementById(id);

const PARTS_TABS = [
  { key: 'engine', label: 'Engines', list: ENGINES, unit: (e) => `${e.cylinders} cyl · +${Math.round(e.power * 100)}% power` },
  { key: 'turbo', label: 'Turbos', list: TURBOS, unit: (t) => `${t.id === 'none' ? 'Stock' : `+${Math.round(t.boost * 100)}% power`} · spool ${t.spool ? Math.round((1 - t.spool) * 100) + '%' : '—'}` },
  { key: 'underglow', label: 'Underglow', list: UNDERGLOW, unit: (u) => (u.premium ? 'Premium RGB' : u.price ? 'Neon under-light' : 'Stock') },
];

const state = {
  shopTab: 'cars',
  q: '', category: 'all', rarity: 'all', era: 'all', sort: 'price-asc', page: 1,
  authMode: 'login',
  questTimer: null,
  route: 'menu',
  capturing: null,
};

let opts = {};
let els = {};

// =====================================================================
// Markup injection
// =====================================================================
function injectMarkup() {
  const shell = $id('app-shell');
  if (!shell || $id('view-shop')) return;

  const shop = document.createElement('section');
  shop.id = 'view-shop';
  shop.className = 'view view-shop hidden';
  shop.setAttribute('aria-label', 'Shop');
  shop.innerHTML = `
    <div class="panel-shell shop-shell">
      <div class="section-head">
        <div>
          <div class="tiny-label">Horizon Shop</div>
          <h2 class="panel-title">Shop</h2>
          <p class="panel-sub">Cars, engines, turbos, underglow and card packs. Engines and turbos are sold here only.</p>
        </div>
        <div class="shop-wallet"><span class="tiny-label">Balance</span><strong id="shop-balance">0</strong><span>cr</span></div>
      </div>
      <div id="shop-tabs" class="shop-tabs" role="tablist" aria-label="Shop categories">
        <button class="shop-tab active" data-shop-tab="cars" role="tab" type="button">Cars</button>
        <button class="shop-tab" data-shop-tab="engine" role="tab" type="button">Engines</button>
        <button class="shop-tab" data-shop-tab="turbo" role="tab" type="button">Turbos</button>
        <button class="shop-tab" data-shop-tab="underglow" role="tab" type="button">Underglow</button>
        <button class="shop-tab" data-shop-tab="packs" role="tab" type="button">Packs &amp; Cards</button>
        <button class="shop-tab" data-shop-tab="upgrades" role="tab" type="button">Upgrades</button>
      </div>
      <div id="shop-body" class="shop-body"></div>
    </div>`;
  shell.insertBefore(shop, $id('toast-stack') || null);

  const questsEl = document.createElement('section');
  questsEl.id = 'view-quests';
  questsEl.className = 'view view-quests hidden';
  questsEl.setAttribute('aria-label', 'Quests');
  questsEl.innerHTML = `
    <div class="panel-shell quests-shell">
      <div class="section-head">
        <div>
          <div class="tiny-label">Objectives</div>
          <h2 class="panel-title">Quests</h2>
          <p class="panel-sub">Daily, weekly and monthly challenges. Progress is tracked automatically while you race; rewards are credits plus Horizon Pass XP.</p>
        </div>
      </div>
      <div id="quest-board" class="quest-board"></div>
    </div>`;
  shell.insertBefore(questsEl, $id('toast-stack') || null);

  // ---- modals ----
  const modals = document.createElement('div');
  modals.id = 'panels-modals';
  modals.innerHTML = `
    <div id="auth-modal" class="modal-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <div class="panel auth-panel">
        <button class="modal-close" type="button" data-close="auth" aria-label="Close">×</button>
        <div id="auth-body"></div>
      </div>
    </div>
    <div id="settings-modal" class="modal-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div class="panel settings-panel">
        <button class="modal-close" type="button" data-close="settings" aria-label="Close">×</button>
        <div id="settings-body"></div>
      </div>
    </div>
    <div id="pack-reveal" class="modal-overlay hidden pack-reveal" role="dialog" aria-modal="true" aria-labelledby="pack-title">
      <div class="pack-stage">
        <div class="tiny-label">Pack opened</div>
        <h2 id="pack-title" class="panel-title">Cards</h2>
        <div id="pack-cards" class="pack-cards"></div>
        <div class="pack-actions"><button id="pack-done" class="btn-primary" type="button">Collect all</button></div>
      </div>
    </div>`;
  shell.appendChild(modals);
}

// =====================================================================
// Header (account button + quest badge)
// =====================================================================
export function refreshHeader() {
  const cur = account.current();
  const nameEl = $id('account-name');
  if (nameEl) nameEl.textContent = cur ? cur.nickname : 'Log In';
  const accBtn = $id('btn-account');
  if (accBtn) {
    accBtn.classList.toggle('logged-in', !!cur);
    accBtn.setAttribute('aria-label', cur ? `Account: ${cur.nickname}` : 'Log in or sign up');
  }
  const badge = $id('quests-badge');
  if (badge) {
    let n = 0;
    try { n = quests.claimableCount(); } catch { n = 0; }
    badge.textContent = String(n);
    badge.classList.toggle('hidden', n <= 0);
  }
}

// =====================================================================
// SHOP
// =====================================================================
function statBar(label, value) {
  return `<div class="scc-stat"><span>${label}</span><div class="scc-bar"><i style="width:${Math.max(0, Math.min(100, value))}%"></i></div><b>${Math.round(value)}</b></div>`;
}

function renderShop() {
  if (!els.shopBody) return;
  const bal = $id('shop-balance');
  if (bal) bal.textContent = fmt(storage.state.credits);
  document.querySelectorAll('#shop-tabs .shop-tab').forEach((b) => b.classList.toggle('active', b.dataset.shopTab === state.shopTab));
  if (state.shopTab === 'cars') renderCarsTab();
  else if (state.shopTab === 'packs') renderPacksTab();
  else if (state.shopTab === 'upgrades') renderUpgradesTab();
  else renderPartsTab(state.shopTab);
}

function renderCarsTab() {
  const inv = econ.ensureInventory();
  const out = queryRoster({ q: state.q, category: state.category, rarity: state.rarity, era: state.era || 'all', sort: state.sort, page: state.page, pageSize: 12 });
  state.page = out.page;
  const cats = ['all', ...CATEGORIES];
  const cards = out.items.map((c) => {
    const owned = storage.ownsCar(c.id);
    const selected = storage.state.selectedCar === c.id;
    const bp = inv.blueprints[c.id] | 0;
    const info = RARITY_INFO[c.rarity] || RARITY_INFO.common;
    return `
      <article class="shop-car-card rarity-${c.rarity}">
        <div class="scc-top">
          <span class="scc-brand">${esc(c.brand || 'Horizon')}${c.hero ? ' · ★ HERO' : ''}</span>
          <span class="rarity-chip r-${c.rarity}">${info.label}</span>
        </div>
        <h3 class="scc-name">${esc(c.name)}</h3>
        <p class="scc-class">${esc(c.carClass)} · ${c.year || ''}${c.eraLabel ? ` · <span class="scc-era">${esc(c.eraLabel)}</span>` : ''}</p>
        <div class="scc-stats">
          ${statBar('Speed', c.stats.speed)}${statBar('Handling', c.stats.handling)}${statBar('Drift', c.stats.drift)}${statBar('Nitro', c.stats.nitro)}
        </div>
        ${bp > 0 && !owned ? `<div class="bp-track" title="Collect ${BLUEPRINTS_TO_UNLOCK} blueprints to unlock this car">${Array.from({ length: BLUEPRINTS_TO_UNLOCK }, (_, i) => `<i class="${i < bp ? 'on' : ''}"></i>`).join('')}<span>${bp}/${BLUEPRINTS_TO_UNLOCK} blueprints</span></div>` : ''}
        <div class="scc-foot">
          <span class="scc-price">${owned ? 'Owned' : `${fmt(c.price)} cr`}</span>
          ${owned
            ? `<button class="btn btn-sm ${selected ? '' : 'btn-primary'}" type="button" data-shop-act="select" data-car="${c.id}" ${selected ? 'disabled' : ''}>${selected ? 'Selected' : 'Select'}</button>`
            : `<button class="btn btn-sm btn-primary" type="button" data-shop-act="buy-car" data-car="${c.id}" ${storage.state.credits < c.price ? 'disabled' : ''}>Buy</button>`}
        </div>
      </article>`;
  }).join('');

  els.shopBody.innerHTML = `
    <div class="shop-toolbar">
      <input id="shop-search" class="shop-search" type="search" placeholder="Search cars — brand, model, class…" value="${esc(state.q)}" aria-label="Search cars" />
      <select id="shop-cat" class="shop-select" aria-label="Category">${cats.map((c) => `<option value="${c}" ${state.category === c ? 'selected' : ''}>${c === 'all' ? 'All categories' : c}</option>`).join('')}</select>
      <select id="shop-rarity" class="shop-select" aria-label="Rarity"><option value="all" ${state.rarity === 'all' ? 'selected' : ''}>All rarities</option>${RARITIES.map((r) => `<option value="${r}" ${state.rarity === r ? 'selected' : ''}>${RARITY_INFO[r].label}</option>`).join('')}</select>
      <select id="shop-era" class="shop-select" aria-label="Era"><option value="all" ${(state.era || 'all') === 'all' ? 'selected' : ''}>All eras</option>${ERAS.map((e) => `<option value="${e.id}" ${state.era === e.id ? 'selected' : ''}>${esc(e.label)}</option>`).join('')}</select>
      <select id="shop-sort" class="shop-select" aria-label="Sort">
        ${[['price-asc', 'Price: low → high'], ['price-desc', 'Price: high → low'], ['speed-desc', 'Top speed'], ['power-desc', 'Overall rating'], ['rarity-desc', 'Rarity'], ['year-desc', 'Year: newest → oldest'], ['year-asc', 'Year: oldest → newest'], ['name-asc', 'Name A → Z']].map(([v, l]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="shop-grid">${cards || '<p class="shop-empty">No cars match that search. Try clearing the filters.</p>'}</div>
    <div class="shop-pager">
      <button class="btn btn-sm" type="button" data-shop-act="page" data-page="${out.page - 1}" ${out.page <= 1 ? 'disabled' : ''}>← Prev</button>
      <span class="shop-page-label">Page ${out.page} / ${out.pages} · ${fmt(out.total)} cars</span>
      <button class="btn btn-sm" type="button" data-shop-act="page" data-page="${out.page + 1}" ${out.page >= out.pages ? 'disabled' : ''}>Next →</button>
    </div>`;
}

function renderPartsTab(kind) {
  const tab = PARTS_TABS.find((t) => t.key === kind);
  if (!tab) return;
  const inv = econ.ensureInventory();
  const listKey = kind === 'engine' ? 'engines' : kind === 'turbo' ? 'turbos' : 'underglow';
  const rows = tab.list.map((item) => {
    const owned = inv[listKey].includes(item.id);
    const equipped = inv.equipped[kind] === item.id;
    let swatch = '';
    if (kind === 'underglow') {
      swatch = item.color === 'rainbow'
        ? '<span class="ug-swatch ug-rainbow" aria-hidden="true"></span>'
        : `<span class="ug-swatch" style="background:${esc(item.color)}" aria-hidden="true"></span>`;
    }
    const action = equipped
      ? '<span class="equipped-chip">Equipped</span>'
      : owned
        ? `<button class="btn btn-sm" type="button" data-shop-act="equip" data-kind="${kind}" data-id="${item.id}">Equip</button>`
        : `<button class="btn btn-sm btn-primary" type="button" data-shop-act="buy-part" data-kind="${kind}" data-id="${item.id}" ${storage.state.credits < item.price ? 'disabled' : ''}>Buy · ${fmt(item.price)} cr</button>`;
    return `
      <div class="shop-row ${equipped ? 'is-equipped' : ''} ${item.premium ? 'is-premium' : ''}">
        <div class="shop-row-main">${swatch}<div><h4>${esc(item.name)}${item.premium ? ' <span class="premium-chip">Premium</span>' : ''}</h4><p>${esc(item.desc || '')}</p></div></div>
        <div class="shop-row-spec">${esc(tab.unit(item))}</div>
        <div class="shop-row-act">${action}</div>
      </div>`;
  }).join('');
  const note = kind === 'engine'
    ? 'Engines change the exhaust note (4 / 6 / 8 / 10 / 12 cylinders), top-end pull and sound. Sold in the Shop only.'
    : kind === 'turbo'
      ? 'Turbos add boost, spool whoosh and power. Sold in the Shop only.'
      : 'Underglow lights the road under your car. Rainbow RGB cycles through the whole spectrum.';
  els.shopBody.innerHTML = `<p class="shop-note">${note}</p><div class="shop-rows">${rows}</div>`;
}

function renderPacksTab() {
  const inv = econ.ensureInventory();
  const packs = PACKS.map((p) => {
    const odds = RARITIES.map((r) => `<div class="odds-row"><span class="rarity-chip r-${r}">${RARITY_INFO[r].label}</span><div class="odds-bar"><i class="r-${r}" style="width:${Math.max(2, p.odds[r])}%"></i></div><b>${p.odds[r]}%</b></div>`).join('');
    return `
      <article class="pack-card" style="--pack:${p.color}">
        <div class="pack-art" aria-hidden="true"><span class="pack-card-back"></span><span class="pack-card-mid"></span><span class="pack-card-front"></span></div>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.desc)}</p>
        <div class="pack-odds">${odds}</div>
        <div class="pack-foot">
          <span class="scc-price">${fmt(p.price)} cr · ${p.cards} cards</span>
          <button class="btn btn-sm btn-primary" type="button" data-shop-act="open-pack" data-pack="${p.id}" ${storage.state.credits < p.price ? 'disabled' : ''}>Open pack</button>
        </div>
      </article>`;
  }).join('');
  const recent = (inv.cards || []).slice(0, 9).map((c) => `<li class="recent-card r-${c.rarity}"><span class="rarity-chip r-${c.rarity}">${RARITY_INFO[c.rarity]?.label || c.rarity}</span><strong>${esc(c.name)}</strong><em>${esc(c.desc || '')}</em></li>`).join('');
  els.shopBody.innerHTML = `
    <p class="shop-note">Each pack rolls ${PACKS[0].cards} cards: car blueprints, parts or credits. Collect <strong>${BLUEPRINTS_TO_UNLOCK} blueprints</strong> for the same car to unlock it. Duplicate cars and parts convert into credits. Packs opened: <strong>${inv.packsOpened}</strong>.</p>
    <div class="pack-grid">${packs}</div>
    <h3 class="shop-subtitle">Recent pulls</h3>
    ${recent ? `<ul class="recent-cards">${recent}</ul>` : '<p class="shop-empty">No pulls yet — open a pack to start collecting blueprints.</p>'}`;
}

function renderUpgradesTab() {
  const cars = storage.state.ownedCars.map((id) => getRosterCar(id)).filter((c) => c && c.id);
  if (!cars.length) { els.shopBody.innerHTML = '<p class="shop-empty">Buy a car first.</p>'; return; }
  const curId = cars.some((c) => c.id === storage.state.selectedCar) ? storage.state.selectedCar : cars[0].id;
  const car = getRosterCar(curId);
  const rows = UPGRADE_PARTS.map((p) => {
    const tier = econ.getUpgradeTier(car.id, p.id);
    const maxed = tier >= UPGRADE_TIER_MAX;
    const cost = upgradeCost(tier);
    const pips = Array.from({ length: UPGRADE_TIER_MAX }, (_, i) => `<i class="${i < tier ? 'on' : ''}"></i>`).join('');
    return `
      <div class="shop-row upgrade-row">
        <div class="shop-row-main"><div><h4>${esc(p.name)}</h4><p>${esc(p.desc)}</p></div></div>
        <div class="shop-row-spec"><div class="tier-pips" aria-label="Tier ${tier} of ${UPGRADE_TIER_MAX}">${pips}</div><span class="spec-chip">Tier ${tier}/${UPGRADE_TIER_MAX} · +${(tier * 1.5).toFixed(1)} ${p.stat}</span></div>
        <div class="shop-row-act">${maxed ? '<span class="equipped-chip">Maxed</span>' : `<button class="btn btn-sm btn-primary" type="button" data-shop-act="buy-upgrade" data-car="${car.id}" data-part="${p.id}" ${storage.state.credits < cost ? 'disabled' : ''}>Upgrade · ${fmt(cost)} cr</button>`}</div>
      </div>`;
  }).join('');
  const eff = econ.effectiveStats(car.id);
  els.shopBody.innerHTML = `
    <div class="shop-toolbar">
      <label class="shop-label" for="upgrade-car">Car</label>
      <select id="upgrade-car" class="shop-select" aria-label="Car to upgrade">${cars.map((c) => `<option value="${c.id}" ${c.id === car.id ? 'selected' : ''}>${esc(c.name)}${c.id === storage.state.selectedCar ? ' (selected)' : ''}</option>`).join('')}</select>
      <span class="spec-chip">Speed ${eff.speed}</span><span class="spec-chip">Handling ${eff.handling}</span><span class="spec-chip">Drift ${eff.drift}</span><span class="spec-chip">Nitro ${eff.nitro}</span>
    </div>
    <p class="shop-note">Performance tiers are per car and per part. Each tier raises the matching stat by 1.5 points (max ${UPGRADE_TIER_MAX} tiers).</p>
    <div class="shop-rows">${rows}</div>`;
}

// ---------- pack reveal ----------
let packTimers = [];
function showPackReveal(res) {
  const wrap = $id('pack-reveal');
  const cardsEl = $id('pack-cards');
  if (!wrap || !cardsEl) return;
  $id('pack-title').textContent = res.pack.name;
  cardsEl.innerHTML = res.cards.map((c, i) => {
    const info = RARITY_INFO[c.rarity] || RARITY_INFO.common;
    const kindLabel = c.kind === 'blueprint' ? 'Blueprint' : c.kind === 'car' ? 'NEW CAR' : c.kind === 'credits' ? (c.duplicate ? 'Duplicate' : 'Credits') : c.kind === 'engine' ? 'Engine' : c.kind === 'turbo' ? 'Turbo' : 'Underglow';
    const bpDots = c.kind === 'blueprint'
      ? `<div class="bp-track">${Array.from({ length: BLUEPRINTS_TO_UNLOCK }, (_, k) => `<i class="${k < c.count ? 'on' : ''}"></i>`).join('')}<span>${c.count}/${BLUEPRINTS_TO_UNLOCK}</span></div>`
      : '';
    return `
      <div class="reveal-card r-${c.rarity}" data-i="${i}" style="--delay:${i * 0.42}s">
        <div class="reveal-inner">
          <div class="reveal-back"><span>HORIZON</span><b>?</b></div>
          <div class="reveal-face">
            <span class="rarity-chip r-${c.rarity}">${info.label}</span>
            <span class="reveal-kind">${kindLabel}</span>
            <strong class="reveal-name">${esc(c.name)}</strong>
            <em class="reveal-desc">${esc(c.desc || '')}</em>
            ${bpDots}
          </div>
        </div>
      </div>`;
  }).join('');
  wrap.classList.remove('hidden');
  packTimers.forEach(clearTimeout);
  packTimers = [];
  cardsEl.querySelectorAll('.reveal-card').forEach((el, i) => {
    packTimers.push(setTimeout(() => {
      el.classList.add('flipped');
      try { opts.sfx && opts.sfx(i, res.cards[i]); } catch { /* silent */ }
    }, 350 + i * 520));
  });
}

function closePackReveal() {
  packTimers.forEach(clearTimeout);
  packTimers = [];
  const wrap = $id('pack-reveal');
  if (wrap) wrap.classList.add('hidden');
  renderShop();
  refreshHeader();
}

// ---------- shop actions ----------
function handleShopClick(e) {
  const tabBtn = e.target.closest('[data-shop-tab]');
  if (tabBtn) { state.shopTab = tabBtn.dataset.shopTab; renderShop(); return; }
  const btn = e.target.closest('[data-shop-act]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.shopAct;
  if (act === 'page') { state.page = Math.max(1, Number(btn.dataset.page) || 1); renderCarsTab(); return; }
  if (act === 'buy-car') {
    const r = econ.buyCar(btn.dataset.car);
    if (r.ok) { opts.toast && opts.toast({ kind: 'credits', title: `${getRosterCar(btn.dataset.car).name} purchased`, text: 'It is now your selected car. Tune it in the Garage.', ms: 3200 }); opts.onGarageChange && opts.onGarageChange(); }
    else opts.toast && opts.toast({ kind: 'warn', title: 'Purchase failed', text: r.error, ms: 2600 });
  } else if (act === 'select') {
    if (storage.selectCar(btn.dataset.car)) {
      opts.toast && opts.toast({ kind: 'xp', title: `${getRosterCar(btn.dataset.car).name} selected`, text: 'Your next race will use this car.', ms: 2400 });
      opts.onGarageChange && opts.onGarageChange();
    }
  } else if (act === 'buy-part' || act === 'equip') {
    const kind = btn.dataset.kind; const id = btn.dataset.id;
    const r = act === 'buy-part' ? econ.buyPart(kind, id) : econ.equipPart(kind, id);
    if (r.ok) {
      const name = (PARTS_TABS.find((t) => t.key === kind)?.list.find((x) => x.id === id) || {}).name || id;
      opts.toast && opts.toast({ kind: 'xp', title: act === 'buy-part' ? `${name} purchased & equipped` : `${name} equipped`, text: kind === 'engine' ? 'New engine note loaded.' : kind === 'turbo' ? 'Boost kit fitted.' : 'Underglow set.', ms: 2400 });
      opts.onPartsChange && opts.onPartsChange();
    } else opts.toast && opts.toast({ kind: 'warn', title: 'Not possible', text: r.error, ms: 2600 });
  } else if (act === 'open-pack') {
    const res = econ.openPack(btn.dataset.pack);
    if (res.ok) showPackReveal(res);
    else opts.toast && opts.toast({ kind: 'warn', title: 'Pack not opened', text: res.error, ms: 2600 });
  } else if (act === 'buy-upgrade') {
    const r = econ.buyUpgradeTier(btn.dataset.car, btn.dataset.part);
    if (r.ok) opts.toast && opts.toast({ kind: 'xp', title: `Upgrade fitted — tier ${r.tier}`, text: `${getRosterCar(btn.dataset.car).name} is faster.`, ms: 2400 });
    else opts.toast && opts.toast({ kind: 'warn', title: 'Upgrade failed', text: r.error, ms: 2600 });
  }
  renderShop();
  refreshHeader();
}

function bindShop() {
  els.shopBody = $id('shop-body');
  const tabs = $id('shop-tabs');
  if (tabs) tabs.addEventListener('click', handleShopClick);
  if (els.shopBody) {
    els.shopBody.addEventListener('click', handleShopClick);
    els.shopBody.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'shop-cat') { state.category = t.value; state.page = 1; renderCarsTab(); }
      else if (t.id === 'shop-rarity') { state.rarity = t.value; state.page = 1; renderCarsTab(); }
      else if (t.id === 'shop-era') { state.era = t.value; state.page = 1; renderCarsTab(); }
      else if (t.id === 'shop-sort') { state.sort = t.value; state.page = 1; renderCarsTab(); }
      else if (t.id === 'upgrade-car') { storage.selectCar(t.value); renderUpgradesTab(); refreshHeader(); }
    });
    let searchTimer = 0;
    els.shopBody.addEventListener('input', (e) => {
      if (e.target.id !== 'shop-search') return;
      state.q = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        const caret = state.q;
        state.page = 1;
        renderCarsTab();
        const inp = $id('shop-search');
        if (inp) { inp.focus(); try { inp.setSelectionRange(caret.length, caret.length); } catch { /* ignore */ } }
      }, 160);
    });
  }
  const done = $id('pack-done');
  if (done) done.addEventListener('click', closePackReveal);
  const reveal = $id('pack-reveal');
  if (reveal) reveal.addEventListener('click', (e) => { if (e.target === reveal) closePackReveal(); });
}

// =====================================================================
// QUESTS
// =====================================================================
function renderQuests() {
  const board = $id('quest-board');
  if (!board) return;
  const data = quests.questBoard();
  board.innerHTML = data.map((b) => `
    <div class="quest-col" data-cadence="${b.cadence}">
      <div class="quest-col-head">
        <h3>${b.label}</h3>
        <span class="quest-timer" title="Time until these quests refresh">⏱ ${b.timeLeft}</span>
      </div>
      ${b.quests.map((q) => {
        const pct = Math.min(100, Math.round((q.progress / q.goal) * 100));
        const done = q.progress >= q.goal;
        return `
          <div class="quest-card ${done ? 'done' : ''} ${q.claimed ? 'claimed' : ''}">
            <div class="quest-card-head"><h4>${esc(q.title)}</h4><span class="quest-reward">+${fmt(q.reward)} cr · ${q.xp} XP</span></div>
            <p class="quest-progress-label"><span>${Math.round(q.progress).toLocaleString()} / ${q.goal.toLocaleString()} ${esc(q.unit || '')}</span><b>${pct}%</b></p>
            <div class="quest-bar"><i style="width:${pct}%"></i></div>
            <div class="quest-card-foot">
              ${q.claimed
                ? '<span class="claimed-chip">Claimed ✓</span>'
                : done
                  ? `<button class="btn btn-sm btn-primary" type="button" data-quest-claim="${b.cadence}" data-quest-id="${q.id}">Claim reward</button>`
                  : `<span class="quest-ongoing">In progress</span>`}
            </div>
          </div>`;
      }).join('')}
    </div>`).join('');
  refreshHeader();
}

function bindQuests() {
  const board = $id('quest-board');
  if (!board) return;
  board.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quest-claim]');
    if (!btn || btn.disabled) return;
    const res = quests.claimQuest(btn.dataset.questClaim, btn.dataset.questId);
    if (res.ok) {
      opts.toast && opts.toast({ kind: 'credits', title: `Quest complete · +${fmt(res.reward)} cr`, text: `+${res.xp} Horizon Pass XP`, ms: 3200 });
      if (opts.onBalanceChange) opts.onBalanceChange();
    } else {
      opts.toast && opts.toast({ kind: 'warn', title: 'Cannot claim yet', text: res.error, ms: 2200 });
    }
    renderQuests();
  });
}

function startQuestTimer() {
  stopQuestTimer();
  state.questTimer = setInterval(() => {
    if (state.route === 'quests' && $id('view-quests') && !$id('view-quests').classList.contains('hidden')) renderQuests();
  }, 1000);
}
function stopQuestTimer() {
  if (state.questTimer) { clearInterval(state.questTimer); state.questTimer = null; }
}

// =====================================================================
// AUTH MODAL
// =====================================================================
function openModal(id) {
  const el = $id(id);
  if (el) el.classList.remove('hidden');
}
function closeModal(id) {
  const el = $id(id);
  if (el) el.classList.add('hidden');
}

function renderAuth() {
  const body = $id('auth-body');
  if (!body) return;
  const cur = account.current();
  if (cur) {
    const joined = new Date(cur.createdAt).toLocaleDateString();
    const others = account.list().length;
    body.innerHTML = `
      <div class="tiny-label">Account</div>
      <h2 id="auth-title" class="panel-title">Signed in</h2>
      <div class="auth-profile">
        <div class="auth-avatar" aria-hidden="true">${esc(cur.nickname.slice(0, 1).toUpperCase())}</div>
        <div><strong>${esc(cur.nickname)}</strong><span>Local profile · ${account.list().length} account${others === 1 ? '' : 's'} on this device</span><span>Driver since ${joined}</span></div>
      </div>
      <p class="panel-sub">Your nickname is shown to other racers online. You can change it in Settings.</p>
      <div class="auth-actions">
        <button id="auth-logout" class="btn-primary" type="button">Log Out</button>
        <button id="auth-settings" class="btn" type="button">Open Settings</button>
      </div>`;
    $id('auth-logout').addEventListener('click', () => {
      account.logOut();
      opts.toast && opts.toast({ kind: 'xp', title: 'Logged out', text: 'Progress stays saved on this device.', ms: 2400 });
      closeModal('auth-modal');
      refreshHeader();
      opts.onAccountChange && opts.onAccountChange();
    });
    $id('auth-settings').addEventListener('click', () => { closeModal('auth-modal'); openSettings(); });
    return;
  }
  const mode = state.authMode === 'signup' ? 'signup' : 'login';
  const hasAny = account.hasAccounts();
  body.innerHTML = `
    <div class="tiny-label">Horizon account</div>
    <h2 id="auth-title" class="panel-title">${mode === 'signup' ? 'Sign Up' : 'Log In'}</h2>
    <div class="auth-tabs" role="tablist">
      <button class="auth-tab ${mode === 'login' ? 'active' : ''}" type="button" data-auth-tab="login" role="tab">Log In</button>
      <button class="auth-tab ${mode === 'signup' ? 'active' : ''}" type="button" data-auth-tab="signup" role="tab">Sign Up</button>
    </div>
    <form id="auth-form" class="auth-form" autocomplete="off" novalidate>
      <label class="field"><span>Nickname</span><input id="auth-nick" type="text" maxlength="16" placeholder="e.g. ApexRacer" value="${esc(mode === 'login' && hasAny ? account.list()[0].nickname : '')}" required /></label>
      <label class="field"><span>Password</span><input id="auth-pass" type="password" maxlength="64" placeholder="${mode === 'signup' ? 'At least 4 characters' : 'Your password'}" required /></label>
      <div id="auth-msg" class="auth-msg" role="alert" aria-live="polite"></div>
      <button id="auth-submit" class="btn-primary auth-submit" type="submit">${mode === 'signup' ? 'Create account' : 'Log In'}</button>
    </form>
    <p class="panel-sub auth-note">${mode === 'signup'
      ? 'Nickname is required. Accounts are stored locally on this device — there is no online server.'
      : hasAny ? 'Pick your nickname, enter your password and carry on where you left off.' : 'No accounts on this device yet — switch to Sign Up to create one.'}</p>`;

  body.querySelectorAll('[data-auth-tab]').forEach((t) => t.addEventListener('click', () => { state.authMode = t.dataset.authTab; renderAuth(); }));
  const form = $id('auth-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $id('auth-msg');
    const submit = $id('auth-submit');
    const nickname = $id('auth-nick').value;
    const password = $id('auth-pass').value;
    msg.textContent = '';
    msg.className = 'auth-msg';
    if (mode === 'signup') {
      const err = validateNickname(nickname);
      if (err) { msg.textContent = err; msg.classList.add('err'); return; }
      if (password.length < 4) { msg.textContent = 'Password must be at least 4 characters.'; msg.classList.add('err'); return; }
    }
    submit.disabled = true;
    let res;
    try { res = mode === 'signup' ? await account.signUp({ nickname, password }) : await account.logIn({ nickname, password }); }
    catch { res = { ok: false, error: 'Something went wrong — try again.' }; }
    submit.disabled = false;
    if (!res.ok) { msg.textContent = res.error || 'Failed.'; msg.classList.add('err'); return; }
    const nick = res.account.nickname;
    storage.setName(nick);
    settings.update({ nickname: nick });
    opts.toast && opts.toast({ kind: 'xp', title: mode === 'signup' ? `Welcome, ${nick}!` : `Welcome back, ${nick}!`, text: 'You are logged in. Your nickname is used online.', ms: 3200 });
    refreshHeader();
    renderAuth();
    opts.onAccountChange && opts.onAccountChange();
    setTimeout(() => closeModal('auth-modal'), 650);
  });
}

function openAuth(mode = 'login') {
  state.authMode = mode;
  renderAuth();
  openModal('auth-modal');
}

// =====================================================================
// SETTINGS MODAL
// =====================================================================
function sliderRow(id, label, value, min, max, step, fmtVal) {
  return `
    <label class="set-row" for="${id}">
      <span class="set-label">${label}</span>
      <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" />
      <output class="set-value" for="${id}">${fmtVal ? fmtVal(value) : value}</output>
    </label>`;
}

function renderSettings() {
  const body = $id('settings-body');
  if (!body) return;
  const s = settings.all;
  const cur = account.current();
  const nickVal = cur ? cur.nickname : (s.nickname || storage.state.name || '');
  const keys = Object.keys(DEFAULT_KEYBINDS).map((action) => `
    <div class="keybind-row">
      <span>${esc(KEYBIND_LABELS[action] || action)}</span>
      <button class="keybind-btn ${state.capturing === action ? 'capturing' : ''}" type="button" data-keybind="${action}">${state.capturing === action ? 'Press a key…' : esc(keyName(s.keybinds[action]))}</button>
    </div>`).join('');
  body.innerHTML = `
    <div class="tiny-label">Preferences</div>
    <h2 id="settings-title" class="panel-title">Settings</h2>

    <section class="set-section">
      <h3>Accessibility</h3>
      <label class="set-toggle" for="set-epilepsy">
        <input id="set-epilepsy" type="checkbox" ${s.epilepsy ? 'checked' : ''} />
        <span><strong>Reduce flashing &amp; strobe effects</strong><em>Disables crash flashes, screen pulses, speed-line flicker and bloom flashes. Recommended if you are sensitive to flashing lights.</em></span>
      </label>
    </section>

    <section class="set-section">
      <h3>Controls</h3>
      ${sliderRow('set-steer', 'Steering sensitivity', s.steerSens, 0.4, 2, 0.05, (v) => Number(v).toFixed(2) + '×')}
      ${sliderRow('set-cam', 'Camera sensitivity (free-look)', s.camSens, 0.3, 2.5, 0.05, (v) => Number(v).toFixed(2) + '×')}
    </section>

    <section class="set-section">
      <h3>Graphics quality</h3>
      <div class="quality-row" role="group" aria-label="Graphics quality">
        ${Object.entries(QUALITY_PRESETS).map(([id, p]) => `<button class="quality-btn ${s.quality === id ? 'active' : ''}" type="button" data-quality="${id}">${p.label}</button>`).join('')}
      </div>
      <p class="set-hint">Low drops render resolution and turns off shadows/post effects. High and Ultra add bloom and more particles.</p>
    </section>

    <section class="set-section">
      <h3>Audio</h3>
      ${sliderRow('set-vol-master', 'Master', s.volumes.master, 0, 1, 0.01, pct)}
      ${sliderRow('set-vol-music', 'Music', s.volumes.music, 0, 1, 0.01, pct)}
      ${sliderRow('set-vol-engine', 'Engine', s.volumes.engine, 0, 1, 0.01, pct)}
      ${sliderRow('set-vol-sfx', 'Sound effects', s.volumes.sfx, 0, 1, 0.01, pct)}
      ${sliderRow('set-vol-weather', 'Weather &amp; ambience', s.volumes.weather, 0, 1, 0.01, pct)}
    </section>

    <section class="set-section">
      <h3>Key bindings</h3>
      <p class="set-hint">Click a binding, then press the key you want. <kbd>Shift</kbd> is Boost and <kbd>Space</kbd> is Drift by default.</p>
      <div class="keybind-grid">${keys}</div>
      <button id="set-reset-keys" class="btn btn-sm" type="button">Reset key bindings</button>
    </section>

    <section class="set-section">
      <h3>Nickname</h3>
      <div class="nick-row">
        <input id="set-nickname" type="text" maxlength="16" value="${esc(nickVal)}" aria-label="Nickname" />
        <button id="set-nickname-save" class="btn btn-sm btn-primary" type="button">Save</button>
      </div>
      <p class="set-hint">${cur ? 'Changing your nickname updates your account on this device.' : 'Not logged in — saving sets your driver name for local and online play.'}</p>
      <div id="set-nick-msg" class="auth-msg" role="status" aria-live="polite"></div>
    </section>

    <section class="set-section">
      <h3>Download the whole game</h3>
      <p class="set-hint">Everything 1:1 — every route, the full garage, Horizon Pass and online play — packed into one single HTML file. Save it, double-click it, and the game runs offline in any WebGL2 browser. No server, no install.</p>
      <a id="btn-download-game" class="btn btn-primary dl-game-btn" href="./horizon-drive-3d.html" download="horizon-drive-3d.html">⬇ Download full game (1 file)</a>
      <p class="set-hint dl-game-note">Saves <strong>horizon-drive-3d.html</strong> — that one file is the entire game.</p>
    </section>`;

  // bindings
  const onInput = (id, fn) => { const el = $id(id); if (el) el.addEventListener('input', () => fn(Number(el.value))); };
  const setOut = (id, text) => { const el = body.querySelector(`output[for="${id}"]`); if (el) el.textContent = text; };
  const ep = $id('set-epilepsy');
  if (ep) ep.addEventListener('change', () => { settings.update({ epilepsy: ep.checked }); apply(); });
  onInput('set-steer', (v) => { settings.update({ steerSens: v }); setOut('set-steer', v.toFixed(2) + '×'); apply(); });
  onInput('set-cam', (v) => { settings.update({ camSens: v }); setOut('set-cam', v.toFixed(2) + '×'); apply(); });
  for (const ch of ['master', 'music', 'engine', 'sfx', 'weather']) {
    onInput(`set-vol-${ch}`, (v) => { settings.setVolume(ch, v); setOut(`set-vol-${ch}`, pct(v)); apply(); });
  }
  body.querySelectorAll('[data-quality]').forEach((b) => b.addEventListener('click', () => {
    settings.update({ quality: b.dataset.quality });
    body.querySelectorAll('[data-quality]').forEach((x) => x.classList.toggle('active', x === b));
    apply();
  }));
  body.querySelectorAll('[data-keybind]').forEach((b) => b.addEventListener('click', () => beginCapture(b.dataset.keybind)));
  const rk = $id('set-reset-keys');
  if (rk) rk.addEventListener('click', () => { settings.resetKeybinds(); renderSettings(); apply(); opts.toast && opts.toast({ kind: 'xp', title: 'Key bindings reset', text: 'Shift = Boost, Space = Drift.', ms: 2200 }); });
  const saveNick = $id('set-nickname-save');
  if (saveNick) saveNick.addEventListener('click', () => saveNickname());
}

function keyName(code) {
  if (!code) return '—';
  const names = {
    ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl',
    AltLeft: 'Left Alt', AltRight: 'Right Alt', Space: 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace',
  };
  if (names[code]) return names[code];
  return String(code).replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

function pct(v) { return Math.round(Number(v) * 100) + '%'; }

function beginCapture(action) {
  state.capturing = action;
  renderSettings();
  const handler = (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    window.removeEventListener('keydown', handler, true);
    state.capturing = null;
    if (e.code && e.code !== 'Escape') settings.setKeybind(action, e.code);
    renderSettings();
    apply();
  };
  window.addEventListener('keydown', handler, true);
}

function saveNickname() {
  const msg = $id('set-nick-msg');
  const input = $id('set-nickname');
  if (!input || !msg) return;
  const nick = input.value.trim();
  msg.className = 'auth-msg';
  msg.textContent = '';
  const err = validateNickname(nick);
  if (err) { msg.textContent = err; msg.classList.add('err'); return; }
  const cur = account.current();
  if (cur) {
    const res = account.setNickname(nick);
    if (!res.ok) { msg.textContent = res.error; msg.classList.add('err'); return; }
  }
  storage.setName(nick);
  settings.update({ nickname: nick });
  msg.textContent = 'Nickname saved.';
  msg.classList.add('ok');
  refreshHeader();
  opts.onAccountChange && opts.onAccountChange();
  opts.toast && opts.toast({ kind: 'xp', title: 'Nickname updated', text: `You will race as ${nick}.`, ms: 2400 });
}

function openSettings() {
  state.capturing = null;
  renderSettings();
  openModal('settings-modal');
}

/** Apply settings side-effects that live in the DOM (the rest is pushed via onSettingsChange). */
function apply() {
  const s = settings.all;
  document.body.classList.toggle('epilepsy-safe', !!s.epilepsy);
  if (opts.onSettingsChange) { try { opts.onSettingsChange(s); } catch (err) { console.warn('[settings] apply failed', err); } }
}

// =====================================================================
// Public API
// =====================================================================
export function initPanels(options = {}) {
  opts = options;
  injectMarkup();
  bindShop();
  bindQuests();

  // header buttons
  const accBtn = $id('btn-account');
  if (accBtn) accBtn.addEventListener('click', () => openAuth(account.isLoggedIn() ? 'profile' : 'login'));
  const setBtn = $id('btn-settings');
  if (setBtn) setBtn.addEventListener('click', openSettings);

  // modal close buttons / backdrop clicks / Escape
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close === 'auth' ? 'auth-modal' : 'settings-modal')));
  for (const id of ['auth-modal', 'settings-modal']) {
    const m = $id(id);
    if (m) m.addEventListener('click', (e) => { if (e.target === m) closeModal(id); });
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal('auth-modal'); closeModal('settings-modal'); } });

  // keep shop buttons in sync with credits / ownership changes
  storage.subscribe(() => {
    refreshHeader();
    if (state.route === 'shop') renderShop();
    if (state.route === 'quests') renderQuests();
  });

  apply();
  refreshHeader();
  return api;
}

const api = {
  /** Called by the router whenever the active route changes. */
  onRoute(route) {
    state.route = route;
    if (route === 'shop') { renderShop(); stopQuestTimer(); }
    else if (route === 'quests') { renderQuests(); startQuestTimer(); }
    else stopQuestTimer();
    if (route !== 'race') refreshHeader();
  },
  openAuth,
  openSettings,
  refreshHeader,
  renderShop,
  renderQuests,
  /** Record race results into the quest system. `stats` = { crashes, shortcuts, nitro (seconds) }. */
  trackRace(res, stats = {}) {
    const done = [];
    const add = (metric, amount) => { if (amount > 0) done.push(...quests.recordQuest(metric, amount)); };
    add('race', 1);
    if (res.pos === 1) add('win', 1);
    add('drift', Math.round(res.driftXp || 0));
    add('nitro', Math.floor(stats.nitro || 0));
    add('shortcut', stats.shortcuts || 0);
    if (typeof res.distance === 'number') add('distance', Math.round(res.distance));
    if (!stats.crashes) add('cleanRace', 1);
    refreshHeader();
    return done;
  },
  /** Track a single custom metric (e.g. pickups). */
  trackMetric(metric, amount = 1) {
    const done = quests.recordQuest(metric, amount);
    refreshHeader();
    return done;
  },
  closeAll() { closeModal('auth-modal'); closeModal('settings-modal'); },
  get route() { return state.route; },
};

export { api as panels };
