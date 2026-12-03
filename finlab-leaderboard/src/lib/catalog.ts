import type { CSSProperties } from 'react';
import { questions } from '../data/questions';

export const questionById = new Map(questions.map(question => [question.id, question]));
export const families = [...new Set(questions.map(question => question.family))];
export const assets = [...new Set(questions.map(question => question.asset))];

const colors = [['#0060b0', '#eef5ff'], ['#087f78', '#eefaf6'], ['#a66a18', '#fff8ec'], ['#7352ad', '#f5f0ff']];
export function familyStyle(family: string): CSSProperties {
  const [ink, background] = colors[Math.max(0, families.indexOf(family)) % colors.length];
  return { '--family-ink': ink, '--family-bg': background } as CSSProperties;
}

export function matchesQuestion(id: string, search: string) {
  const question = questionById.get(id);
  if (!question) return false;
  const text = [question.id, question.sourceId, question.name, question.title, ...question.sections.map(section => section.content)].join(' ').toLowerCase();
  return search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word));
}

export function formatDuration(seconds: number | null) {
  if (seconds === null) return '时长未记录';
  const value = Math.max(0, Math.round(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value % 3600 / 60);
  return hours ? `${hours} 小时 ${minutes} 分` : minutes ? `${minutes} 分 ${value % 60} 秒` : `${value} 秒`;
}

export function formatTime(seconds: number | null) {
  return seconds === null ? '未记录' : new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(seconds * 1000));
}
