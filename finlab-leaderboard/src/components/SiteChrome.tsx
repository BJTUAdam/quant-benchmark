import { Activity } from 'lucide-react';
import type { AppPage } from '../lib/routes';

export function SiteHeader({ scrolled, progress, page, anchor }: { scrolled: boolean; progress: number; page: AppPage; anchor?: string }) {
  const active = page === 'home' && anchor === 'questions' ? 'questions' : page;
  const links = [
    { id: 'home', href: '#ranking', label: '综合排行', compact: '总榜' },
    { id: 'tasks', href: '#/tasks', label: '评测题库', compact: '题库' },
    { id: 'traces', href: '#/traces', label: '运行轨迹', compact: '轨迹' },
    { id: 'questions', href: '#questions', label: '单题排行', compact: '单题' },
  ];
  return (
    <>
      <div className="progress" aria-hidden="true" style={{ transform: `scaleX(${progress})` }} />
      <header className={`header${scrolled ? ' scrolled' : ''}`}>
        <div className="wrap nav">
          <a className="brand" href="#top" aria-label="FinLab 首页"><Activity size={24} />FinLab</a>
          <nav className="links" aria-label="主导航">
            {links.map(link => <a key={link.id} href={link.href} aria-label={link.label} aria-current={active === link.id ? 'page' : undefined}><span className="nav-full">{link.label}</span><span className="nav-compact">{link.compact}</span></a>)}
          </nav>
        </div>
      </header>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="footer wrap">
      <a className="brand" href="#top"><Activity size={23} />FinLab</a>
      <span>金融智能体评测 · 30 道题</span>
      <nav aria-label="页脚导航"><a href="#ranking">综合排行</a><a href="#/tasks">评测题库</a><a href="#/traces">运行轨迹</a><a href="#questions">单题排行</a></nav>
    </footer>
  );
}
