import { formatEquity } from '../../lib/presentation';
import type { TraceStage } from '../../types';

export function TraceEquityChart({ stages, selected, onSelect }: { stages: TraceStage[]; selected: number; onSelect: (index: number) => void }) {
  const points = stages.filter(stage => stage.metrics?.finalEquity != null).map(stage => ({ index: stage.index, equity: stage.metrics!.finalEquity! }));
  if (!points.length) return <div className="trace-chart-empty">尚无阶段执行结果</div>;
  const values = points.map(point => point.equity);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max((high - low) * 0.15, Math.abs(high) * 0.002, 1);
  const min = low - pad, max = high + pad;
  const x = (index: number) => 68 + index / 6 * 540;
  const y = (value: number) => 20 + (max - value) / (max - min) * 126;
  return <figure className="trace-equity-chart"><figcaption>连续账户权益</figcaption><svg viewBox="0 0 640 185" role="group" aria-label="连续账户权益，选择节点查看对应阶段">
    {[min, (min + max) / 2, max].map(value => <g key={value}><line x1="68" x2="608" y1={y(value)} y2={y(value)} className="equity-grid" /><text x="58" y={y(value) + 4} textAnchor="end" className="equity-label">{(value / 10000).toFixed(1)}万</text></g>)}
    <polyline fill="none" stroke="#0060b0" strokeWidth="2.5" points={points.map(point => `${x(point.index)},${y(point.equity)}`).join(' ')} />
    {Array.from({ length: 7 }, (_, index) => <text key={index} x={x(index)} y="176" textAnchor="middle" className="equity-label">阶段 {index + 1}</text>)}
    {points.map(point => <g key={point.index} role="button" tabIndex={0} aria-label={`查看阶段 ${point.index + 1}，账户权益 ${formatEquity(point.equity)}`} onClick={() => onSelect(point.index)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(point.index); } }} className="equity-point"><circle cx={x(point.index)} cy={y(point.equity)} r="12" fill="transparent" /><circle cx={x(point.index)} cy={y(point.equity)} r={selected === point.index ? 5.5 : 3.5} fill={selected === point.index ? '#183898' : '#fff'} stroke="#0060b0" strokeWidth="2" /></g>)}
  </svg></figure>;
}
