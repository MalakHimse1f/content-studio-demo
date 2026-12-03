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

/** The conversation that belongs to what is on screen, and back again. */
export const placeOf = (route: Route) => (route.id ? `${route.page}:${route.id}` : route.page);
export const goToPlace = (place: string) => {
  const [page = 'backlog', id = ''] = place.split(':');
  go(page, id);
};
