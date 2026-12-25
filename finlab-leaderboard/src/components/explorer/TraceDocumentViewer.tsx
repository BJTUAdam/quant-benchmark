import { useEffect, useState } from 'react';
import type { TraceDocument } from '../../types';

const cache = new Map<string, string>();

export function TraceDocumentViewer({ document }: { document?: TraceDocument }) {
  const [text, setText] = useState<string>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setText(undefined); setError(false);
    if (!document) return;
    const found = cache.get(document.path);
    if (found !== undefined) { setText(found); return; }
    const controller = new AbortController();
    fetch(document.path, { signal: controller.signal }).then(response => { if (!response.ok) throw new Error('load'); return response.text(); }).then(value => { cache.set(document.path, value); setText(value); }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [document?.path, retry]);
  if (!document) return <p className="trace-inline-empty">这个阶段没有交付该记录。</p>;
  if (error) return <div className="trace-inline-empty">记录加载失败。<button className="text-button" onClick={() => setRetry(value => value + 1)}>重试</button></div>;
  if (text === undefined) return <p className="trace-inline-empty" role="status">正在加载记录…</p>;
  return <div className="trace-document"><div className="trace-document-head"><span>{document.name} · 模型提交记录</span><a className="text-button" href={document.path} download={document.name}>下载记录</a></div><p className="trace-document-note">研究记录可能包含模型自建回测；平台正式结果见阶段指标。{document.redacted && ' 连接凭证已隐藏。'}</p><pre>{text}</pre></div>;
}
