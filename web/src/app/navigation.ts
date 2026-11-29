import { useSyncExternalStore } from 'react';

const destinations = ['today', 'training', 'nutrition', 'progress', 'library', 'check-in', 'coach', 'recipes', 'groceries', 'archive', 'settings', 'export'] as const;
export type Destination = typeof destinations[number];
function subscribe(listener: () => void) {
  addEventListener('hashchange', listener);
  return () => removeEventListener('hashchange', listener);
}
export function link(page: Destination, fields?: Record<string, string>) {
  return '#' + page + (fields ? '?' + new URLSearchParams(fields) : '');
}
export function go(page: Destination, fields?: Record<string, string>) { location.hash = link(page, fields); }
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [name, query] = hash.slice(1).split('?', 2);
  const page = destinations.find(item => item === name) ?? 'today';
  return { page, params: new URLSearchParams(query) };
}
