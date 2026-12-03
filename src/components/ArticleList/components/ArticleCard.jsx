import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuTrigger,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import { useNavigate, useParams } from "react-router-dom";
import { Ripple } from "@/components/ui/ripple";
import { Clock, ArrowUpFromLine, Star, Circle, CircleDot, BellOff } from "lucide-react";
import {
  cleanTitle,
  cn,
  extractFirstImage,
  extractTextFromHtml,
} from "@/lib/utils";
import { formatPublishDate } from "@/lib/format";
import { reportError } from "@/lib/errors.js";
import ArticleCardCover from "./ArticleCardCover.jsx";
import {
  handleMarkStatus,
  handleMarkAboveAsRead,
} from "@/handlers/articleHandlers.js";
import { useEffect, useMemo, useRef } from "react";
import { useStore } from "@nanostores/react";
import { settingsState } from "@/stores/settingsStore";
import { feeds } from "@/stores/feedsStore";
import {
  startSuppressionsSync,
  suppressionsState,
} from "@/stores/suppressionsStore.js";
import FeedIcon from "@/components/ui/FeedIcon.jsx";
import { useTranslation } from "react-i18next";
import {
  entryKey,
  recordInteraction,
  recordSuppression,
} from "@/domain/personalization/interactions.js";
import { hasActivePushSubscription, syncPushHiddenFeeds } from "@/services/pushService.js";
import { db } from "@/db/database.js";

// One impression per article per session: the ranking only asks whether the
// reader saw an item and did not open it, not how many times they scrolled
// past it.
const impressedKeys = new Set();

// Long enough that a card passing through the viewport while scrolling does
// not count as seen.
const IMPRESSION_MS = 500;

