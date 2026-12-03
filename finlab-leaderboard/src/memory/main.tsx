import {
  Activity, ArrowDown, ArrowUp, ArrowUpDown, BookOpen, ChartNoAxesColumn, Database, History,
  Info, Layers, ListTree, Minus, Network, Puzzle, Timer, Trophy,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Batch, BatchEntry, GroupSummary, colors, decimal, duration, loadBatch, loadBatchIndex, percent, points, summarize } from "./data";
import { BatchOverview, BatchPicker } from "./BatchOverview";
import { TaskDetails } from "./TaskDetails";
import "./memory.css";

const pages = [
  { id: "ranking", label: "对照榜单", icon: Trophy },
  { id: "methods", label: "评测方法", icon: BookOpen },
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

function Methods() {
  return (
    <section className="reading-panel" aria-labelledby="method-title">
      <h1 id="method-title"><BookOpen size={27} aria-hidden="true" />评测方法</h1>
      <dl>
        <dt>题集与对照</dt>
        <dd>每批使用自己的题集。首批导入的是 FinLab Work v2 原始十题，t01–t08、q08、q09。每题先研究，再完成七个保留账户状态的正式阶段。同一批中逐题校验数据版本、时间窗口、账户规则和模型预算。</dd>
        <dt>批次</dt>
        <dd>各批次分别对照自己的无记忆基线，每个条件每题各取一条历史有效轨迹。2026-11-25 的 SWE-2 批次包含四个开源框架，2026-11-23 的 DeepSeek Flash 批次包含日线频率修复后测试的 mem-plugin。</dd>
        <dt>财务指标与单位</dt>
        <dd>取七阶段结束的连续账户结果。收益差以百分点（pp）表示。例如 4% 相对 1% 为 +3 个百分点。最大回撤以负值展示，越接近 0 越浅。市场基准收益来自原始回测报告，和无记忆组的对照指标各自展示。缺失指标显示为“—”。</dd>
        <dt>记忆指标</dt>
        <dd>按历史轨迹里的 MCP 工具名计数，覆盖题数为至少发起一次检索或写入的题数。各框架保留当时使用的接入配置。计数范围止于 Agent 发起的调用，服务内部操作、调用成功率、相关性与检索质量需要额外证据。</dd>
        <dt>运行开销</dt>
        <dd>采用模型调用计数和七阶段记录耗时，不同批次的服务状态及并发条件可能有差异。历史轨迹中的用量记录覆盖不齐，本版以调用次数为统一口径。</dd>
      </dl>
    </section>
  );
}

function Design() {
  return (
    <section className="reading-panel" aria-labelledby="design-title">
      <h1 id="design-title"><Layers size={27} aria-hidden="true" />mem-plugin 的设计</h1>
      <p>作为独立 MCP 服务部署。Agent 通过授权请求读写记忆，服务按用户、namespace 和 scope 隔离数据。基准测试为每次运行提供独立的记忆空间。</p>
      <h3>从原子记录到可追溯的高层记忆</h3>
      <ol className="levels">
        <li><span>L0</span><strong>原子记忆</strong><p>记录可独立理解的事实、事件或决定。</p></li>
        <li><span>L1</span><strong>主题记忆</strong><p>归纳同一主题或事件的发现。</p></li>
        <li><span>L2</span><strong>领域记忆</strong><p>归纳跨主题、可复用的规律。</p></li>
        <li><span>L3</span><strong>用户画像</strong><p>沉淀有持续证据的偏好和目标。</p></li>
      </ol>
      <h3>写入与召回</h3>
      <p>PostgreSQL 在同一事务中保存原子记忆、审计和后台任务记录。后台在证据充分时生成上层记忆，并保留到原始记录的来源关系。</p>
      <p>召回时可以按时间和结构化字段过滤，用关键词检索。启用向量检索时用 RRF 融合候选，重排可独立配置。</p>
      <p className="design-note">此处描述当前实现。榜单中的历史 mem-plugin 版本见 DeepSeek Flash 批次，轨迹仅展示当时留存的观测指标。</p>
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
                onClick={() => setPage(id)}><Icon size={16} aria-hidden="true" />{label}</button>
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
        {page === "methods" && <Methods />}
        {page === "design" && <Design />}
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
