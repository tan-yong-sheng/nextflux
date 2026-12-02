import { useMemo, useState } from "react";
import { cn } from "@/lib/utils.js";
import { isEmbeddableIframeSrc, mapIframeAttribs } from "./iframeAttribs.js";

/**
 * 处理文章内容中的iframe，支持特殊平台（如Bilibili）的适配
 * @param {Object} props
 * @param {Object} props.domNode - html-react-parser解析的DOM节点
 * @returns {JSX.Element|null}
 */
const DEFAULT_SANDBOX =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";

const Iframe = ({ domNode }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);

  const { iframeProps, finalSrc } = useMemo(() => {
    if (!domNode || domNode.type !== "tag" || domNode.name !== "iframe") {
      return { iframeProps: null, finalSrc: null };
    }

    const { src, ...otherAttribs } = domNode.attribs || {};

    // 添加默认的 referrerpolicy
    const attribs = {
      ...mapIframeAttribs(otherAttribs),
      referrerPolicy: "strict-origin-when-cross-origin",
    };

    // 判断是否为 Bilibili iframe
    const isBilibili = src && src.includes("bilibili");

    let result;
    if (isBilibili) {
      // 获取bilibili视频 bvid
      const bvid = src.match(/bvid=([^&]+)/)?.[1];
      if (bvid) {
        result = {
          iframeProps: { allowFullScreen: true, ...attribs },
          finalSrc: `//bilibili.com/blackboard/html5mobileplayer.html?isOutside=true&bvid=${bvid}&p=1&hideCoverInfo=1&danmaku=0`,
        };
      }
    }

    // 默认返回原始iframe（带referrerpolicy）
    result ??= { iframeProps: attribs, finalSrc: src };

    if (result.finalSrc && !isEmbeddableIframeSrc(result.finalSrc)) {
      return { iframeProps: null, finalSrc: null };
    }
    return result;
  }, [domNode]);

  // React reuses this instance for a different embed (e.g. original vs summary
  // content), so the load state belongs to the current src: reset it whenever
  // the src changes.
  const [shownSrc, setShownSrc] = useState(finalSrc);
  if (finalSrc !== shownSrc) {
    setShownSrc(finalSrc);
    setBlocked(false);
    setIsLoading(true);
  }

  // A cross-origin src can still end up on this app's origin: it may answer
  // with a redirect here, or navigate itself here later. The sandbox grants
  // allow-same-origin, so such a frame would share this app's origin and could
  // read parent.document. contentDocument is readable only for a same-origin
  // frame, and only a real navigation (not the initial about:blank left by a
  // failed or blocked load) counts as reaching this app.
  const handleLoad = (event) => {
    const doc = event.currentTarget.contentDocument;
    if (doc && doc.URL && doc.URL !== "about:blank") {
      setBlocked(true);
      return;
    }
    setIsLoading(false);
  };

  if (!iframeProps || !finalSrc || blocked) {
    return null;
  }

  return (
    <div className="relative w-full my-4">
      {/* 加载占位符 */}
      {isLoading && (
        <div className="absolute inset-0 bg-secondary w-[calc(100%+2.5rem)]! max-w-[calc(100%+2.5rem)]! -mx-5" />
      )}
      {/* iframe */}
      <iframe
        src={finalSrc}
        {...iframeProps}
        // Remote embeds stay sandboxed, but a player needs to reach its own
        // origin (YouTube keeps its session and playback state in storage).
        // allow-same-origin is safe because isEmbeddableIframeSrc() rejects
        // same-origin and non-http(s) frames, and handleLoad drops any embed
        // that redirects onto this app's origin. `allow-fullscreen` is not a
        // real sandbox token; fullscreen comes from the allowFullScreen
        // attribute.
        sandbox={DEFAULT_SANDBOX}
        className={cn(
          "w-full border-0",
          isLoading ? "opacity-0" : "opacity-100",
          "transition-opacity duration-300",
          iframeProps.className,
        )}
        onLoad={handleLoad}
      />
    </div>
  );
};

export default Iframe;
