import { Activity, BadgeCheck, ListTree } from "lucide-react";
import { useEffect, useRef } from "react";
import { Batch, MemoryGroup, Run, colors, decimal, duration, percent, points } from "./data";

type TaskRow = { group: MemoryGroup; run: Run };

function TrajectoryChart({ rows, groupId, onGroupChange }: {
  rows: TaskRow[];
  groupId: string;
  onGroupChange: (id: string) => void;
}) {
  const chart = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = chart.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !rows.length) return;

    const returns = rows.flatMap(({ run }) => run.stages.map((stage) => stage.return));
    const highest = Math.max(0, ...returns);
    const lowest = Math.min(0, ...returns);
    const padding = Math.max(0.01, (highest - lowest) * 0.08);
    const max = highest + padding;
    const min = lowest - padding;
    const stageCount = Math.max(...rows.map(({ run }) => run.stages.length));

    function draw() {
      if (!canvas || !context) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const scale = window.devicePixelRatio || 1;
      canvas.width = width * scale;
      canvas.height = height * scale;
      context.setTransform(scale, 0, 0, scale, 0, 0);

      const top = 16;
      const bottom = height - 30;
      const left = 59;
      const right = width - 20;
      const x = (segment: number) => left + (right - left) * (segment - 1) / Math.max(1, stageCount - 1);
      const y = (value: number) => top + (bottom - top) * (max - value) / (max - min);
      context.font = '11px "IBM Plex Mono", ui-monospace, monospace';
      context.textBaseline = "middle";
      context.textAlign = "right";
      context.fillStyle = "#536278";
      context.lineWidth = 1;

      for (let index = 0; index <= 4; index += 1) {
        const value = max - (max - min) * index / 4;
        context.strokeStyle = "#dce5eb";
        context.beginPath();
        context.moveTo(left, y(value));
        context.lineTo(right, y(value));
        context.stroke();
        context.fillText(percent(value), left - 6, y(value));
      }
      context.strokeStyle = "#8a9aab";
      context.setLineDash([2, 3]);
      context.beginPath();
      context.moveTo(left, y(0));
      context.lineTo(right, y(0));
      context.stroke();
      context.setLineDash([]);

      context.textAlign = "center";
      for (let segment = 1; segment <= stageCount; segment += 1) {
        context.fillText(width < 430 ? String(segment) : `阶段 ${segment}`, x(segment), height - 11);
      }

      const orderedRows = [...rows].sort((a, b) => Number(a.group.id === groupId) - Number(b.group.id === groupId));
      for (const { group, run } of orderedRows) {
        const color = colors[group.id] ?? "#334155";
        const active = group.id === groupId;
        context.globalAlpha = active ? 1 : 0.68;
        context.strokeStyle = color;
        context.lineWidth = active ? 3 : 1.5;
        context.setLineDash(group.id === "no-memory" ? [5, 4] : []);
        context.beginPath();
        run.stages.forEach((stage, index) => {
          if (index === 0) context.moveTo(x(stage.segment), y(stage.return));
          else context.lineTo(x(stage.segment), y(stage.return));
        });
        context.stroke();
        context.fillStyle = color;
        for (const stage of run.stages) {
          context.beginPath();
          context.arc(x(stage.segment), y(stage.return), active ? 3.2 : 2.2, 0, 2 * Math.PI);
          context.fill();
        }
      }
    }

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [rows, groupId]);

  return (
    <figure className="trajectory">
      <figcaption><Activity size={17} aria-hidden="true" />七个正式阶段的累计收益</figcaption>
      <canvas ref={chart} role="img" aria-label="各框架的七阶段累计收益，数值见下方阶段轨迹" />
      <ul className="legend" aria-label="图例">
        {rows.map(({ group }) => (
          <li key={group.id}>
            <button type="button" aria-pressed={group.id === groupId} onClick={() => onGroupChange(group.id)}>
              <span className="swatch" style={{ backgroundColor: colors[group.id] }} />{group.label}
            </button>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function TaskDetails({ batch, tasks, task, groupId, onTaskChange, onGroupChange }: {
  batch: Batch;
  tasks: string[];
  task: string;
  groupId: string;
  onTaskChange: (task: string) => void;
  onGroupChange: (id: string) => void;
}) {
  const rows = batch.groups.flatMap((group) => {
    const run = group.runs.find((item) => item.task === task);
    return run ? [{ group, run }] : [];
  });
  const selected = rows.find(({ group }) => group.id === groupId) ?? rows[0];
  const baseline = rows.find(({ group }) => group.id === "no-memory")?.run;
  const optionalPercent = (value: number | null) => value === null ? "—" : percent(value);

  return (
    <section className="task-section" aria-labelledby="task-title">
      <header className="section-heading">
        <h2 id="task-title" tabIndex={-1}><Activity size={21} aria-hidden="true" />单题对照</h2>
      </header>
      <div className="detail-panel">
        <div className="task-picker" role="group" aria-label="题目">
          {tasks.map((id) => (
            <button key={id} type="button" aria-pressed={task === id} onClick={() => onTaskChange(id)}>{id}</button>
          ))}
        </div>
        <TrajectoryChart rows={rows} groupId={selected?.group.id ?? ""} onGroupChange={onGroupChange} />
        <div className="table-scroll">
          <table className="data-table">
            <caption className="sr-only">{task} 的最终结果</caption>
            <thead><tr>
              <th scope="col">条件</th><th scope="col">累计收益</th><th scope="col">相对无记忆</th>
              <th scope="col">最大回撤</th><th scope="col">日频 Sharpe</th><th scope="col">期末权益</th>
            </tr></thead>
            <tbody>
              {rows.map(({ group, run }) => (
                <tr key={group.id} className={group.id === selected?.group.id ? "active-row" : ""}>
                  <th scope="row"><button type="button" className="row-link"
                    aria-pressed={group.id === selected?.group.id}
                    onClick={() => onGroupChange(group.id)}>{group.label}</button></th>
                  <td>{percent(run.return)}</td>
                  <td>{baseline && group.id !== "no-memory" ? `${points(run.return - baseline.return)} pp` : "—"}</td>
                  <td>{optionalPercent(run.drawdown)}</td>
                  <td>{run.sharpe === null ? "—" : decimal(run.sharpe)}</td>
                  <td>{run.equity === null ? "—" : decimal(run.equity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {selected && (
          <div className="stage-details">
            <header className="section-heading">
              <div>
                <h3><ListTree size={16} aria-hidden="true" />{selected.group.label} · 阶段轨迹</h3>
                <div className="run-id">
                  <code>{selected.run.runId}</code>
                  <span className="audit"><BadgeCheck size={14} aria-hidden="true" />审计通过</span>
                </div>
                {selected.run.benchmarkReturn !== null &&
                  <p>市场基准收益 {percent(selected.run.benchmarkReturn)} · 超额收益 {optionalPercent(selected.run.excessReturn)}</p>}
              </div>
              <div className="field">
                <label htmlFor="memory-trace-group">轨迹条件</label>
                <select id="memory-trace-group" value={selected.group.id} onChange={(event) => onGroupChange(event.target.value)}>
                  {rows.map(({ group }) => <option key={group.id} value={group.id}>{group.label}</option>)}
                </select>
              </div>
            </header>
            <div className="table-scroll">
              <table className="data-table">
                <caption className="sr-only">{task} · {selected.group.label} 的阶段轨迹</caption>
                <thead><tr>
                  <th scope="col">正式阶段</th><th scope="col">累计收益</th><th scope="col">最大回撤</th>
                  <th scope="col">MCP 检索</th><th scope="col">MCP 写入</th>
                  <th scope="col">模型调用</th><th scope="col">阶段耗时</th>
                </tr></thead>
                <tbody>
                  {selected.run.stages.map((stage) => (
                    <tr key={stage.segment}>
                      <th scope="row"><span className="stage-index">{stage.segment}</span></th>
                      <td>{percent(stage.return)}</td><td>{optionalPercent(stage.drawdown)}</td>
                      <td>{stage.reads}</td><td>{stage.writes}</td><td>{stage.calls}</td>
                      <td>{duration(stage.seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
