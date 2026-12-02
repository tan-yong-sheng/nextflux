import { lazy, Suspense, useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import { aiSummaries } from "@/stores/aiStore.js";
import ArticleLoading from "./ArticleLoading.jsx";

const ArticleContent = lazy(() => import("./ArticleContent.jsx"));
// AISummary renders nothing until a summary exists, so it can stay out of the
// initial payload together with border-beam.
const AISummary = lazy(() => import("./AISummary.jsx"));

// 只在这篇文章有 summary 状态时才挂载 AISummary：否则每次打开文章都会下载
// 它的 chunk 和 border-beam。订阅放在小组件里，流式输出时不会让整篇正文重渲染。
function AISummarySlot({ articleId }) {
  const summaries = useStore(aiSummaries);
  if (!summaries[articleId]) return null;
  return (
    <Suspense fallback={null}>
      <AISummary articleId={articleId} />
    </Suspense>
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
