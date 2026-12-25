import { useState } from 'react';
import { questions } from '../data/questions';
import { assets, families, familyStyle, matchesQuestion, questionById } from '../lib/catalog';
import { pageHref } from '../lib/routes';
import type { AppRoute } from '../lib/routes';
import { EmptyResults, ExplorerPagination, FilterSelect, SearchBox } from '../components/explorer/ExplorerControls';
import { TaskDetailsDialog } from '../components/explorer/TaskDetailsDialog';

export default function TasksPage({ route, onViewResults }: { route: AppRoute; onViewResults: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [family, setFamily] = useState('all');
  const [asset, setAsset] = useState('all');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const filtered = questions.filter(question => (family === 'all' || question.family === family) && (asset === 'all' || question.asset === asset) && matchesQuestion(question.id, search));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const selected = route.task ? questionById.get(route.task) : undefined;
  function reset() { setSearch(''); setFamily('all'); setAsset('all'); setPage(0); }

  return <section className="explorer-page wrap" aria-labelledby="tasks-page-title">
    <header className="explorer-heading"><span className="explorer-eyebrow">30 道题目 · 4 个分类</span><h1 id="tasks-page-title">评测题库</h1><p>搜索研究方向、任务编号或题目要求，查看完整题干与模型表现。</p></header>
    <div className="task-search-wrap"><SearchBox value={search} onChange={value => { setSearch(value); setPage(0); }} label="搜索评测题目" placeholder="搜索题目、任务编号、研究要求…" /></div>
    <div className="explorer-filterbar">
      <div className="explorer-filters"><FilterSelect label="题目分类" value={family} onChange={value => { setFamily(value); setPage(0); }}><option value="all">全部分类</option>{families.map(value => <option key={value} value={value}>{value}</option>)}</FilterSelect><FilterSelect label="资产类型" value={asset} onChange={value => { setAsset(value); setPage(0); }}><option value="all">全部资产</option>{assets.map(value => <option key={value} value={value}>{value}</option>)}</FilterSelect></div>
      <span className="explorer-result-count" aria-live="polite">{filtered.length} 道题目</span>
    </div>
    {filtered.length ? <div className="task-browser-list">{filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(question => <a href={pageHref('tasks', { task: question.id })} className="task-browser-row" data-task={question.id} key={question.id} style={familyStyle(question.family)}>
      <div className="task-row-meta"><div className="explorer-tags"><span className="task-id">{question.id}</span><span className="task-source">{question.sourceId}</span></div><span className="family-tag">{question.family}</span></div>
      <h2>{question.name}</h2><p>{question.title}</p>
    </a>)}</div> : <EmptyResults onReset={reset} />}
    <ExplorerPagination page={currentPage} pageSize={pageSize} total={filtered.length} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(0); }} noun="道题目" />
    {selected && <TaskDetailsDialog key={selected.id} question={selected} onClose={() => { window.location.hash = pageHref('tasks'); }} onViewResults={onViewResults} />}
    {route.task && !selected && <p className="explorer-message">没有找到这个任务编号，请从题库重新选择。</p>}
  </section>;
}
