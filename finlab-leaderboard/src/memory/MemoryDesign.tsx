import { ArrowRight, ArrowRightLeft, Database, Layers, LockKeyhole, Search } from "lucide-react";
import isolation from "./design/namespace-isolation.webp";
import hierarchy from "./design/memory-hierarchy.webp";
import writeAndRecall from "./design/write-and-recall.webp";

const levels = [
  ["L0", "原子记忆"],
  ["L1", "主题记忆"],
  ["L2", "领域记忆"],
  ["L3", "用户画像"],
];

export function MemoryDesign() {
  return (
    <section className="memory-design" aria-labelledby="design-title">
      <header className="design-heading">
        <h1 id="design-title">mem-plugin 设计</h1>
        <p>独立接入 MCP，为 Agent 提供可隔离、可追溯的长期记忆。</p>
      </header>

      <figure className="design-figure design-architecture">
        <img src={isolation} width={1672} height={941}
          alt="Agent 经 MCP 授权接入一个记忆空间，另一个空间保持隔离。" />
        <figcaption>
          <h2><LockKeyhole size={20} aria-hidden="true" />独立的记忆空间</h2>
          <div className="design-route">
            <span>Agent</span><ArrowRightLeft size={14} aria-hidden="true" /><span>MCP</span>
            <ArrowRightLeft size={14} aria-hidden="true" /><span>记忆空间</span>
          </div>
          <p>同一个服务可以接入多个 Agent。每个凭证限定可读写的用户和命名空间。</p>
        </figcaption>
      </figure>

      <div className="design-grid">
        <figure className="design-figure">
          <img src={hierarchy} width={1672} height={941} loading="lazy"
            alt="四层记忆由底部的原子记录逐步归纳至用户画像，连线表示来源关系。" />
          <figcaption>
            <h2><Layers size={20} aria-hidden="true" />从一条事实到用户画像</h2>
            <ol className="design-levels" aria-label="从原子记忆到用户画像">
              {levels.map(([level, label]) => (
                <li key={level}>
                  <span>{level}</span>{label}
                </li>
              ))}
            </ol>
            <p>有足够证据时逐层归纳。上层结论保留来源，可追溯至原始记录。</p>
          </figcaption>
        </figure>

        <figure className="design-figure">
          <img src={writeAndRecall} width={1672} height={941} loading="lazy"
            alt="上方展示写入数据库后进行后台处理，下方展示查询通过候选检索返回相关记忆。" />
          <figcaption>
            <h2><Database size={20} aria-hidden="true" />写入与召回</h2>
            <dl className="design-flow">
              <div>
                <dt><Database size={15} aria-hidden="true" />写入</dt>
                <dd>记录与后台任务一同保存<ArrowRight size={14} aria-hidden="true" />由后台归纳</dd>
              </div>
              <div>
                <dt><Search size={15} aria-hidden="true" />召回</dt>
                <dd>关键词检索，可选向量融合<ArrowRight size={14} aria-hidden="true" />返回相关记忆</dd>
              </div>
            </dl>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
