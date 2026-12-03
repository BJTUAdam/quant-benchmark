import { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { familyStyle, formatDuration, formatTime, questionById } from '../../lib/catalog';
import { pageHref } from '../../lib/routes';
import { formatEquity, formatReturnRate } from '../../lib/presentation';
import type { TraceDetail, TraceStage, TraceSummary } from '../../types';
import { ModelLogo } from '../ModelLogo';
import { TraceDocumentViewer } from './TraceDocumentViewer';
import { TraceEquityChart } from './TraceEquityChart';

const cache = new Map<string, TraceDetail>();
export const statusLabel = { completed: '已完成', failed: '运行失败', paused: '已暂停' };
const tabs = [{ id: 'metrics', label: '阶段指标' }, { id: 'events', label: '交互记录' }, { id: 'research', label: '研究记录' }, { id: 'changes', label: '维护记录' }, { id: 'files', label: '交付文件' }] as const;
type DetailTab = typeof tabs[number]['id'];

function stageStatus(stage: TraceStage, run: TraceSummary) {
  return stage.metrics ? '已执行' : run.status === 'paused' ? '已暂停' : stage.status === 'failed' || run.status === 'failed' ? '已中断' : '已交付';
}

export function TraceDetailView({ run, backHref, onViewResults }: { run: TraceSummary; backHref: string; onViewResults: (id: string) => void }) {
  const [detail, setDetail] = useState<TraceDetail>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [tab, setTab] = useState<DetailTab>('metrics');
  const question = questionById.get(run.questionId)!;

  useEffect(() => {
    setDetail(undefined); setError(false); setStageIndex(0); setTab('metrics');
    const found = cache.get(run.runId);
    if (found) { setDetail(found); return; }
    const controller = new AbortController();
    fetch(run.assetPath, { signal: controller.signal }).then(response => { if (!response.ok) throw new Error('load'); return response.json(); }).then((value: TraceDetail) => {
      if (value.schemaVersion !== 1 || value.runId !== run.runId || !Array.isArray(value.stages)) throw new Error('data');
      cache.set(run.runId, value); setDetail(value);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [run.runId, run.assetPath, retry]);

  const stage = detail?.stages.find(item => item.index === stageIndex);
  const metrics = stage?.metrics;
  return <section className="trace-detail-page wrap" aria-labelledby="trace-detail-title">
    <nav className="explorer-breadcrumb" aria-label="轨迹导航"><a href={backHref}>运行轨迹</a><span>/</span><span>{run.questionId}</span><span>/</span><span>{run.name}</span></nav>
    <header className="trace-detail-heading" style={familyStyle(question.family)}><div className="explorer-tags"><span className="task-id">{run.questionId}</span><span className="family-tag">{question.family}</span><span className={`run-status run-status--${run.status}`}>{statusLabel[run.status]}</span></div><h1 id="trace-detail-title">{question.shortName}</h1><div className="trace-run-identity"><ModelLogo name={run.name} /><strong>{run.name}</strong><span>第 {run.attempt} 次尝试</span><code>{run.runId}</code></div><p>{question.title}</p>
      <div className="trace-detail-actions"><a className="btn btn--ghost btn--sm" href={pageHref('tasks', { task: question.id })}>查看题目</a><button className="btn btn--ghost btn--sm" onClick={() => onViewResults(question.id)}>查看单题排行</button><a className="btn btn--ghost btn--sm" href={run.assetPath} download><Download size={14} />导出轨迹</a></div>
    </header>
    <div className="trace-run-facts"><span><b>{run.completedSegments} / 7</b> 已执行阶段</span><span><b>{run.modelCalls.toLocaleString()}</b> 模型调用</span><span><b>{run.dataQueries.toLocaleString()}</b> 数据查询</span><span><b>{formatDuration(run.durationSeconds)}</b> 运行时长</span></div>
    {error ? <div className="trace-inline-empty">轨迹加载失败，请重试。<button className="text-button" onClick={() => setRetry(value => value + 1)}>重新加载</button></div> : !detail ? <div className="trace-inline-empty" role="status">正在加载阶段记录…</div> : <div className="trace-viewer">
      <aside className="trace-stage-nav" aria-label="选择运行阶段"><h2>执行阶段</h2>{Array.from({ length: 7 }, (_, index) => {
        const item = detail.stages.find(value => value.index === index);
        return <button key={index} type="button" disabled={!item} aria-pressed={index === stageIndex} onClick={() => setStageIndex(index)}><span className="trace-stage-number">{String(index + 1).padStart(2, '0')}</span><span><strong>阶段 {index + 1}</strong><small>{!item ? '无执行记录' : stageStatus(item, run)}</small></span></button>;
      })}</aside>
      <div className="trace-stage-content">
        <TraceEquityChart stages={detail.stages} selected={stageIndex} onSelect={setStageIndex} />
        {stage && <><div className="trace-stage-heading"><div><h2>阶段 {stage.index + 1} · {stage.index === 0 ? '研发与首次执行' : '策略维护与执行'}</h2><p>{formatTime(stage.startedAt)} · 北京时间 · {formatDuration(stage.durationSeconds)}</p></div><span className={`run-status run-status--${stage.metrics ? 'completed' : run.status}`}>{stageStatus(stage, run)}</span></div>
          <div className="trace-view-tabs" role="group" aria-label="阶段记录内容">{tabs.map(item => <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}</div>
          <div className="trace-tab-content">
            {tab === 'metrics' && <><p className="trace-panel-note">指标为截至本阶段的连续账户累计结果。</p>{metrics ? <div className="trace-metric-grid">{[
              ['累计收益率', metrics.return === null ? '未提供' : formatReturnRate(metrics.return)], ['最大回撤', metrics.drawdown === null ? '未提供' : formatReturnRate(metrics.drawdown)], ['日收益夏普', metrics.sharpe === null ? '未定义' : metrics.sharpe.toFixed(2)], ['期末权益', metrics.finalEquity === null ? '未提供' : formatEquity(metrics.finalEquity)], ...(metrics.excess === null ? [] : [['超额收益', formatReturnRate(metrics.excess)]])
            ].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div> : <p className="trace-inline-empty">该阶段尚未产生平台执行结果。</p>}<dl className="trace-call-facts"><div><dt>研究模型调用</dt><dd>{stage.modelCalls}</dd></div><div><dt>用户模拟调用</dt><dd>{stage.userModelCalls}</dd></div><div><dt>数据查询</dt><dd>{stage.dataQueries}</dd></div><div><dt>研究代码执行</dt><dd>{stage.researchCalls}</dd></div><div><dt>策略评估</dt><dd>{stage.evaluations}</dd></div></dl></>}
            {tab === 'events' && <><p className="trace-panel-note">按调用顺序展示研究模型的公开响应及工具名称；长响应显示文本摘录。</p><ol className="trace-event-list">{stage.events.map(event => <li key={event.call}><div className="trace-event-label"><ModelLogo name={run.name} /><strong>研究响应 #{event.call}</strong></div>{event.text && <pre>{event.text}</pre>}{event.truncated && <span className="trace-panel-note">以上为该响应的前 4,000 字符。</span>}{event.tools.length > 0 && <div className="trace-event-tools">{event.tools.map((tool, index) => <code key={index}>{tool.name}{tool.target ? ` · ${tool.target}` : ''}</code>)}</div>}</li>)}</ol>{!stage.events.length && <p className="trace-inline-empty">没有可展示的研究模型响应。</p>}</>}
            {tab === 'research' && <TraceDocumentViewer document={stage.documents.find(item => item.name === 'RESEARCH.md')} />}
            {tab === 'changes' && <TraceDocumentViewer document={stage.documents.find(item => item.name === 'CHANGELOG.md')} />}
            {tab === 'files' && <div className="trace-file-list">{stage.files.map(file => <div key={file.name}><FileText size={18} aria-hidden="true" /><div><strong>{file.name}</strong><code title={file.sha256}>{file.sha256.slice(0, 16)}…</code></div><span>{(file.bytes / 1024).toFixed(1)} KB</span><span className="file-change">{file.changed === null ? '初始版本' : file.changed ? '已更新' : '沿用'}</span></div>)}{!stage.files.length && <p className="trace-inline-empty">该阶段没有交付文件。</p>}</div>}
          </div>
        </>}
      </div>
    </div>}
  </section>;
}
