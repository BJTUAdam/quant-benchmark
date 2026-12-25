import { useState } from 'react';
import { questions } from '../data/questions';
import { scrollToSection } from '../lib/navigation';
import { questionTitle } from '../lib/presentation';
import type { SelectQuestion } from '../types';

const pageSize = 10;
const pageCount = Math.ceil(questions.length / pageSize);

export function QuestionCatalog({ questionId, onSelect }: { questionId: string; onSelect: SelectQuestion }) {
  const [page, setPage] = useState(0);
  const items = questions.slice(page * pageSize, (page + 1) * pageSize);

  function changePage(next: number) {
    setPage(Math.max(0, Math.min(pageCount - 1, next)));
    scrollToSection('benchmark');
  }

  return (
    <section className="fb-sec wrap" id="benchmark" aria-labelledby="benchmark-title">
      <div className="sec-head"><div><h2 id="benchmark-title">评测题库</h2><p>选择研究题目，查看题干与模型排行。</p></div></div>
      <div className="question-catalog" aria-label="评测题目目录">
        {items.map(item => (
          <button key={item.id} data-question={item.id} className="catalog-item" aria-pressed={questionId === item.id} aria-label={`${item.id}：${questionTitle(item)}`} onClick={() => onSelect(item.id, true)}>
            <span className="catalog-code">{item.id}</span>
            <span className="catalog-copy"><strong>{item.shortName}</strong><span>{item.family} · {item.description}</span></span>
          </button>
        ))}
      </div>
      <div className="catalog-pagination">
        <span className="catalog-page-info" aria-live="polite">第 {page + 1} / {pageCount} 页 · 共 {questions.length} 道题</span>
        <nav className="catalog-page-nav" aria-label="题库分页">
          <button className="catalog-direction" aria-label="上一页" title="上一页" disabled={page === 0} onClick={() => changePage(page - 1)}>{'<'}</button>
          {Array.from({ length: pageCount }, (_, index) => (
            <button key={index} aria-label={`第 ${index + 1} 页`} aria-current={page === index ? 'page' : undefined} onClick={() => changePage(index)}>{index + 1}</button>
          ))}
          <button className="catalog-direction" aria-label="下一页" title="下一页" disabled={page === pageCount - 1} onClick={() => changePage(page + 1)}>{'>'}</button>
        </nav>
      </div>
    </section>
  );
}
