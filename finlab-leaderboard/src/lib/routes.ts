export type AppPage = 'home' | 'tasks' | 'traces';

export interface AppRoute {
  page: AppPage;
  task?: string;
  model?: string;
  run?: string;
  anchor?: string;
}

export function readRoute(): AppRoute {
  const hash = window.location.hash;
  if (!hash.startsWith('#/')) return { page: 'home', anchor: hash.slice(1) || 'top' };
  const [path, query = ''] = hash.slice(2).split('?');
  const params = new URLSearchParams(query);
  return {
    page: path === 'tasks' || path === 'traces' ? path : 'home',
    task: params.get('task') || undefined,
    model: params.get('model') || undefined,
    run: params.get('run') || undefined,
  };
}

export function pageHref(page: 'tasks' | 'traces', params: { task?: string; model?: string; run?: string } = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value && value !== 'all') query.set(key, value); });
  return `#/${page}${query.size ? `?${query}` : ''}`;
}
