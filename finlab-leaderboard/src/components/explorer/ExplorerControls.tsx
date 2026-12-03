import { ChevronDown, Search, X } from 'lucide-react';
import type { ReactNode } from 'react';

export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder: string; label: string }) {
  return <div className="explorer-search"><Search size={20} aria-hidden="true" /><input type="search" value={value} aria-label={label} placeholder={placeholder} onChange={event => onChange(event.target.value)} />{value && <button type="button" aria-label="清除搜索" onClick={() => onChange('')}><X size={18} /></button>}</div>;
}

export function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="explorer-select"><span className="sr-only">{label}</span><select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>{children}</select><ChevronDown size={14} aria-hidden="true" /></label>;
}

export function ExplorerPagination({ page, pageSize, total, onPage, onPageSize, noun }: { page: number; pageSize: number; total: number; onPage: (page: number) => void; onPageSize: (size: number) => void; noun: string }) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  const last = count - 1;
  const candidates = [...new Set([0, last, page - 1, page, page + 1, ...(page < 3 ? [1, 2] : []), ...(page > last - 3 ? [last - 1, last - 2] : [])])].filter(value => value >= 0 && value < count).sort((a, b) => a - b);
  return <div className="explorer-pagination">
    <span className="explorer-range" aria-live="polite">{total ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, total)}` : '0'} / {total} {noun}</span>
    <nav className="explorer-pages" aria-label="列表分页"><button type="button" aria-label="上一页" disabled={page === 0} onClick={() => onPage(page - 1)}>{'<'}</button>{candidates.map((value, index) => <span className="explorer-page-slot" key={value}>{index > 0 && value - candidates[index - 1] > 1 && <span className="page-ellipsis">…</span>}<button type="button" aria-label={`第 ${value + 1} 页`} aria-current={value === page ? 'page' : undefined} onClick={() => onPage(value)}>{value + 1}</button></span>)}<button type="button" aria-label="下一页" disabled={page >= last || !total} onClick={() => onPage(page + 1)}>{'>'}</button></nav>
    <FilterSelect label="每页显示数量" value={String(pageSize)} onChange={value => onPageSize(Number(value))}>{[10, 20, 30].map(size => <option key={size} value={size}>每页 {size} 条</option>)}</FilterSelect>
  </div>;
}

export function EmptyResults({ onReset }: { onReset: () => void }) {
  return <div className="explorer-empty"><Search size={28} aria-hidden="true" /><h2>没有找到匹配的记录</h2><p>试试其他关键词，或重置筛选条件。</p><button className="btn btn--ghost btn--sm" onClick={onReset}>重置筛选</button></div>;
}