export default function ArticleCard({ article, priority = false }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { articleId } = useParams();
  const cardRef = useRef(null);
  const $feeds = useStore(feeds);
  // Local mutes only: they shape For You and never touch the feed itself.
  const suppressions = useStore(suppressionsState);
  useEffect(() => startSuppressionsSync(), []);
  const toggleSuppression = async (key, kind, ref) => {
    try {
      if (suppressions.has(key)) await db.suppressions.delete(key);
      else await recordSuppression({ key, kind, ref });
    } catch (error) {
      // The row is still in the store, so the mute stands and the next attempt
      // can succeed; it must not surface as an unhandled rejection.
      reportError(error, "article.suppression");
      return;
    }
    // A mute that only reaches the push backend at the next scheduled sync
    // lets one more notice through, so report it now.
    if (hasActivePushSubscription()) void syncPushHiddenFeeds();
  };
  const {
    markAsReadOnScroll,
    cardImageSize,
    showFavicon,
    showReadingTime,
    textPreviewLines,
    titleLines,
  } = useStore(settingsState);
  const hasBeenVisible = useRef(false);
  const imageUrl = useMemo(() => extractFirstImage(article), [article]);
  const feedTitle = useMemo(() => {
    const feed = $feeds.find((f) => f.id === article.feedId);
    return feed?.title || article.feedId;
  }, [article.feedId, $feeds]);
  const previewContent = useMemo(
    () => extractTextFromHtml(article.content).slice(0, 300),
    [article.content],
  );
  useEffect(() => {
    // Only unread articles are ranking candidates, so only they are worth a
    // row. A card already read has nothing to say about skipping.
    const key = article.status === "unread" ? entryKey(article) : null;
    const card = cardRef.current;
    if (!key || !card || impressedKeys.has(key)) return undefined;

    let timer = null;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.2) {
            if (timer) continue;
            timer = setTimeout(() => {
              timer = null;
              if (impressedKeys.has(key)) return;
              impressedKeys.add(key);
              observer.disconnect();
              void recordInteraction({ key, kind: "impression" });
            }, IMPRESSION_MS);
          } else if (timer) {
            clearTimeout(timer);
            timer = null;
          }
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(card);

    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [article]);

  useEffect(() => {
    // 如果文章已读或未启用滚动标记已读,则不需要观察
    if (article.status === "read" || !markAsReadOnScroll) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const cardRect = entry.boundingClientRect;
          const rootRect = entry.rootBounds;

          // 当文章进入视口时记录状态
          if (entry.isIntersecting) {
            hasBeenVisible.current = true;
          }
          // 只有当卡片完全在视口顶部以上,且之前显示过时才标记已读
          else if (hasBeenVisible.current && cardRect.top < rootRect.top) {
            // console.log(cardRect.bottom, rootRect.top, '标记已读');
            handleMarkStatus(article);
            observer.unobserve(entry.target);
          }
        });
      },
      {
        // 设置根元素为滚动容器
        root: cardRef.current?.closest('[data-slot="scroll-area-viewport"]'),
        // 设置阈值为0,表示完全离开视口时触发
        threshold: 0.2,
      },
    );
    const card = cardRef.current;
    if (card) {
      observer.observe(card);
    }
    return () => {
      if (card) {
        observer.unobserve(card);
      }
    };
  }, [article, markAsReadOnScroll]);
  const handleArticleClick = async (article) => {
    const basePath = window.location.pathname.split("/article/")[0];
    const toUrl =
      basePath === "/"
        ? `/article/${article.id}`
        : `${basePath}/article/${article.id}`;
    navigate(toUrl);
    if (article.status !== "read") {
      await handleMarkStatus(article);
    }
  };
  const handleClick = () => {
    handleArticleClick(article);
  };
  return (
    <ContextMenu>
      <>
        <ContextMenuTrigger
          render={
            <div
              ref={cardRef}
              className={cn(
                "cursor-pointer select-none overflow-hidden p-2 rounded-xl",
                "relative transform-gpu transition-background duration-200",
                "bg-transparent contain-content",
                "hover:bg-popover/70",
                parseInt(articleId) === article.id &&
                  "bg-popover/70 shadow-custom",
              )}
              data-article-id={article.id}
              onClick={handleClick}
            >
              <Ripple />
              <div
                className={cn(
                  "card-content flex flex-col gap-1 [&_.card-meta]:transition-opacity [&_.card-title]:transition-opacity [&_.card-reading-time]:transition-opacity [&_.card-preview]:transition-opacity",
                  article.status === "read" &&
                    article.starred === 0 &&
                    "[&_.card-meta]:opacity-50 [&_.card-title]:opacity-50 [&_.card-reading-time]:opacity-50 [&_.card-preview]:opacity-50 [&_.card-image-content]:opacity-50",
                )}
              >
                <div className="card-header flex flex-col gap-1">
                  <div className="card-meta flex items-start justify-between gap-1">
                    <div className="card-source flex items-center flex-1 gap-1 min-w-0">
                      <div className="card-source-content flex gap-1 items-center min-w-0">
                        {showFavicon && <FeedIcon feedId={article.feedId} />}
                        <span className="card-source-title text-muted-foreground font-bold text-xs line-clamp-1">
                          {feedTitle}
                        </span>
                      </div>
                    </div>
                    <div className="card-time-wrapper flex items-center gap-1 text-xs text-muted-foreground">
                      <span className="card-star">
                        <Star
                          className="size-3 fill-current"
                          style={{
                            opacity: article.starred === 1 ? 1 : 0,
                          }}
                        />
                      </span>
                      <span className="card-time whitespace-nowrap">
                        {formatPublishDate(article.published_at)}
                      </span>
                    </div>
                  </div>
                  <div className="card-content-body flex gap-2">
                    <div className="flex flex-col gap-1 flex-1">
                      <h3
                        className={cn(
                          "card-title text-base font-semibold text-wrap break-words",
                          article.status === "read"
                            ? "text-muted-foreground"
                            : "text-foreground",
                        )}
                        style={{
                          wordBreak: "break-word",
                          overflow: "hidden",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp:
                            titleLines === 0 ? "none" : titleLines,
                        }}
                      >
                        {cleanTitle(article.title)}
                      </h3>
                      {showReadingTime && (
                        <div className="card-reading-time text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="size-3 shrink-0" />
                          <span className="line-clamp-1">
                            {article.reading_time === 0
                              ? t("common.lessThanAMinute")
                              : `${article.reading_time} ${t("common.minute")}`}
                          </span>
                        </div>
                      )}
                      {textPreviewLines !== 0 && (
                        <span
                          className={cn(
                            "card-preview text-sm text-muted-foreground text-wrap break-words w-full max-w-full overflow-hidden",
                          )}
                          style={{
                            wordBreak: "break-word",
                            overflow: "hidden",
                            display: "-webkit-box",
                            WebkitBoxOrient: "vertical",
                            WebkitLineClamp: textPreviewLines,
                          }}
                        >
                          {previewContent}
                        </span>
                      )}
                      {cardImageSize === "large" && (
                        <ArticleCardCover
                          imageUrl={imageUrl}
                          priority={priority}
                        />
                      )}
                    </div>
                    {cardImageSize === "small" && (
                      <ArticleCardCover
                        imageUrl={imageUrl}
                        priority={priority}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          }
        />

        <ContextMenuContent>
          <ContextMenuGroup>
            <ContextMenuItem
              onClick={() => {
                handleMarkAboveAsRead(article.id);
              }}
            >
              {<ArrowUpFromLine className="size-4 text-muted-foreground" />}
              {t("common.markAboveAsRead")}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => {
                handleMarkStatus(article);
              }}
            >
              {article.status === "read" ? (
                <CircleDot className="size-4 text-muted-foreground p-0.5 fill-current" />
              ) : (
                <Circle className="size-4 text-muted-foreground p-0.5" />
              )}
              {article.status === "read"
                ? t("common.markAsUnread")
                : t("common.markAsRead")}
            </ContextMenuItem>
          </ContextMenuGroup>
          {Boolean(article.author || article.tags?.length) && (
            <>
              <ContextMenuSeparator />
              <ContextMenuGroup>
                {article.author && (
                  <ContextMenuItem
                    onClick={() =>
                      toggleSuppression(`author:${article.author}`, "author", article.author)
                    }
                  >
                    <BellOff className="size-4 text-muted-foreground" />
                    {suppressions?.has(`author:${article.author}`)
                      ? t("forYou.unmuteAuthor", { name: article.author })
                      : t("forYou.muteAuthor", { name: article.author })}
                  </ContextMenuItem>
                )}
                {article.tags?.length > 0 && (
                  <ContextMenuSub>
                    <ContextMenuSubTrigger>
                      <BellOff className="size-4 text-muted-foreground" />
                      {t("forYou.muteTag")}
                    </ContextMenuSubTrigger>
                    <ContextMenuSubContent>
                      {article.tags.map((tag) => (
                        <ContextMenuItem
                          key={tag}
                          onClick={() => toggleSuppression(`tag:${tag}`, "tag", tag)}
                        >
                          {suppressions?.has(`tag:${tag}`)
                            ? t("forYou.unmuteTag", { name: tag })
                            : t("forYou.muteTagNamed", { name: tag })}
                        </ContextMenuItem>
                      ))}
                    </ContextMenuSubContent>
                  </ContextMenuSub>
                )}
              </ContextMenuGroup>
            </>
          )}
        </ContextMenuContent>
      </>
    </ContextMenu>
  );
}
