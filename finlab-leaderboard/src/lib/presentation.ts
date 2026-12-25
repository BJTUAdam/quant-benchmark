import { compareValues, compositeScore, questionResults, questionScores, summaries } from './scoring';
import type { Question, QuestionRankedModel, RankedModel, RunResult } from '../types';

// Only ranking scores use the zero presentation convention; raw metrics stay null.
export const scoreOrZero = (value: number | null | undefined) =>
  value != null && Number.isFinite(value) ? value : 0;

export const rankedModels = summaries
  .map(model => ({ ...model, composite: scoreOrZero(model.composite) }))
  .sort((a, b) => compareValues(a.composite, b.composite));

export function questionRankings(id: string): QuestionRankedModel[] {
  const records = questionScores(id);
  return questionResults(id).map(result => {
    return {
      name: result.name,
      composite: scoreOrZero(compositeScore(result, records)),
      result,
    };
  }).sort((a, b) => compareValues(a.composite, b.composite));
}

export const formatScore = (value: number) => value.toFixed(1);
export const formatReturnRate = (value: number) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(2)}%`;
export const formatEquity = (value: number) => new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
export const formatRunStatus = (result: RunResult) => result.status === 'completed'
  ? '已完成' : `${result.status === 'paused' ? '已暂停' : '运行失败'} · ${result.completedSegments}/7 阶段`;
export const rankOf = (row: RankedModel, rows: RankedModel[]) => rows.findIndex(model => model.composite === row.composite) + 1;
export const questionTitle = (question: Question) => question.name;
export const questionDescription = (question: Question) => question.title;
