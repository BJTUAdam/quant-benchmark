import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { traces } from '../data/traces';
import { modelNames } from '../lib/scoring';
import { familyStyle, formatDuration, formatTime, matchesQuestion, questionById } from '../lib/catalog';
import { pageHref } from '../lib/routes';
import type { AppRoute } from '../lib/routes';
import { formatReturnRate } from '../lib/presentation';
import { ModelLogo } from '../components/ModelLogo';
import { EmptyResults, ExplorerPagination, FilterSelect, SearchBox } from '../components/explorer/ExplorerControls';
import { statusLabel, TraceDetailView } from '../components/explorer/TraceDetailView';

export default function TracesPage({ route, onViewResults }: { route: AppRoute; onViewResults: (id: string) => void }) {
  const [model, setModel] = useState(route.model || 'all');
  const [task, setTask] = useState(route.task || 'all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => { setModel(route.model || 'all'); setTask(route.task || 'all'); setPage(0); }, [route.model, route.task]);
  const filtered = traces.filter(run => (model === 'all' || run.name === model) && (task === 'all' || run.questionId === task) && (status === 'all' || run.status === status) && (!search.trim() || matchesQuestion(run.questionId, search) || `${run.name} ${run.runId}`.toLowerCase().includes(search.trim().toLowerCase())));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const backHref = pageHref('traces', { model, task });
  if (route.run) {
    const selected = traces.find(run => run.runId === route.run);
    return selected ? <TraceDetailView key={selected.runId} run={selected} backHref={backHref} onViewResults={onViewResults} /> : <section className="explorer-page wrap"><div className="explorer-empty"><h1>没有找到这条运行记录</h1><a className="btn btn--ghost" href={pageHref('traces')}>返回运行轨迹</a></div></section>;
  }
  function reset() { setSearch(''); setStatus('all'); setPage(0); window.location.hash = pageHref('traces'); setModel('all'); setTask('all'); }
  return <section className="explorer-page wrap traces-page" aria-labelledby="traces-page-title">
    <header className="explorer-heading"><span className="explorer-eyebrow">{traces.length} 条运行记录 · {modelNames.length} 个模型</span><h1 id="traces-page-title">运行轨迹</h1><p>逐阶段查看模型执行、连续账户指标与研究交付记录。</p></header>
    <div className="trace-model-tabs" role="group" aria-label="筛选运行模型"><button type="button" aria-pressed={model === 'all'} onClick={() => { window.location.hash = pageHref('traces', { task }); }}>全部模型</button>{modelNames.map(name => <button type="button" key={name} aria-pressed={model === name} onClick={() => { window.location.hash = pageHref('traces', { model: name, task }); }}><ModelLogo name={name} />{name}</button>)}</div>
    <div className="explorer-filterbar trace-filterbar"><div className="explorer-filters"><FilterSelect label="轨迹运行状态" value={status} onChange={value => { setStatus(value); setPage(0); }}><option value="all">全部状态</option><option value="completed">已完成</option><option value="failed">运行失败</option><option value="paused">已暂停</option></FilterSelect><FilterSelect label="轨迹题目" value={task} onChange={value => { window.location.hash = pageHref('traces', { model, task: value }); }}><option value="all">全部题目</option>{[...questionById.values()].map(question => <option value={question.id} key={question.id}>{question.id} · {question.shortName}</option>)}</FilterSelect></div><span className="explorer-result-count" aria-live="polite">{filtered.length} 条轨迹</span></div>
    <div className="trace-search"><SearchBox value={search} onChange={value => { setSearch(value); setPage(0); }} label="搜索运行轨迹" placeholder="搜索题目、模型或运行编号…" /></div>
    {filtered.length ? <div className="trace-browser-list">{filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(run => {
      const question = questionById.get(run.questionId)!;
      return <a key={run.runId} className="trace-browser-card" data-run={run.runId} style={familyStyle(question.family)} href={pageHref('traces', { model, task, run: run.runId })}>
        <div className="trace-card-meta"><div className="explorer-tags"><span className="task-id">{run.questionId}</span><span className="family-tag">{question.family}</span><span className="trace-card-model"><ModelLogo name={run.name} />{run.name}</span><span className={`run-status run-status--${run.status}`}>{statusLabel[run.status]}</span></div><time>{formatTime(run.startedAt)}</time></div>
        <h2>{question.shortName}</h2><p>{question.title}</p><div className="trace-card-bottom"><span><Clock3 size={14} />{formatDuration(run.durationSeconds)}</span><span>{run.completedSegments} / 7 阶段</span><span>累计收益率 {run.return === null ? '无完整终值' : formatReturnRate(run.return)}</span><code>{run.runId}</code></div>
      </a>;
    })}</div> : <EmptyResults onReset={reset} />}
    <ExplorerPagination page={currentPage} pageSize={pageSize} total={filtered.length} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(0); }} noun="条轨迹" />
  </section>;
}
