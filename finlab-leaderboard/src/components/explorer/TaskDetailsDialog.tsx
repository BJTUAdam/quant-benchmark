import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { pageHref } from '../../lib/routes';
import { familyStyle } from '../../lib/catalog';
import type { Question } from '../../types';
import { QuestionSections } from '../QuestionContent';

export function TaskDetailsDialog({ question, onClose, onViewResults }: { question: Question; onClose: () => void; onViewResults: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="task-dialog" aria-labelledby="task-dialog-title" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="task-dialog-inner">
      <div className="task-dialog-toolbar"><span className="explorer-breadcrumb">评测题库 / {question.id}</span><button className="icon-button" aria-label="关闭题目详情" onClick={onClose}><X size={20} /></button></div>
      <div className="task-dialog-body">
        <div className="explorer-tags" style={familyStyle(question.family)}><span className="task-id">{question.id}</span><span className="task-source">{question.sourceId}</span><span className="family-tag">{question.family}</span></div>
        <h2 id="task-dialog-title">{question.name}</h2><p className="task-goal">{question.title}</p>
        <div className="task-dialog-actions"><button className="btn btn--sm" onClick={() => onViewResults(question.id)}>查看单题排行</button><a className="btn btn--ghost btn--sm" href={pageHref('traces', { task: question.id })}>查看运行轨迹</a></div>
        <div className="question-content task-full-content"><QuestionSections sections={question.sections.filter(section => section.title !== '研究目标')} /></div>
      </div>
    </div>
  </dialog>;
}
