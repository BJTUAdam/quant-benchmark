import { useId, type CSSProperties } from 'react';
import { modelColor } from '../data/models';
import { formatScore } from '../lib/presentation';
import type { RankedModel } from '../types';

export function ModelChart({ rows, variant = 'inline' }: { rows: RankedModel[]; variant?: 'hero' | 'inline' }) {
  const captionId = useId();
  return (
    <figure className={`model-chart${variant === 'hero' ? ' model-chart--hero' : ''}`} style={{ '--column-count': Math.max(1, rows.length) } as CSSProperties} aria-labelledby={captionId}>
      <figcaption><span id={captionId}>{variant === 'hero' ? '模型综合表现' : '综合得分对比'}</span>{variant === 'hero' && <a href="#ranking">查看完整排行</a>}</figcaption>
      <div className="column-scroll" tabIndex={0} role="region" aria-label="模型综合表现柱状图，模型较多时可左右滑动">
        <div className="column-canvas">
          <div className="column-plot">
            <div className="column-grid" aria-hidden="true">
              {[0, 25, 50, 75, 100].map(tick => <div className="column-gridline" key={tick} style={{ bottom: `${tick}%` }}><span>{tick}</span></div>)}
            </div>
            <div className="column-bars">
              {rows.map(row => (
                <div className={`column-slot${row.composite === 0 ? ' is-zero' : ''}`} key={row.name} aria-label={`${row.name}，综合得分 ${formatScore(row.composite)} 分，满分 100 分`}>
                  <div className="column-bar" style={{ height: `${row.composite}%`, background: `linear-gradient(180deg, ${modelColor(row.name)}, ${modelColor(row.name)}bb)` }}>
                    <strong className="column-value">{formatScore(row.composite)}</strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="column-labels" aria-hidden="true">
            {rows.map(row => (
              <div className={row.composite === 0 ? 'is-zero' : undefined} key={row.name}>
                <span title={row.name}>{row.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="column-note">综合得分 · 满分 100 分</p>
    </figure>
  );
}
