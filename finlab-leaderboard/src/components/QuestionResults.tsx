import type { CSSProperties } from 'react';
import { Download } from 'lucide-react';
import { questions } from '../data/questions';
import { downloadQuestion } from '../lib/exportCsv';
import { questionDescription, questionRankings, questionTitle } from '../lib/presentation';
import { comparableMetrics, modelNames, questionScores } from '../lib/scoring';
import type { Question, SelectQuestion } from '../types';
import { QuestionContent } from './QuestionContent';
import { QuestionMetricsTable } from './QuestionMetricsTable';
import { RankingBars } from './RankingBars';

export function QuestionResults({ question, onSelect }: { question: Question; onSelect: SelectQuestion }) {
  const rows = questionRankings(question.id);
  const completed = questionScores(question.id);
  const metricNames = { return: '收益率', drawdown: '最大回撤', sharpe: '日收益夏普' };
  const scoreMetrics = comparableMetrics(completed).map(metric => metricNames[metric]).join('、');

  return (
    <section className="fb-sec wrap" id="questions" aria-labelledby="questions-title">
      <div className="sec-head"><div><h2 id="questions-title">单题表现</h2><p>同一道题，不同的研究路径。选择题目，比较各模型的评测表现。</p></div></div>
      <div id="ds-chips" role="group" aria-label="选择评测题目">
        <div className="chip-row">
          {questions.map(item => (
            <button key={item.id} className={question.id === item.id ? 'on' : ''} aria-pressed={question.id === item.id} style={{ '--mc': '#0060b0' } as CSSProperties} onClick={() => onSelect(item.id)}>{item.id}</button>
          ))}
        </div>
      </div>
      <article className="card question-detail">
        <div className="question-meta">
          <span className="question-code">{question.id}</span><span>{question.sourceId}</span><span>{question.family}</span>
          <button className="btn btn--ghost btn--sm" onClick={() => downloadQuestion(question, rows)}><Download size={13} />导出本题</button>
        </div>
        <h3>{questionTitle(question)}</h3>
        <p lang="zh-CN">{questionDescription(question)}</p>
        <QuestionContent question={question} />
      </article>
      <div className="question-rank-head"><span>按总分排名 · 满分 100 分</span><span>{modelNames.length} 个模型</span></div>
      <RankingBars rows={rows} />
      <section className="question-metrics" aria-labelledby="question-metrics-title">
        <div className="question-metrics-head"><h3 id="question-metrics-title">本题指标明细</h3><p className="question-scroll-hint">左右滑动查看全部指标</p></div>
        <QuestionMetricsTable rows={rows} />
        <p className="fb-note" id="question-score-note">
          {completed.length < 2 ? '本题不足两个模型有完整结果，暂不计算相对总分，按 0 分展示。' : `总分暂按${scoreMetrics}的同题排名分等权平均，满分 100 分。`}
          {' '}财务指标取自七阶段连续账户终值，回撤越接近 0 越好；超额收益仅在源记录提供时展示。
          {completed.some(result => result.sharpe === null) && ' 夏普未定义时，该指标对本题所有模型统一不计分。'}
        </p>
      </section>
    </section>
  );
}
