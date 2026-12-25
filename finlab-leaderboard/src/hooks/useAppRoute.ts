import { useEffect, useState } from 'react';
import { readRoute } from '../lib/routes';

export function useAppRoute() {
  const [route, setRoute] = useState(readRoute);

  useEffect(() => {
    const update = () => setRoute(readRoute());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    if (route.page === 'home') {
      const frame = requestAnimationFrame(() => document.getElementById(route.anchor || 'top')?.scrollIntoView({ behavior: 'instant' }));
      return () => cancelAnimationFrame(frame);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [route.page, route.run]);

  useEffect(() => {
    document.title = route.page === 'tasks' ? '评测题库 · FinLab' : route.page === 'traces' ? '运行轨迹 · FinLab' : 'FinLab FinancialAgent Leaderboard';
  }, [route.page]);

  return route;
}
