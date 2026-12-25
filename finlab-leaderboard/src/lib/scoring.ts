import { models } from '../data/models';
import { questionSetId, questions } from '../data/questions';
import { resultQuestionSetId, scores } from '../data/results';
import type { Metric, RunResult } from '../types';

// Provisional ranking policy, kept together so the benchmark owner can revise it.
export const scoringPolicy: { metrics: Metric[]; overallScope: 'common' | 'all' } = {
  metrics: ['return', 'drawdown', 'sharpe'],
  overallScope: 'common',
};

export const questionResults = (id: string): RunResult[] =>
  resultQuestionSetId === questionSetId ? scores[id] ?? [] : [];
export const modelNames = Object.keys(models);

export function validScores(records: RunResult[]) {
  return records.filter(record => record.status === 'completed' &&
    record.return !== null && Number.isFinite(record.return) &&
    record.drawdown !== null && Number.isFinite(record.drawdown) &&
    record.completedSegments === 7);
}

export const questionScores = (id: string) => validScores(questionResults(id));
export const commonQuestions = questions.filter(question =>
  modelNames.length >= 2 && modelNames.every(name => questionScores(question.id).some(score => score.name === name)),
);
export const overallQuestions = scoringPolicy.overallScope === 'common' ? commonQuestions : questions;

// Missing Sharpe (e.g. a flat account) is not a numeric zero. Omit that metric
// for every peer on the same question, keeping a shared comparison basis.
export function comparableMetrics(peers: RunResult[]) {
  return scoringPolicy.metrics.filter(metric => peers.every(peer =>
    peer[metric] !== null && Number.isFinite(peer[metric]),
  ));
}

// Ties share their mean rank. Signed drawdown is closer to zero when better.
export function percentile(value: number, values: number[]): number | null {
  if (values.length < 2) return null;
  const lower = values.filter(other => other < value).length;
  const equal = values.filter(other => other === value).length;
  return 100 * (lower + (equal - 1) / 2) / (values.length - 1);
}

export function compositeScore(record: RunResult, peers: RunResult[]): number | null {
  const validPeers = validScores(peers);
  if (!validPeers.includes(record) || validPeers.length < 2) return null;
  const metrics = comparableMetrics(validPeers);
  if (!metrics.length) return null;
  return metrics.reduce((total, metric) =>
    total + percentile(record[metric]!, validPeers.map(peer => peer[metric]!))!, 0,
  ) / metrics.length;
}

const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export const summaries = modelNames.map(name => ({
  name,
  org: models[name].modelId,
  completed: questions.filter(question => questionScores(question.id).some(record => record.name === name)).length,
  composite: mean(overallQuestions.map(question => {
    const peers = questionScores(question.id);
    const record = peers.find(record => record.name === name);
    return record ? compositeScore(record, peers) ?? 0 : 0;
  })),
}));

export function compareValues(a: number | null, b: number | null) {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  return b - a;
}
