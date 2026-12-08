// Where you are, kept in the address so Back works and a place can be linked.
import { useSyncExternalStore } from 'react';

export type Route = { page: string; id: string };

const read = () => location.hash.replace(/^#\/?/, '') || 'backlog';
const subscribe = (listener: () => void) => {
  addEventListener('hashchange', listener);
  return () => removeEventListener('hashchange', listener);
};

export function useRoute(): Route {
  const [page = 'backlog', id = ''] = useSyncExternalStore(subscribe, read).split('/');
  return { page, id };
}

export const go = (page: string, id = '') => {
  location.hash = id ? `/${page}/${id}` : `/${page}`;
};

/** The same place, now showing something else: Back shouldn't walk through every card. */
export const swap = (page: string, id = '') => location.replace(id ? `#/${page}/${id}` : `#/${page}`);

/** The name agents know the thing on screen by, and back again. An idea is the same thing in the deck and on the backlog. */
export const placeOf = (route: Route) => {
  // A playbook's thread keeps the name it had when playbooks were called styles, so earlier threads stay with it.
  const page = route.page === 'deck' ? 'backlog' : route.page === 'playbook' ? 'style' : route.page;
  // These only say where on the Brand page to look.
  if (page === 'brand' && (route.id === 'strategy' || route.id === 'proposal')) return page;
  return route.id ? `${page}:${route.id}` : page;
};
export const goToPlace = (place: string) => {
  const [page = 'backlog', id = ''] = place.split(':');
  go(page, id);
};
