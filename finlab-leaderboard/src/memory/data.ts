export type Stage = {
  segment: number;
  return: number;
  drawdown: number | null;
  reads: number;
  writes: number;
  calls: number;
  seconds: number;
};

export type Run = {
  task: string;
  runId: string;
  audit: "passed";
  return: number;
  drawdown: number | null;
  sharpe: number | null;
  benchmarkReturn: number | null;
  excessReturn: number | null;
  equity: number | null;
  stages: Stage[];
};

export type MemoryGroup = {
  id: string;
  label: string;
  runs: Run[];
};

export type Batch = {
  id: string;
  model: string;
  date: string;
  temperature: number;
  maxCalls: number;
  groups: MemoryGroup[];
};

export type Results = {
  schemaVersion: number;
  dataset: string;
  tasks: string[];
  batches: Batch[];
};

export const colors: Record<string, string> = {
  "no-memory": "#64748b",
  "hindsight": "#8f6f29",
  "mcp-memory-service": "#216d78",
  "memos": "#6452a2",
  "graphiti": "#a34d4a",
  "mem-plugin": "#167560",
};

export const percent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format;

export const decimal = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format;

const signedDecimal = new Intl.NumberFormat("zh-CN", {
  signDisplay: "exceptZero",
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
}).format;

export const points = (value: number) => signedDecimal(value * 100);

export function duration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} 分` : `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
}

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function summarize(group: MemoryGroup, baseline: MemoryGroup) {
  const baselineByTask = new Map(baseline.runs.map((run) => [run.task, run]));
  const differences = group.runs.flatMap((run) => {
    const reference = baselineByTask.get(run.task);
    return reference ? [run.return - reference.return] : [];
  });
  const totals = { reads: 0, writes: 0, calls: 0, seconds: 0, used: 0 };
  for (const run of group.runs) {
    if (run.stages.some((stage) => stage.reads || stage.writes)) totals.used += 1;
    for (const stage of run.stages) {
      totals.reads += stage.reads;
      totals.writes += stage.writes;
      totals.calls += stage.calls;
      totals.seconds += stage.seconds;
    }
  }
  return {
    group,
    paired: differences.length,
    delta: mean(differences),
    wins: differences.filter((difference) => difference > 1e-10).length,
    completed: group.runs.length,
    meanReturn: mean(group.runs.map((run) => run.return)),
    drawdown: mean(group.runs.flatMap((run) => run.drawdown === null ? [] : [run.drawdown])),
    reads: totals.reads,
    writes: totals.writes,
    used: totals.used,
    calls: group.runs.length ? totals.calls / group.runs.length : null,
    seconds: group.runs.length ? totals.seconds / group.runs.length : null,
  };
}

export type GroupSummary = ReturnType<typeof summarize>;
