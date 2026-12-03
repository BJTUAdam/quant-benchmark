import {
  Activity, ArrowDown, ArrowUp, ArrowUpDown, ChartNoAxesColumn, Database, History,
  Info, Layers, ListTree, Minus, Network, Puzzle, Timer, Trophy,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Batch, BatchEntry, GroupSummary, colors, decimal, duration, loadBatch, loadBatchIndex, percent, points, summarize } from "./data";
import { BatchOverview, BatchPicker } from "./BatchOverview";
import { MemoryDesign } from "./MemoryDesign";
import { TaskDetails } from "./TaskDetails";
import "./memory.css";

const pages = [
  { id: "ranking", label: "对照榜单", icon: Trophy },
  { id: "design", label: "mem-plugin 设计", icon: Layers },
] as const;

type Page = typeof pages[number]["id"];
type Metric = Exclude<keyof GroupSummary, "group" | "paired">;
type Column = {
  key: Metric;
  label: string;
  format?: (value: number) => string;
  ascending?: boolean;
};

const views = {
  performance: {
    label: "收益表现",
    icon: ChartNoAxesColumn,
    note: "收益增量（pp）按同题相减后等权平均。跑赢题数采用同一无记忆组作基线。",
    columns: [
      { key: "delta", label: "相对无记忆 · pp" },
      { key: "meanReturn", label: "平均累计收益", format: percent },
      { key: "drawdown", label: "平均最大回撤", format: percent },
      { key: "wins", label: "跑赢题数" },
      { key: "completed", label: "完成题数" },
    ],
  },
  memory: {
    label: "记忆调用",
    icon: Database,
    note: "统计 Agent 轨迹中可识别的 MCP 检索与写入请求。调用次数反映使用频率，内容质量需要另行评估。",
    columns: [
      { key: "reads", label: "检索请求" },
      { key: "writes", label: "写入请求" },
      { key: "used", label: "调用覆盖题数" },
    ],
  },
  overhead: {
    label: "运行开销",
    icon: Timer,
    note: "按题平均。模型调用含执行 Agent 和模拟用户；耗时为七个正式阶段的记录耗时之和。",
    columns: [
      { key: "seconds", label: "平均阶段耗时之和", format: duration, ascending: true },
      { key: "calls", label: "平均模型调用", format: decimal, ascending: true },
    ],
  },
} satisfies Record<string, { label: string; icon: typeof Timer; note: string; columns: Column[] }>;

type View = keyof typeof views;
type Sort = { key: Metric; ascending: boolean };

const groupIcons: Record<string, typeof Database> = {
  "no-memory": Minus,
  hindsight: History,
  "mcp-memory-service": Database,
  memos: Layers,
  graphiti: Network,
  "mem-plugin": Puzzle,
};

function compare(a: GroupSummary, b: GroupSummary, sort: Sort) {
  const first = a[sort.key];
  const second = b[sort.key];
  if (first === null) return second === null ? 0 : 1;
  if (second === null) return -1;
  return sort.ascending ? first - second : second - first;
}

function DeltaCell({ value, scale }: { value: number; scale: number }) {
  const tone = value < 0 ? "negative" : "positive";
  return (
    <div className={`delta-cell ${tone}`}>
      <span className="delta-track" aria-hidden="true">
        <i style={{
          width: `${Math.abs(value) / scale * 50}%`,
          [value < 0 ? "right" : "left"]: "50%",
        }} />
      </span>
      <span>{points(value)}</span>
    </div>
  );
}

