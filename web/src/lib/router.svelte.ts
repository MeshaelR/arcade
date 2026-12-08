import { parseLocation } from './router';

/** Tiny history-API router. `loc` is reactive; read `currentRoute()` inside components/effects. */
export const loc = $state({ path: location.pathname, search: location.search });

function sync(): void {
  loc.path = location.pathname;
  loc.search = location.search;
}

export function currentRoute() {
  return parseLocation(loc.path, loc.search);
}

export function navigate(href: string, opts: { replace?: boolean } = {}): void {
  const url = new URL(href, location.origin);
  if (url.origin !== location.origin) {
    location.href = href;
    return;
  }
  const next = url.pathname + url.search;
  if (next !== location.pathname + location.search) {
    if (opts.replace) history.replaceState(null, '', next);
    else history.pushState(null, '', next);
  }
  sync();
  window.scrollTo(0, 0);
}

export function startRouter(): void {
  window.addEventListener('popstate', sync);
  // Same-origin <a href> clicks navigate without a reload (opt out with data-native).
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target === '_blank' || a.hasAttribute('download') || a.hasAttribute('data-native')) return;
    if (a.origin !== location.origin) return;
    e.preventDefault();
    navigate(a.pathname + a.search);
  });
}
