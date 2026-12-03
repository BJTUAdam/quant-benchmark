import { formatEquity, formatReturnRate, formatRunStatus, formatScore } from '../lib/presentation';
import type { QuestionRankedModel } from '../types';
import { ModelLogo } from './ModelLogo';

function MetricCell({ value, format, missing = '未提供' }: { value: number | null; format: (value: number) => string; missing?: string }) {
  return <td className={value === null || value === 0 ? 'score-zero' : undefined}>{value === null ? missing : format(value)}</td>;
}

export function QuestionMetricsTable({ rows }: { rows: QuestionRankedModel[] }) {
  return (
    <div className="question-score-scroll" tabIndex={0} role="region" aria-label="本题指标明细，可左右滑动" aria-describedby="question-score-note">
      <table className="question-scores-table">
        <caption className="sr-only">各模型单题指标明细，按总分降序排列</caption>
        <thead><tr><th scope="col">模型</th><th scope="col">总分</th><th scope="col">累计收益率</th><th scope="col">最大回撤</th><th scope="col">日收益夏普</th><th scope="col">超额收益</th><th scope="col">期末权益</th></tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.name} data-model={row.name} className={row.result.status !== 'completed' ? 'is-zero' : undefined}>
              <th scope="row" title={`运行编号：${row.result.runId}`}>
                <span className="question-model"><ModelLogo name={row.name} /><span>{row.name}</span></span>
                {row.result.status !== 'completed' && <span className="question-run-status">{formatRunStatus(row.result)}</span>}
              </th>
              <td className={`question-total${row.composite === 0 ? ' score-zero' : ''}`}>{formatScore(row.composite)}</td>
              {row.result.status === 'completed' ? <>
                <MetricCell value={row.result.return} format={formatReturnRate} />
                <MetricCell value={row.result.drawdown} format={formatReturnRate} />
                <MetricCell value={row.result.sharpe} format={value => value.toFixed(2)} missing="未定义" />
                <MetricCell value={row.result.excess} format={formatReturnRate} />
                <MetricCell value={row.result.finalEquity} format={formatEquity} />
              </> : <td className="question-no-result" colSpan={5}>未生成完整连续账户结果</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