function Ranking({ batch, taskCount, onInspect }: {
  batch: Batch;
  taskCount: number;
  onInspect: (groupId: string) => void;
}) {
  const [view, setView] = useState<View>("performance");
  const [sort, setSort] = useState<Sort>({ key: "delta", ascending: false });
  const baseline = batch.groups.find((group) => group.id === "no-memory")!;
  const frameworkSummaries = batch.groups.filter((group) => group.id !== baseline.id)
    .map((group) => summarize(group, baseline));
  const ranked = [...frameworkSummaries].sort((a, b) => compare(a, b, { key: "delta", ascending: false }));
  const sorted = [...frameworkSummaries].sort((a, b) => compare(a, b, sort));
  const deltaScale = Math.max(...ranked.map((row) => Math.abs(row.delta ?? 0)), 0.0001);
  const columns: Column[] = views[view].columns;

  function selectView(next: View) {
    const first: Column = views[next].columns[0];
    setView(next);
    setSort({ key: first.key, ascending: first.ascending ?? false });
  }

  function cell(row: GroupSummary, column: Column) {
    const value = row[column.key];
    if (value === null || (row.group.id === baseline.id && ["delta", "wins"].includes(column.key))) return "—";
    if (column.key === "delta") return <DeltaCell value={value} scale={deltaScale} />;
    if (column.key === "wins") return `${value} / ${row.paired}`;
    if (column.key === "completed" || column.key === "used") return `${value} / ${taskCount}`;
    return column.format ? column.format(value) : value.toLocaleString("zh-CN");
  }

  return (
    <section aria-labelledby="ranking-title">
      <div className="ranking-panel">
        <header className="section-heading ranking-heading">
          <h2 id="ranking-title"><Trophy size={21} aria-hidden="true" />框架对比</h2>
          <div className="switches" role="group" aria-label="对照指标">
            {(Object.keys(views) as View[]).map((id) => {
              const Icon = views[id].icon;
              return (
                <button key={id} type="button" aria-pressed={view === id} onClick={() => selectView(id)}>
                  <Icon size={15} aria-hidden="true" />{views[id].label}
                </button>
              );
            })}
          </div>
        </header>
        <div className="table-scroll">
          <table className="data-table ranking-table">
            <caption className="sr-only">{batch.model} · {views[view].label}</caption>
            <thead><tr>
              {view === "performance" && <th scope="col" className="rank">名次</th>}
              <th scope="col" className="condition">记忆条件</th>
              {columns.map((column) => {
                const current = sort.key === column.key;
                const Icon = !current ? ArrowUpDown : sort.ascending ? ArrowUp : ArrowDown;
                return (
                  <th key={column.key} scope="col"
                    aria-sort={current ? sort.ascending ? "ascending" : "descending" : undefined}>
                    <button type="button" className="sort"
                      onClick={() => setSort({
                        key: column.key,
                        ascending: current ? !sort.ascending : column.ascending ?? false,
                      })}>
                      {column.label}<Icon size={13} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
              <th scope="col">详情</th>
            </tr></thead>
            <tbody>
              {[summarize(baseline, baseline), ...sorted].map((row) => {
                const isBaseline = row.group.id === baseline.id;
                const Icon = groupIcons[row.group.id] ?? Database;
                const rank = isBaseline ? null : ranked.findIndex((entry) => entry.delta === row.delta) + 1;
                return (
                  <tr key={row.group.id} className={isBaseline ? "baseline" : undefined}>
                    {view === "performance" &&
                      <td className="rank"><span className={rank === 1 ? "rank-first" : undefined}>{rank ?? "—"}</span></td>}
                    <th scope="row">
                      <span className="group-label">
                        <span className="group-mark" style={{ color: colors[row.group.id] }}><Icon size={16} aria-hidden="true" /></span>
                        <span>{row.group.label}</span>{isBaseline && <span className="baseline-tag">基线</span>}
                      </span>
                    </th>
                    {columns.map((column) => <td key={column.key}>{cell(row, column)}</td>)}
                    <td><button type="button" className="inspect-button" aria-label={`查看 ${row.group.label} 的阶段轨迹`}
                      onClick={() => onInspect(row.group.id)}><ListTree size={15} aria-hidden="true" />轨迹</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="table-note"><Info size={15} aria-hidden="true" />{views[view].note}</p>
      </div>
    </section>
  );
}

function Leaderboard({ batches }: { batches: BatchEntry[] }) {
  const [page, setPage] = useState<Page>("ranking");
  const [batch, setBatch] = useState<Batch | null>(null);
  const [request, setRequest] = useState<{ entry: BatchEntry } | null>({ entry: batches[0] });
  const [failed, setFailed] = useState(false);
  const [task, setTask] = useState("");
  const [groupId, setGroupId] = useState("");
  const loadedBatches = useRef(new Map<string, Batch>());

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { entry } = request;
    const cached = loadedBatches.current.get(entry.id);
    const result = cached ? Promise.resolve(cached) : loadBatch(entry, controller.signal);
    result.then((next) => {
      if (controller.signal.aborted) return;
      loadedBatches.current.set(next.id, next);
      setTask((current) => next.tasks.includes(current) ? current : next.tasks[0]);
      setGroupId((current) => next.groups.some((group) => group.id === current)
        ? current : next.groups.find((group) => group.id !== "no-memory")?.id ?? "no-memory");
      setBatch(next);
      setRequest(null);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [request]);

  function selectBatch(id: string) {
    const entry = batches.find((item) => item.id === id);
    if (!entry) return;
    setFailed(false);
    setRequest(entry.id === batch?.id ? null : { entry });
  }

  function inspectTask(nextTask: string, nextGroup: string) {
    setTask(nextTask);
    setGroupId(nextGroup);
    const heading = document.getElementById("task-title");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
  }

  function navigate(nextPage: Page) {
    if (nextPage === page) return;
    setPage(nextPage);
    window.scrollTo(0, 0);
  }

  return (
    <>
      <a className="skip-link" href="#content">跳到正文</a>
      <header className="site-header">
        <div className="site-header-inner">
          <div className="wordmark">
            <Activity className="wordmark-icon" size={24} aria-hidden="true" />
            <strong>FinLab</strong><span>Memory Benchmark</span>
          </div>
          <nav aria-label="记忆评测导航">
            {pages.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" aria-current={page === id ? "page" : undefined}
                onClick={() => navigate(id)}><Icon size={16} aria-hidden="true" />{label}</button>
            ))}
          </nav>
        </div>
      </header>
      <main id="content" className="container">
        {page === "ranking" && (
          <>
            {batch && <BatchOverview batch={batch} onInspect={inspectTask} />}
            <BatchPicker batches={batches} batch={batch} onChange={selectBatch} />
            {request && <p className="loading" role={failed ? "alert" : "status"}>
              {failed ? `无法加载 ${request.entry.model} 批次，请再次点选重试。` : `正在加载 ${request.entry.model} 批次…`}
            </p>}
            {batch && <>
              <Ranking batch={batch} taskCount={batch.tasks.length} onInspect={(group) => inspectTask(task, group)} />
              <TaskDetails batch={batch} tasks={batch.tasks} task={task} groupId={groupId}
                onTaskChange={setTask} onGroupChange={setGroupId} />
            </>}
          </>
        )}
        {page === "design" && <MemoryDesign />}
      </main>
      <footer className="site-footer">FinLab · 记忆对照实验</footer>
    </>
  );
}

function App() {
  const [batches, setBatches] = useState<BatchEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    loadBatchIndex(controller.signal)
      .then((entries) => { if (!controller.signal.aborted) setBatches(entries); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  if (batches) return <Leaderboard batches={batches} />;
  return <main className="container loading" role={failed ? "alert" : "status"}>
    {failed ? "无法加载批次索引。请刷新页面重试。" : "正在加载历史评测批次…"}
  </main>;
}

createRoot(document.getElementById("root")!).render(<App />);
