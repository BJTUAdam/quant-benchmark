import { modelColor } from '../data/models';
import { formatScore, rankOf } from '../lib/presentation';
import type { RankedModel } from '../types';
import { ModelLogo } from './ModelLogo';

export function RankingBars({ rows }: { rows: RankedModel[] }) {
  return (
    <ol className="fin-ranking" aria-label="模型排名">
      {rows.map(row => {
        const rank = rankOf(row, rows);
        return (
          <li className={`fb-row${row.composite === 0 ? ' is-zero' : rank === 1 ? ' is-leading' : ''}`} key={row.name} aria-label={`第 ${rank} 名: ${row.name}, ${formatScore(row.composite)} 分，满分 100 分`}>
            <span className="fb-pos">{String(rank).padStart(2, '0')}</span>
            <span className="fb-name"><ModelLogo name={row.name} /><span>{row.name}</span></span>
            <span className="fb-track" aria-hidden="true">
              <span className="fb-bar" style={{ width: `${row.composite}%`, background: row.composite === 0 ? '#a1a8b5' : modelColor(row.name) }} />
            </span>
            <strong className="fb-val">{formatScore(row.composite)}</strong>
          </li>
        );
      })}
    </ol>
  );
}
