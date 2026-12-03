# FinLab FinancialAgent Leaderboard

React + TypeScript + Vite 金融智能体排行榜。页面以模型综合榜单开场，可切换柱状图视图，下方包含分页评测题库和单题排行，单题总分横条下方展示实际运行指标明细。保持白底、英文主标题、中文界面。

```bash
npm install
npm run dev
npm run build
```

## 记忆评测榜单

运行 `npm run dev` 后访问 `/memory/`。页面先读批次索引，再按选中的批次加载数据。已收录 Work v2 的 70 条轨迹。SWE-2 批次包含 Hindsight、MCP Memory Service、MemOS、Graphiti 和无记忆组，DeepSeek Flash 批次包含 mem-plugin 和无记忆组。两批各自对照、排名。

```text
public/memory-data/
├── index.json
├── 2026-11-25-swe-2/
│   ├── manifest.json
│   ├── no-memory/results.json
│   ├── hindsight/results.json
│   ├── mcp-memory-service/results.json
│   ├── memos/results.json
│   └── graphiti/results.json
└── 2026-11-23-deepseek-flash/
    ├── manifest.json
    ├── no-memory/results.json
    └── mem-plugin/results.json
```

新增测试批次时，在 `memory/batches/` 复制一份配置，填写独立的 `id`、模型、日期、题集、题号、运行目录模板 `runPattern` 和记忆条件。模板中的 `{date}`、`{task}`、`{suffix}` 会替换为日期、题号和条件后缀，路径相对于原始结果目录。每批包含对应的 `no-memory` 基线。然后在本目录导入新配置，索引会自动更新。

```bash
python3 memory/import-results.py --batch memory/batches/你的批次.json
```

默认从 `trajectory-runner/benchmark/results` 读取原始归档，可用 `--results` 指定来源。省略 `--batch` 会重新导入 `memory/batches/` 中的所有配置。已有导出的批次目录可以直接复制到 `public/memory-data/`，再用 `python3 memory/import-results.py --reindex` 更新索引。导入器逐题校验冻结数据、账户规则和运行配置，仅导出已完成且通过审计的财务、阶段和 MCP 调用计数。生产构建将该数据目录复制到 `dist/memory-data/`。

## 目录结构

```text
src/
├── main.tsx                     # React 启动入口、全局样式入口
├── App.tsx                      # 页面组合与当前题目状态
├── types.ts                     # 题目、原始成绩、模型与展示数据类型
├── components/
│   ├── SiteChrome.tsx           # 页头、导航与页脚
│   ├── Hero.tsx                 # 左侧英文标题、评测规模与导航入口
│   ├── ModelChart.tsx           # 综合得分柱状图
│   ├── ModelLogo.tsx            # 模型图标及回退字符
│   ├── OverallRanking.tsx       # 榜单/柱状图切换与导出
│   ├── OverallRankingTable.tsx  # 综合数字榜单与扩展列
│   ├── RankingBars.tsx          # 单题排名横条
│   ├── QuestionCatalog.tsx      # 题库及分页状态
│   ├── QuestionResults.tsx      # 单题选择、题干、排行和明细
│   ├── QuestionMetricsTable.tsx # 连续账户指标明细表
│   └── QuestionContent.tsx      # 公开题包的完整题干要求
├── data/
│   ├── questions.ts             # 原始题目、30 题目录及简短名称
│   ├── models.ts                # 模型图标、提供方及展示颜色
│   └── results.ts               # 三模型正式批次的最终运行记录
├── hooks/
│   └── usePageScroll.ts         # 滚动进度与导航状态
├── lib/
│   ├── scoring.ts               # 原始计分、共同题目范围与排序
│   ├── presentation.ts          # 展示数据、数值格式、排名空值转 0
│   ├── exportCsv.ts             # CSV 编码及导出内容
│   └── navigation.ts            # 页面分区滚动与减少动态效果支持
└── styles/
    ├── index.css                # 唯一样式入口及固定加载顺序
    ├── base.css                 # 设计变量、基础排版与可访问性
    ├── layout.css               # 页头、首屏、区块及页脚
    ├── components.css           # 当前组件样式
    └── responsive.css           # 各断点的最终样式
public/
└── models/                     # 模型 SVG 图标
.openai/hosting.json             # 已有 Sites 项目及静态部署配置
```

旧主题、矩阵组件、参考整页样式及不再使用的规则已删除。当前样式只覆盖在用的组件；各断点统一维护在 `responsive.css`，避免按修改历史不断追加覆盖。

## 修改入口

- 修改题名、题干和顺序：`data/questions.ts`。每道题有自己的 `shortName`，不再与页面里的另一份名称数组对应。
- 添加模型或调整图标、颜色：`data/models.ts`；原始成绩记录在 `data/results.ts`。
- 修改计分算法：`lib/scoring.ts`。
- 修改空值和格式化规则：`lib/presentation.ts`。
- 修改导出的列和说明：`lib/exportCsv.ts`。
- 修改页面交互：对应的 `components/` 文件；题库分页在组件内管理，题目选择由 `App.tsx` 统一管理。

## 总览展示

