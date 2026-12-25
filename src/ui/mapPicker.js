// Drive route-library picker: Random card + biome filter chips + compact scrollable route grid.
// Pure DOM (no engine / WebGL imports) so the route picker logic can be exercised in jsdom.
//
// Contract:
//   createMapPicker({ grid, maps, groups, esc, getManual, onSelect })
//     grid       — container element (#map-select-grid)
//     maps       — catalog.MAPS (id, name, badge, visual, desc, tags, biome, biomeLabel, handcrafted…)
//     groups     — MAP_BIOME_GROUPS ([{ id, label, count }])
//     esc        — HTML-escape helper
//     getManual  — () => manual map id or null (Random mode)
//     onSelect   — (mapId | 'random') => void
//   returns { build, refresh, setFilter, mapsFor, getFilter }

export function createMapPicker({ grid, maps, groups, esc, getManual, onSelect }) {
  if (!grid) return { build() {}, refresh() {}, setFilter() {}, mapsFor: () => [], getFilter: () => 'all' };
  const handcraftedCount = maps.filter((m) => m.handcrafted).length;
  const defs = [
    { id: 'all', label: 'All routes' },
    { id: 'handcrafted', label: 'Handcrafted' },
    ...groups.map((g) => ({ id: g.id, label: g.label })),
  ];
  const counts = Object.fromEntries(groups.map((g) => [g.id, g.count]));
  let filter = 'all';

  const mapsFor = (f) => {
    if (f === 'all') return maps;
    if (f === 'handcrafted') return maps.filter((m) => m.handcrafted);
    return maps.filter((m) => m.biome === f);
  };

  // Real route-shape preview: the generated routes carry their own normalised curve points (`preview`),
  // so every biome card draws the actual loop geometry instead of a generic gradient.
  const routeSvg = (m) => {
    const pts = Array.isArray(m.preview) ? m.preview : null;
    if (!pts || pts.length < 3) return '';
    const poly = pts.map(([x, y]) => `${x},${y}`).join(' ');
    const [sx, sy] = pts[0];
    return `<svg class="map-route-svg" viewBox="-10 -10 120 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
          <polyline class="route-shadow" points="${poly}" />
          <polyline class="route-line" points="${poly}" />
          <circle class="route-start" cx="${sx}" cy="${sy}" r="5" />
        </svg>`;
  };

  const routeCard = (m) => `
    <button id="map-card-${m.id}" class="map-card map-route-card${m.preview ? ' has-preview' : ''}" type="button" data-map="${m.id}" title="${esc(m.desc)}" aria-pressed="false">
      <div class="map-card-visual ${m.visual}"${m.thumb ? ` style="background: linear-gradient(180deg, ${esc(m.thumb.top)} 0%, ${esc(m.thumb.horizon)} 56%, ${esc(m.thumb.ground)} 100%)"` : ''}>
        ${routeSvg(m)}
        <div class="map-badge">${esc(m.badge)}</div>
        ${m.handcrafted ? '<div class="map-ribbon">HANDCRAFTED</div>' : ''}
      </div>
      <div class="map-card-body">
        <div class="map-card-title">${esc(m.name)}</div>
        <div class="map-route-meta"><span>${esc(m.biomeLabel)}</span><span>${esc((m.tags && m.tags[0]) || '')}</span></div>
      </div>
    </button>`;

  const byId = (id) => document.getElementById(id);

  function renderRoutes() {
    const routeGrid = byId('map-route-grid');
    if (!routeGrid) return;
    const list = mapsFor(filter);
    routeGrid.innerHTML = list.map(routeCard).join('');
    const manual = getManual();
    // Random and a specific route are mutually exclusive: exactly one of them can ever be active.
    grid.dataset.selection = manual ? 'manual' : 'random';
    for (const m of list) {
      const el = byId(`map-card-${m.id}`);
      if (el) { const on = !!manual && m.id === manual; el.classList.toggle('active', on); el.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    }
    const rndCard = byId('map-card-random');
    if (rndCard) {
      // Random and a manual route are mutually exclusive: exactly one can carry the active state.
      rndCard.classList.toggle('active', !manual);
      rndCard.setAttribute('aria-pressed', manual ? 'false' : 'true');
    }
    const count = byId('map-picker-count');
    if (count) count.textContent = `${list.length} of ${maps.length} routes`;
    for (const b of grid.querySelectorAll('[data-map-filter]')) {
      const on = b.dataset.mapFilter === filter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    const note = byId('map-picker-note');
    if (note) {
      note.textContent = filter === 'all'
        ? `${handcraftedCount} handcrafted routes + ${maps.length - handcraftedCount} generated biome routes (${Math.max(1, Math.round((maps.length - handcraftedCount) / Math.max(1, groups.length)))} per biome, every one its own loop). Pick one to lock it in, or leave Random.`
        : filter === 'handcrafted'
          ? 'The five original hand-built routes: Savanna, Tokyo, Redwood, Town and Coast.'
          : `${list.length} ${list[0] ? list[0].biomeLabel : ''} routes — each with its own loop shape (shown above), name, landmark, scenery layout and weather pool.`;
    }
  }

  function refresh() {
    build();
    const manual = getManual();
    const current = manual || 'random';
    const active = manual ? maps.find((m) => m.id === manual) || null : null;
    grid.dataset.selection = current === 'random' ? 'random' : 'manual';
    const rndEl = byId('map-card-random');
    if (rndEl) {
      rndEl.classList.toggle('active', current === 'random');
      rndEl.setAttribute('aria-pressed', current === 'random' ? 'true' : 'false');
    }
    // Header label always reflects the selection; rendered cards are only re-highlighted, so the
    // grid keeps its scroll position and the active route can sit behind any other biome filter.
    const curEl = byId('map-picker-current');
    if (curEl) curEl.textContent = active ? active.name : (manual ? manual : 'Random route');
    const routeGrid = byId('map-route-grid');
    if (routeGrid) {
      for (const el of routeGrid.querySelectorAll('.map-route-card')) {
        const on = el.dataset.map === current;
        el.classList.toggle('active', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    return active;
  }

  function setFilter(f) {
    filter = defs.some((d) => d.id === f) ? f : 'all';
    renderRoutes();
  }

  function build() {
    if (grid.children.length) return;
    const chips = defs.map((d) => {
      const n = d.id === 'all' ? maps.length : d.id === 'handcrafted' ? handcraftedCount : counts[d.id] || 0;
      return `<button type="button" class="map-chip" data-map-filter="${d.id}" aria-pressed="false">${esc(d.label)}<span>${n}</span></button>`;
    }).join('');
    grid.innerHTML = `
      <button id="map-card-random" class="map-card map-card-random" type="button" data-map="random">
        <div class="map-card-visual visual-random">
          <div class="map-badge">RANDOM · EVERY RACE</div>
        </div>
        <div class="map-card-body">
          <div class="map-card-title">Random route</div>
          <p>A different route and weather every race — all ${maps.length} maps in the pool. Pick a specific route only when you want it locked in.</p>
          <div class="map-tags"><span>Fresh each race</span><span>${maps.length} routes</span><span>Default</span></div>
        </div>
      </button>
      <div class="map-picker-head">
        <div class="map-picker-now">
          <span class="tiny-label">Route library</span>
          <span id="map-picker-current" class="map-picker-current">Random route</span>
        </div>
        <span id="map-picker-count" class="map-picker-count"></span>
      </div>
      <div id="map-filter-chips" class="map-filter-chips" role="group" aria-label="Filter routes by biome">${chips}</div>
      <div id="map-route-grid" class="map-route-grid"></div>
      <p id="map-picker-note" class="map-picker-note"></p>`;
    grid.addEventListener('click', (e) => {
      if (!e.target || !e.target.closest) return;
      const chip = e.target.closest('[data-map-filter]');
      if (chip && grid.contains(chip)) {
        setFilter(chip.dataset.mapFilter);
        return;
      }
      const card = e.target.closest('.map-card');
      if (!card || !grid.contains(card) || !card.dataset.map) return;
      onSelect(card.dataset.map);
    });
    renderRoutes();
  }

  return {
    build,
    refresh,
    setFilter,
    mapsFor,
    getFilter: () => filter,
  };
}
