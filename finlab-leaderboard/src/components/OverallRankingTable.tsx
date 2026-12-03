import { models } from '../data/models';
import { formatScore, rankOf } from '../lib/presentation';
import type { OverallRankedModel } from '../types';
import { ModelLogo } from './ModelLogo';

export function OverallRankingTable({ rows, showAllColumns }: { rows: OverallRankedModel[]; showAllColumns: boolean }) {
  return (
    <table className={`overall-ranking-table${showAllColumns ? ' is-expanded' : ''}`}>
      <caption className="sr-only">模型综合排行，按暂定综合得分从高到低排列，满分 100 分</caption>
      <thead>
        <tr>
          <th scope="col">排名</th><th scope="col">模型</th>
          <th className="overall-score-column" scope="col"><span title="暂定的模型间相对排名分，满分 100 分">综合得分</span></th>
          {showAllColumns && <><th scope="col" className="overall-extra">提供方</th><th scope="col" className="overall-extra">完成题数</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => {
          const rank = rankOf(row, rows);
          return (
            <tr key={row.name} data-rank={rank} className={row.composite === 0 ? 'is-zero' : undefined}>
              <td><span className="overall-position">{String(rank).padStart(2, '0')}</span></td>
              <th scope="row"><span className="overall-model"><ModelLogo name={row.name} /><span>{row.name}</span></span></th>
              <td className="overall-score-column"><strong className="overall-score">{formatScore(row.composite)}</strong></td>
              {showAllColumns && <><td className="overall-extra">{models[row.name]?.provider ?? row.org}</td><td className="overall-extra">{row.completed}</td></>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
