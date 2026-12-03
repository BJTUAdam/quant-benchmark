import { models } from '../data/models';
import { overallQuestions, scoringPolicy } from './scoring';
import { formatRunStatus, formatScore, questionTitle, rankedModels } from './presentation';
import type { Question, QuestionRankedModel } from '../types';

type CsvValue = string | number | null;

export function encodeCsv(rows: CsvValue[][]) {
  return '\uFEFF' + rows.map(row => row.map(value =>
    `"${String(value ?? '').replace(/"/g, '""')}"`,
  ).join(',')).join('\r\n');
}

function downloadCsv(filename: string, rows: CsvValue[][]) {
  const url = URL.createObjectURL(new Blob([encodeCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const context: CsvValue[][] = [
  ['数据状态', 'Benchmark30 2026-11-25 修订题库；SWE-2 / Qwen 3.8 Flash / DeepSeek 4.1 Flash 正式批次'],
  ...Object.entries(models).map(([name, model]) => ['数据来源', name, model.modelId, model.sourceBatch, model.batchId]),
  ['综合计分题目', overallQuestions.map(item => `${item.id} (${item.sourceId})`).join(' / ')],
  ['综合口径', scoringPolicy.overallScope === 'common' ? '三模型共同完成的题目等权平均' : '全部30题等权平均，未完成的单题总分记0'],
  ['暂定计分规则', `${scoringPolicy.metrics.map(metric => ({ return: '收益率', drawdown: '最大回撤', sharpe: '日收益夏普' })[metric]).join('、')}的同题排名百分位等权平均；并列取平均名次；本题任一完整结果缺少某项指标时，所有模型统一不计该项；超额收益不参与总分`],
  ['数值口径', '财务指标来自最终七阶段连续账户；收益率、回撤、超额收益导出为百分数，夏普不乘100；期末权益保持源记录单位'],
  ['总分精度', '与页面一致，保留一位小数；金融原始指标保持源数据精度'],
  ['缺失值', '失败、暂停或不足两个完整结果时相对总分按0展示；财务原始指标缺失保留为空，不填造0；不使用失败尝试的部分阶段数据'],
];

export function downloadOverall() {
  downloadCsv('finlab-overall.csv', [
    ...context,
    ['模型', '模型标识', '综合得分', '完成题目数', '综合计分题目数'],
    ...rankedModels.map(row => [row.name, row.org, formatScore(row.composite), row.completed, overallQuestions.length]),
  ]);
}

export function downloadQuestion(question: Question, rows: QuestionRankedModel[]) {
  downloadCsv(`finlab-${question.id}.csv`, [
    ...context,
    ['题目', question.id, questionTitle(question)],
    ['原始任务编号', question.sourceId],
    ['题目分类', question.family],
    ['模型', '总分', '累计收益率（%）', '最大回撤（%）', '日收益夏普', '超额收益（%）', '期末权益', '运行状态', '完成阶段数', '基准收益率（%）', '运行编号', '尝试次数'],
    ...rows.map(({ name, composite, result }) => [name, formatScore(composite),
      result.return === null ? null : result.return * 100,
      result.drawdown === null ? null : result.drawdown * 100,
      result.sharpe, result.excess === null ? null : result.excess * 100,
      result.finalEquity, formatRunStatus(result), result.completedSegments,
      result.benchmarkReturn === null ? null : result.benchmarkReturn * 100,
      result.runId, result.attempt,
    ]),
  ]);
}
