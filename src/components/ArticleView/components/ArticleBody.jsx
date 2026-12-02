import { lazy, Suspense, useEffect, useState } from "react";
import ArticleLoading from "./ArticleLoading.jsx";

const ArticleContent = lazy(() => import("./ArticleContent.jsx"));
// AISummary renders nothing until a summary exists, so it can stay out of the
// initial payload together with border-beam.
const AISummary = lazy(() => import("./AISummary.jsx"));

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
          <Suspense fallback={null}>
            <AISummary articleId={props.article.id} />
          </Suspense>
          <ArticleContent {...props} />
        </>
      ) : (
        <ArticleLoading />
      )}
    </Suspense>
  );
}
