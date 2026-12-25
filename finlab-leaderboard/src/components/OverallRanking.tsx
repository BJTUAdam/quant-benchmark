import { useState } from 'react';
import { Download } from 'lucide-react';
import { downloadOverall } from '../lib/exportCsv';
import { rankedModels } from '../lib/presentation';
import { ModelChart } from './ModelChart';
import { OverallRankingTable } from './OverallRankingTable';

export function OverallRanking() {
  const [view, setView] = useState<'table' | 'chart'>('table');
  const [showAllColumns, setShowAllColumns] = useState(false);

  return (
    <section className="fb-sec wrap overview-section" id="ranking" aria-labelledby="ranking-title">
      <div className="sec-head overview-head">
        <div><h2 id="ranking-title">模型综合排行</h2></div>
        <div className="overview-actions">
          <div className="overview-view-switch" role="group" aria-label="综合排行展示方式">
            <button type="button" aria-pressed={view === 'table'} aria-controls="overall-view" onClick={() => setView('table')}>榜单</button>
            <button type="button" aria-pressed={view === 'chart'} aria-controls="overall-view" onClick={() => setView('chart')}>柱状图</button>
            {view === 'table' && <button type="button" aria-pressed={showAllColumns} aria-controls="overall-view" onClick={() => setShowAllColumns(value => !value)}>全部列</button>}
          </div>
          <button className="btn btn--ghost btn--sm" onClick={downloadOverall}><Download size={14} />导出数据</button>
        </div>
      </div>
      <div id="overall-view" className={`overview-panel overview-panel--${view}`} tabIndex={view === 'table' && showAllColumns ? 0 : undefined} role="region" aria-label="综合排行内容">
        {view === 'table' ? <OverallRankingTable rows={rankedModels} showAllColumns={showAllColumns} /> : <ModelChart rows={rankedModels} />}
      </div>
    </section>
  );
}
