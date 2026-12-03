import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { useLiveQuery } from "dexie-react-hooks";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { db } from "@/db/database.js";
import { isVisibleFeed } from "@/domain/articles/articleScope.js";
import { settingsState } from "@/stores/settingsStore.js";
import { filteredArticles } from "@/stores/articlesStore.js";
import { useIsMedium } from "@/hooks/use-mobile.jsx";
import {
  buildSignals,
  countSignals,
  hasEnoughSignal,
  rankChronological,
  rankForYou,
} from "@/domain/personalization/personalization.js";
import {
  pruneInteractions,
  summarizeRows,
} from "@/domain/personalization/interactions.js";
import { isSuppressed } from "@/domain/personalization/personalization.js";
import ArticleCard from "@/components/ArticleList/components/ArticleCard.jsx";
import ReadingLayout from "@/components/ReadingLayout.jsx";
import ArticleView from "@/components/ArticleView/ArticleView.jsx";
import { ScrollArea } from "@/components/ui/scroll-area.jsx";
import { cn } from "@/lib/utils";
import { SidebarTrigger } from "@/components/ui/sidebar.jsx";
import { Spinner } from "@/components/ui/spinner.jsx";

function ForYouHeader({ count, hasSignal }) {
  const { t } = useTranslation();
  return (
    <div className="px-2 z-10">
      <div className="article-list-header w-full border-b py-2">
        <div className="flex items-center gap-2">
          <SidebarTrigger className="rounded-full" />
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-semibold">{t("forYou.title")}</span>
            <span className="truncate text-xs text-muted-foreground opacity-60">
              {hasSignal
                ? t("forYou.summary", { count })
                : t("forYou.summaryWithoutSignal")}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ForYouReasons({ reasons }) {
  const { t } = useTranslation();
  if (!reasons?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 px-3 pb-2">
      <Sparkles className="size-3 text-muted-foreground opacity-60" />
      {reasons.map((reason) => (
        <span
          key={
            reason.type === "topic"
              ? `topic-${reason.term}`
              : `feed-${reason.feedId}`
          }
          className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
        >
          {reason.type === "topic"
            ? `#${reason.term}`
            : t("forYou.oftenRead")}
        </span>
      ))}
    </div>
  );
}

function ForYouEmpty() {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <Sparkles className="size-6 text-muted-foreground opacity-60" />
      <span className="text-sm text-muted-foreground">{t("forYou.empty")}</span>
    </div>
  );
}

function ForYouLoading() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <Spinner className="size-5 text-muted-foreground opacity-60" />
    </div>
  );
}

// How many of the most recently read articles count as feed-read evidence.
// Older reads say little about what the reader wants now.
const READ_HISTORY_LIMIT = 500;

