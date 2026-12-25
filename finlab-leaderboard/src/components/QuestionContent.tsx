import type { Question } from '../types';

function inlineCode(text: string) {
  return text.split(/(`[^`]+`)/g).map((part, index) =>
    part.startsWith('`') && part.endsWith('`') ? <code key={index}>{part.slice(1, -1)}</code> : part,
  );
}

export function QuestionContent({ question }: { question: Question }) {
  return (
    <details className="question-content" key={question.id}>
      <summary>查看完整题目要求</summary>
      <QuestionSections sections={question.sections.filter(section => section.title !== '研究目标')} />
    </details>
  );
}

export function QuestionSections({ sections }: { sections: Question['sections'] }) {
  return <>{sections.map(section => (
        <section key={section.title}>
          <h4>{section.title}</h4>
          {section.content.split(/\n\s*\n/).map((block, index) => {
            const lines = block.split('\n');
            return lines.every(line => line.startsWith('- ')) ? (
              <ul key={index}>{lines.map((line, i) => <li key={i}>{inlineCode(line.slice(2))}</li>)}</ul>
            ) : <p key={index}>{inlineCode(block)}</p>;
          })}
        </section>
      ))}</>;
}
