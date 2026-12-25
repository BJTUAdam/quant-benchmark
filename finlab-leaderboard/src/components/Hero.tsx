import { modelNames } from '../lib/scoring';
import { questions } from '../data/questions';
import { rankedModels } from '../lib/presentation';
import { ModelChart } from './ModelChart';

export function Hero() {
  return (
    <section className="hero wrap" aria-labelledby="page-title">
      <div className="hero-copy">
        <h1 id="page-title">FinLab <br /><em>FinancialAgent</em> <br />Leaderboard</h1>
        <p className="lead">金融研究，不止一次决策。围绕 30 道研究题目，让智能体在七个连续阶段完成策略设计、执行与复盘。</p>
        <div className="fb-stats">
          <div><b>{modelNames.length}</b><span>参与模型</span></div>
          <div><b>{questions.length}</b><span>评测题目</span></div>
          <div><b>7</b><span>连续运行阶段</span></div>
        </div>
        <div className="ctas">
          <a className="btn" href="#ranking">查看综合排行</a>
          <a className="btn btn--ghost" href="#questions">浏览评测题目</a>
        </div>
      </div>
      <ModelChart rows={rankedModels} variant="hero" />
    </section>
  );
}
