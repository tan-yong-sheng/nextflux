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

  if (!iframeProps || !finalSrc) {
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
        // allow-same-origin is safe here because isEmbeddableIframeSrc()
        // rejects same-origin and non-http(s) frames, and a cross-origin
        // frame stays on its own origin either way. `allow-fullscreen` is not a real
        // sandbox token; fullscreen comes from the allowFullScreen attribute.
        sandbox={DEFAULT_SANDBOX}
        className={cn(
          "w-full border-0",
          isLoading ? "opacity-0" : "opacity-100",
          "transition-opacity duration-300",
          iframeProps.className,
        )}
        onLoad={() => setIsLoading(false)}
      />
    </div>
  );
};

export default Iframe;
