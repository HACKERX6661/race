// Hash-based router for static GitHub Pages hosting (index.html#/menu, #/garage, ...).

const VALID_ROUTES = ['menu', 'garage', 'pass', 'online', 'race'];

export function parseRoute() {
  const raw = (location.hash || '#/menu').replace(/^#\/?/, '');
  const [routePart] = raw.split('?');
  const route = VALID_ROUTES.includes(routePart) ? routePart : 'menu';
  return route;
}

export function navigate(route) {
  const clean = VALID_ROUTES.includes(route) ? route : 'menu';
  const target = `#/${clean}`;
  if (location.hash !== target) {
    location.hash = target;
  }
}

export function initRouter(onRoute) {
  const emit = () => onRoute(parseRoute());
  window.addEventListener('hashchange', emit);
  if (!location.hash) {
    history.replaceState(null, '', '#/menu');
  }
  emit();
}
