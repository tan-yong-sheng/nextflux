import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { aiSummaries } from "@/stores/aiStore.js";
import { reportError } from "@/lib/errors.js";
import ArticleLoading from "./ArticleLoading.jsx";

const ArticleContent = lazy(() => import("./ArticleContent.jsx"));
// AISummary renders nothing until a summary exists, so it can stay out of the
// initial payload together with border-beam. 失败要重试就必须换一个新的 lazy
// 组件：React 会永久缓存被拒绝的结果。
const loadAISummary = () => import("./AISummary.jsx");

// chunk 下载失败不能让整个应用换成错误页：这里吞掉，摘要区域不显示。
class ChunkBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    reportError(error, "aiSummary.chunk");
    this.props.onError?.();
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

// 只在这篇文章有 summary 状态时才挂载 AISummary：否则每次打开文章都会下载
// 它的 chunk 和 border-beam。订阅放在小组件里，流式输出时不会让整篇正文重渲染。
// 失败后自动重试一次；两次都失败就先不渲染，换一篇文章或重新触发时再试。
function AISummarySlot({ articleId }) {
  const summaries = useStore(aiSummaries);
  const [Component, setComponent] = useState(() => lazy(loadAISummary));
  const [attempt, setAttempt] = useState(0);
  const retried = useRef(false);
  const firstRun = useRef(true);
  const hasSummary = Boolean(summaries[articleId]);
  const lastArticle = useRef(articleId);
  const wasLoading = useRef(false);
  const hadSummary = useRef(false);

  // 换文章、或同一篇文章重新发起摘要请求时重置重试预算：setSummaryError
  // 和随后的 setSummaryLoading 都不会让 summaries[articleId] 消失，所以只看
  // hasSummary 无法发现重试；要盯 loading 的 false->true 边沿。一次瞬时失败
  // 不该让后面的文章都没有摘要，也不该让用户再点一次摘要却毫无反应。
  useEffect(() => {
    const summary = summaries[articleId];
    const nowLoading = Boolean(summary?.loading);
    const started = nowLoading && !wasLoading.current;
    const appeared = Boolean(summary) && !hadSummary.current;
    const articleChanged = lastArticle.current !== articleId;
    lastArticle.current = articleId;
    wasLoading.current = nowLoading;
    hadSummary.current = Boolean(summary);
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (!summary) return;
    if (!articleChanged && !started && !appeared) return;
    // 边界还健康时不重置：否则每次发起摘要都会多建一个 lazy 组件。
    if (!retried.current) return;
    retried.current = false;
    setComponent(lazy(loadAISummary));
    setAttempt((n) => n + 1);
  }, [articleId, summaries]);

  if (!hasSummary) return null;
  return (
    <ChunkBoundary
      key={`${articleId}:${attempt}`}
      onError={() => {
        // 只重试一次：边界已处于失败态时它会一直渲染 null，不会反复触发。
        if (retried.current) return;
        retried.current = true;
        setComponent(lazy(loadAISummary));
        setAttempt((n) => n + 1);
      }}
    >
      <Suspense fallback={null}>
        <Component articleId={articleId} />
      </Suspense>
    </ChunkBoundary>
  );
}

export default function ArticleBody(props) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer;
    // Give the panel, controls and title a paint before parsing a large body.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setReady(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);
  return (
    <Suspense fallback={<ArticleLoading />}>
      {ready ? (
        <>
          <AISummarySlot articleId={props.article.id} />
          <ArticleContent {...props} />
        </>
      ) : (
        <ArticleLoading />
      )}
    </Suspense>
  );
}