参考官网 [ClawBench](https://claw-bench.com/) 的首页与榜单结构：顶部采用左侧英文标题、右侧柱状图的布局，下方默认展示无卡片外框的紧凑数字榜单。排名、模型及综合得分作为三列主视图；“全部列”可展开提供方和完成题数。总览通过“榜单 / 柱状图”切换显示，导出继续使用同一份综合成绩数据。扩展列在小屏内横向滚动，模型图标保留。
柱状图保留 45° 倾斜模型名，文字末端对齐柱子中心，距离基线约 8px。模型增多时在图表内横向滚动。单题排行和指标明细由原有组件维护。

## 数据与计分

当前题库使用 benchmark30-batch-20261125 的完整 30 道修订题，按题目清单顺序编号 Q01–Q30，并保留 sourceId 对应原始任务编号。全部六个题干分区来自公开题包 TASK.md，导入时校验 SHA-256。分类为股票日线 7 道、股票分钟 11 道、期货分钟 4 道、期货日线 8 道。研究目标直接展示，完整要求可展开。

已接入的正式批次：

| 模型 | 源目录 | 批次 | 完成 | 其他状态 |
| --- | --- | --- | --- | --- |
| SWE-2 | benchmark30-swe2-20261126 | b3026 | 29 | MINF-006 已暂停 |
| Qwen 3.8 Flash | benchmark30-qwen38-flash-20261129 | q38f | 25 | MINF-005、MINF-006、FUT2Y-007、FUT2Y-012、FUT2Y-023 失败 |
| DeepSeek 4.1 Flash | benchmark30-deepseek41-flash-20261127 | ds41f | 30 | — |

以正式批次报告（SWE-2 使用只读 batch.db）选定的最终 run_id 为准，不累加重试，不挑选历史尝试中的最高收益。排除 ds41test、q38trace 等冒烟批次。三个批次的 90 份 TASK.md 均按当前清单的 prompt_sha256 校验一致，成绩按原始任务 alias（忽略大小写）映射到 Q01–Q30，不按运行目录顺序对应。

每条记录保留模型、原始任务编号、运行编号、尝试次数、运行状态和已完成阶段数。完整结果取 summary.json 的 final_continuous_account_metrics，须完成七阶段、formal_segment=7、synthetic=false、scope=cumulative_checkpoint_history；不使用某一阶段的指标代替连续账户终值。失败和暂停的部分结果不作为最终财务指标。SWE-2 队列中的 running 根据 USER_PAUSED.json 如实标为 paused，不启动或继续任何运行。

当前“本题指标明细”展示总分、累计收益率、最大回撤、日收益夏普、超额收益和期末权益。没有风险表现、策略有效性、迭代证据的独立评分，不再展示这三项。收益、回撤、超额收益在源数据和 results.ts 中保留小数比例（0.01 表示 1%），页面及 CSV 显示为百分数。日收益夏普不乘 100，期末权益保留源记录单位。仅 7 道股票日线题有超额收益；其余保留 null 并显示“未提供”。SWE-2 的 FUT2Y-007 和 FUT2Y-014 夏普为空，显示“未定义”，不伪造为 0。

### 暂定排名口径

计分方案集中在 lib/scoring.ts 的 scoringPolicy，等待评测方确定后可调整。

- 每题对累计收益率、最大回撤、日收益夏普分别计算同题排名百分位，再等权平均为单题总分（0–100）。回撤是负值，越接近 0 越好；其余指标越高越好。超额收益只展示、不计分，避免和收益率重复且跨题覆盖不足。
- 每项公式为 `100 × (低于本值的模型数 + (并列模型数 − 1) / 2) / (模型数 − 1)`，并列取平均名次，全部并列为 50。总分是模型间的相对排名分，不是独立质量评级。
- 某题任一完整结果的夏普为空时，本题所有完整模型统一不计该指标，仅对收益率和最大回撤等权平均，避免将未定义值当 0 比较。
- 综合排行暂按三模型共同完整完成的 25 道题等权平均，题目范围一致。单题排行仍展示全部 30 题的各模型结果；失败、暂停和不足两个完整结果时相对总分显示灰色 0，原始财务指标保持 null。Q21（MINF-006）仅 DeepSeek 有完整结果，其原始指标正常展示，但没有可比较的相对总分。

当前没有引入主观评分。旧 M3 数据已替换；results.ts 的 resultQuestionSetId 继续防止题集误配。CSV 与页面共用计分和格式口径，财务缺失值留空，额外记录模型批次、计分题目、规则、原始任务编号及 run_id，便于核查。前端只包含经过字段白名单筛选的展示数据，不打包运行配置、私有轨迹或密钥。

## 来源与许可

界面样式参考 [The Fin AI Open Financial LLM Leaderboard](https://huggingface.co/spaces/TheFinAI/Open-FinLLM-Leaderboard)，已整理为当前项目的组件样式。英文主标题优先调用系统 Georgia，FinancialAgent 保留斜体；设备未安装时回退到 Times New Roman 或默认衬线字体。其余界面使用系统界面字体，不附带字体文件。样式归属和 Apache-2.0 许可正文统一保留在 `NOTICE.txt`。
