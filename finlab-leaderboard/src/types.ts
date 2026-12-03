export type Metric = 'return' | 'drawdown' | 'sharpe';
export type RunStatus = 'completed' | 'failed' | 'paused';

// Financial rates retain the source's fractional units (0.01 = 1%).
// Missing or incomplete final metrics stay null; they are never fabricated zeros.
export interface RunResult extends Record<Metric, number | null> {
  name: string;
  sourceId: string;
  runId: string;
  attempt: number;
  status: RunStatus;
  completedSegments: number;
  excess: number | null;
  benchmarkReturn: number | null;
  finalEquity: number | null;
}

export interface Question {
  id: string;
  sourceId: string;
  sections: { title: string; content: string }[];
  family: string;
  name: string;
  shortName: string;
  title: string;
  description: string;
  subtitle: string;
  asset: string;
  benchmark: string;
}

export interface Model {
  icon?: string;
  provider: string;
  color: string;
  modelId: string;
  sourceBatch: string;
  batchId: string;
}

export interface RankedModel {
  name: string;
  composite: number;
}

export interface OverallRankedModel extends RankedModel {
  org: string;
  completed: number;
}

export interface QuestionRankedModel extends RankedModel {
  result: RunResult;
}

export type SelectQuestion = (id: string, scroll?: boolean) => void;

export interface TraceSummary extends RunResult {
  questionId: string;
  startedAt: number | null;
  finishedAt: number | null;
  durationSeconds: number | null;
  stageCount: number;
  modelCalls: number;
  dataQueries: number;
  researchCalls: number;
  evaluations: number;
  assetPath: string;
}

export interface TraceDocument {
  name: string;
  path: string;
  redacted: boolean;
}

export interface TraceStage {
  index: number;
  status: string;
  startedAt: number | null;
  finishedAt: number | null;
  durationSeconds: number | null;
  modelCalls: number;
  userModelCalls: number;
  dataQueries: number;
  researchCalls: number;
  evaluations: number;
  metrics: { return: number | null; drawdown: number | null; sharpe: number | null; excess: number | null; finalEquity: number | null } | null;
  files: { name: string; bytes: number; sha256: string; changed: boolean | null }[];
  documents: TraceDocument[];
  events: { call: number; text: string; truncated: boolean; tools: { name: string; target?: string }[] }[];
}

export interface TraceDetail {
  schemaVersion: 1;
  runId: string;
  questionId: string;
  stages: TraceStage[];
}