export default function ForYouList() {
  const { articleId } = useParams();
  const isMedium = useIsMedium();
  // On medium screens the reader covers the list, which shifts out of the way.
  const isArticleDetailOpen = isMedium && !!articleId;
  const { showHiddenFeeds } = useStore(settingsState);
  const articles = useLiveQuery(
    () => db.articles.where("status").equals("unread").toArray(),
    [],
  );
  const starred = useLiveQuery(
    () => db.articles.where("starred").equals(1).toArray(),
    [],
  );
  // Read history grows forever, so only the most recent articles count as
  // feed-read evidence. Miniflux assigns increasing ids, so the newest
  // articles are the last ones in the index.
  const read = useLiveQuery(
    () =>
      db.articles
        .where("status")
        .equals("read")
        .reverse()
        .limit(READ_HISTORY_LIMIT)
        .toArray(),
    [],
  );
  const feeds = useLiveQuery(() => db.feeds.toArray(), []);
  // Distinct articles the reader actually opened. One row is written per
  // mount, so the count has to dedupe by key.
  const openedCount = useLiveQuery(async () => {
    const rows = await db.interactions.where("kind").equals("opened").toArray();
    return new Set(rows.map((row) => row.key)).size;
  }, []);
  // Passive events for every article, summarized once per change. Pruning
  // keeps this bounded to the last 30 days.
  const engagement = useLiveQuery(async () => {
    const rows = await db.interactions.toArray();
    return summarizeRows(rows);
  }, []);
  const suppressions = useLiveQuery(async () => {
    const rows = await db.suppressions.toArray();
    return new Map(rows.map((row) => [row.key, row]));
  }, []);
  const activeRef = useRef(null);
  const [items, setItems] = useState([]);
  const [hasSignal, setHasSignal] = useState(false);

  // Passive history is only useful while recent; prune on the way in.
  useEffect(() => {
    void pruneInteractions();
  }, []);

  const visibleFeedIds = useMemo(() => {
    if (!feeds) return null;
    return new Set(
      feeds
        .filter((feed) => isVisibleFeed(feed, showHiddenFeeds))
        .map((feed) => feed.id),
    );
  }, [feeds, showHiddenFeeds]);

  const isLoading =
    !articles ||
    !starred ||
    !read ||
    !visibleFeedIds ||
    engagement === undefined ||
    openedCount === undefined ||
    suppressions === undefined;

  // Both mute levels zero a feed's score, not just hide_globally, and a
  // globally hidden feed only stays in For You while hidden feeds are shown.
  const feedStates = useMemo(() => {
    if (!feeds) return new Map();
    return new Map(
      feeds.map((feed) => [
        feed.id,
        {
          hideGlobally: !showHiddenFeeds && feed.hide_globally,
          disabled: feed.disabled,
        },
      ]),
    );
  }, [feeds, showHiddenFeeds]);

  // Keep articles that were already ranked even after they are read: marking
  // an article read while scrolling would otherwise drop it from the list
  // under the cursor and break keyboard navigation. See the merge below for
  // when a read article is retained.
  const rankedRef = useRef(new Map());

  useEffect(() => {
    if (isLoading) return;

    const scoped = articles.filter((article) =>
      visibleFeedIds.has(article.feedId),
    );
    // Starred and read overlap (a starred article is usually read too);
    // merge by id so a feed is not counted twice for the same article.
    const history = new Map();
    for (const article of [...starred, ...read]) {
      history.set(article.id, article);
    }
    const signals = buildSignals({ articles: [...history.values()] });
    // The gate counts every article the reader has a signal for, including
    // unread ones the ranking history above does not cover.
    const signalArticles = new Map();
    for (const article of [...articles, ...starred, ...read]) {
      signalArticles.set(article.id, article);
    }
    const { signalCount } = countSignals({
      articles: [...signalArticles.values()],
      openedCount,
    });
    const showForYou = hasEnoughSignal(signalCount);
    const ranked = showForYou
      ? rankForYou({
          articles: scoped,
          signals,
          engagement,
          feedStates,
          suppressions,
          limit: 50,
        })
      : // Below the signal threshold the same mutes still apply: a muted
        // author, tag, or feed must not reappear in plain chronological order.
        rankChronological({
          articles: scoped.filter((article) => {
            if (isSuppressed(article, suppressions)) return false;
            const state = feedStates.get(article.feedId);
            return !state?.hideGlobally && !state?.disabled;
          }),
          limit: 50,
        });

    // Refresh retained rows from the latest local copy so read and star
    // changes show up, and drop rows that are gone or out of scope.
    const latest = new Map();
    for (const article of [...articles, ...starred, ...read]) {
      latest.set(article.id, article);
    }

    const merged = new Map();
    for (const item of ranked) merged.set(item.article.id, item);
    for (const [id, item] of rankedRef.current) {
      if (merged.has(id)) continue;
      const fresh = latest.get(id);
      const feedState = feedStates.get(fresh?.feedId);
      if (
        !fresh ||
        !visibleFeedIds.has(fresh.feedId) ||
        feedState?.hideGlobally ||
        feedState?.disabled ||
        isSuppressed(fresh, suppressions)
      )
        continue;
      // Keep an article that is still unread even if it dropped out of the
      // ranking: scrolling marks articles read, and removing rows under the
      // cursor breaks keyboard navigation. A read article is kept only while
      // the mobile reader shows it, since that reader sits on top of the list.
      const isOpenInReader = isMedium && String(fresh.id) === String(articleId);
      if (fresh.status !== "unread" && !isOpenInReader) continue;
      merged.set(id, { ...item, article: fresh });
    }
    rankedRef.current = merged;

    // Preserve the ranker's MMR order. Newly ranked rows were inserted first;
    // retained rows follow them so scrolling does not evict the current item.
    const ordered = [...merged.values()].slice(0, 50);
    setItems(ordered);
    setHasSignal(showForYou);
  }, [
    articles,
    starred,
    read,
    openedCount,
    engagement,
    feedStates,
    suppressions,
    visibleFeedIds,
    isLoading,
    articleId,
    isMedium,
  ]);

  // Keep the shared list in sync so keyboard navigation and the reader panel
  // follow the ranked order instead of the feed order.
  useEffect(() => {
    filteredArticles.set(items.map((item) => item.article));
  }, [items]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [articleId, items.length]);

  return (
    <ReadingLayout reader={<ArticleView />}>
      <div
        className={cn(
          "article-list-panel flex h-dvh w-full flex-col overflow-hidden",
          isArticleDetailOpen && "article-list-shifted",
        )}
      >
        <ForYouHeader count={items.length} hasSignal={hasSignal} />
        <div className="min-h-0 flex-1 overflow-hidden">
          {isLoading ? (
            <ForYouLoading />
          ) : items.length === 0 ? (
            <ForYouEmpty />
          ) : (
            <ScrollArea className="h-full">
              <div className="mx-auto w-full max-w-[560px] px-2 pb-6">
                {items.map((item) => (
                  <div
                    key={item.article.id}
                    className="foryou-item"
                    ref={
                      String(item.article.id) === String(articleId)
                        ? activeRef
                        : undefined
                    }
                  >
                    <ArticleCard article={item.article} />
                    <ForYouReasons reasons={item.reasons} />
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </div>
      </div>
    </ReadingLayout>
  );
}
