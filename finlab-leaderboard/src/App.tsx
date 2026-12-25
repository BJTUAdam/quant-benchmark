import { lazy, Suspense, useState } from 'react';
import { Hero } from './components/Hero';
import { OverallRanking } from './components/OverallRanking';
import { QuestionCatalog } from './components/QuestionCatalog';
import { QuestionResults } from './components/QuestionResults';
import { SiteFooter, SiteHeader } from './components/SiteChrome';
import { questions } from './data/questions';
import { usePageScroll } from './hooks/usePageScroll';
import { useAppRoute } from './hooks/useAppRoute';
import { scrollToSection } from './lib/navigation';

const TasksPage = lazy(() => import('./pages/TasksPage'));
const TracesPage = lazy(() => import('./pages/TracesPage'));

export function App() {
  const [questionId, setQuestionId] = useState('Q01');
  const { progress, scrolled } = usePageScroll();
  const route = useAppRoute();
  const question = questions.find(item => item.id === questionId)!;

  function selectQuestion(id: string, scroll = false) {
    setQuestionId(id);
    if (scroll) scrollToSection('questions');
  }

  function viewResults(id: string) {
    setQuestionId(id);
    window.location.hash = 'questions';
  }

  return (
    <>
      <SiteHeader progress={progress} scrolled={scrolled} page={route.page} anchor={route.anchor} />
      <main className="fb-root" id="top">
        {route.page === 'home' ? <>
        <Hero />
        <OverallRanking />
        <QuestionCatalog questionId={questionId} onSelect={selectQuestion} />
        <QuestionResults question={question} onSelect={selectQuestion} />
        </> : <Suspense fallback={<div className="page-loading wrap" role="status">正在加载页面…</div>}>
          {route.page === 'tasks' ? <TasksPage route={route} onViewResults={viewResults} /> : <TracesPage route={route} onViewResults={viewResults} />}
        </Suspense>}
      </main>
      <SiteFooter />
    </>
  );
}
