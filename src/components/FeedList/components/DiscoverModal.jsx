import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Compass, Search, Rss, Loader2, Plus, Check } from "lucide-react";
import {
  SiYoutube,
  SiReddit,
  SiMastodon,
} from "@icons-pack/react-simple-icons";
import { Podcast } from "lucide-react";
import GlassYellow from "@/assets/glass-yellow.svg";
import CustomModal from "@/components/ui/CustomModal.jsx";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ScrollArea } from "@/components/ui/scroll-area.jsx";
import FeedIcon from "@/components/ui/FeedIcon";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
import { discoverModalOpen } from "@/stores/modalStore";
import { categories, feeds } from "@/stores/feedsStore";
import minifluxAPI from "@/api/miniflux";
import { forceSync } from "@/stores/syncStore";
import { reportError } from "@/lib/errors.js";

const supportedTypes = [
  {
    id: "feed",
    label: "feed.feed",
    prefix: "",
    suffix: "",
    rewrite_rules: "",
    icon: <Rss strokeWidth={3} className="size-4 text-[#FFA500]" />,
    placeholder: "https://www.example.com",
  },
  {
    id: "youtube",
    label: "feed.youtubeChannel",
    prefix: "https://www.youtube.com/@",
    suffix: "",
    rewrite_rules: "",
    icon: <SiYoutube className="size-4 text-[#FF0000]" />,
    placeholder: "feed.youtubeChannelPlaceholder",
  },
  {
    id: "reddit",
    label: "feed.reddit",
    prefix: "https://www.reddit.com/r/",
    suffix: "/top.rss",
    rewrite_rules: "remove_tables",
    icon: <SiReddit className="size-4 text-[#FF4500]" />,
    placeholder: "feed.redditPlaceholder",
  },
  {
    id: "podcast",
    label: "feed.podcast",
    prefix: "",
    suffix: "",
    rewrite_rules: "",
    icon: <Podcast className="size-4 text-[#9933CC]" />,
    placeholder: "feed.podcastPlaceholder",
  },
  {
    id: "mastodon",
    label: "feed.mastodon",
    prefix: "",
    suffix: "",
    rewrite_rules: "",
    icon: <SiMastodon className="size-4 text-[#6364FF]" />,
    placeholder: "feed.mastodonPlaceholder",
  },
  {
    id: "glass",
    label: "feed.glass",
    prefix: "",
    suffix: "",
    rewrite_rules: "",
    icon: <img src={GlassYellow} className="size-4" alt="glass" />,
    placeholder: "feed.glassPlaceholder",
  },
];

export default function DiscoverModal() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const $discoverModalOpen = useStore(discoverModalOpen);
  const $categories = useStore(categories);
  const $feeds = useStore(feeds);

  const [searchType, setSearchType] = useState("feed");
  const [searchQuery, setSearchQuery] = useState("");
  const [isComposing, setIsComposing] = useState(false);
  const [searching, setSearching] = useState(false);
  // 订阅进行中的标记：和搜索的 loading 分开，弹窗还开着时挡住重复点击。
  // 关闭时一并清掉：弹窗不在屏幕上就没有确认面板可挡，留着只会让下次打开
  // 时所有 Subscribe 按钮变灰（同步可能还在跑）。
  const [subscribing, setSubscribing] = useState(false);
  const [results, setResults] = useState([]);
  const [subscribingUrl, setSubscribingUrl] = useState(null);
  const [subscribeCategoryId, setSubscribeCategoryId] = useState("");
  // 结果所属的搜索类型：订阅时按它取 rewrite_rules，避免切换类型后串用
  const [resultsTypeId, setResultsTypeId] = useState(null);
  const searchInputRef = useRef(null);
  // 搜索批次号：关闭弹窗或开始新一轮搜索时递增，过期的响应直接丢掉，
  // 避免慢请求把已重置或更新的结果覆盖掉
  const searchSeqRef = useRef(0);

  const currentType = useMemo(
    () => supportedTypes.find((type) => type.id === searchType),
    [searchType],
  );

  // Reset state when modal closes
  useEffect(() => {
    if (!$discoverModalOpen) {
      searchSeqRef.current += 1;
      // 关闭会让在途请求作废，它的 finally 也拿不到当前批次号，
      // 所以要在这里把 loading 一并清掉，否则再次打开时搜索按钮会一直是禁用态
      setSearching(false);
      setSubscribing(false);
      setResults([]);
      setSearchQuery("");
      setSubscribeCategoryId("");
      setSubscribingUrl(null);
      setResultsTypeId(null);
    }
  }, [$discoverModalOpen]);

  // Focus search input when modal opens
  useEffect(() => {
    if ($discoverModalOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 100);
    }
  }, [$discoverModalOpen]);

  const handleSearch = async () => {
    if (!searchQuery.trim() || isComposing) return;
    const type = currentType;
    if (!type) return;
    searchSeqRef.current += 1;
    const seq = searchSeqRef.current;
    try {
      setSearching(true);
      let feedsResult;
      if (type.id === "podcast") {
        // iTunes Search API: no API key, CORS-enabled, returns feedUrl directly
        const response = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(searchQuery.trim())}&entity=podcast&limit=20`,
        );
        if (!response.ok) {
          throw new Error(`Podcast search failed: ${response.status}`);
        }
        const data = await response.json();
        feedsResult = (data.results || [])
          .filter((podcast) => podcast.feedUrl)
          .map((podcast) => ({
            url: podcast.feedUrl,
            title: podcast.collectionName,
            icon_url: podcast.artworkUrl100,
          }));
      } else {
        const query = searchQuery.trim();
        const url = type.prefix
          ? type.prefix + query + type.suffix
          : // A bare domain needs a scheme or Miniflux rejects it
            /^https?:\/\//i.test(query)
            ? query
            : `https://${query}`;
        feedsResult = await minifluxAPI.discoverFeeds(url);
      }
      if (seq !== searchSeqRef.current) return;
      setResults(Array.isArray(feedsResult) ? feedsResult : []);
      setResultsTypeId(type.id);
    } catch (error) {
      if (seq !== searchSeqRef.current) return;
      reportError(error, "discover.search");
      toast.error(t("common.error"));
      setResults([]);
    } finally {
      if (seq === searchSeqRef.current) setSearching(false);
    }
  };

  const handleSelectResult = (item) => {
    setSubscribingUrl(item.url);
    setSubscribeCategoryId("");
  };

  const handleSubscribe = async () => {
    if (!subscribingUrl) return;
    try {
      setSubscribing(true);
      const resultType = supportedTypes.find((t) => t.id === resultsTypeId);
      const response = await minifluxAPI.createFeed(
        subscribingUrl,
        subscribeCategoryId === "" ? null : Number(subscribeCategoryId),
        {
          rewrite_rules: resultType?.rewrite_rules || "",
        },
      );
      // 订阅已在服务端生效：先收起结果并离开，同步失败只提示，
      // 否则用户会以为订阅失败而再点一次，撞上重复订阅错误
      toast.success(t("common.success"));
      setSubscribingUrl(null);
      setResults((prev) => prev.filter((item) => item.url !== subscribingUrl));
      if (response?.feed_id) {
        discoverModalOpen.set(false);
        navigate(`/feed/${response.feed_id}`);
      }
      try {
        await forceSync();
      } catch (syncError) {
        reportError(syncError, "discover.sync");
      }
    } catch (error) {
      reportError(error, "discover.subscribe");
      toast.error(t("common.error"));
    } finally {
      setSubscribing(false);
    }
  };

  // 已订阅的 feeds（按 category 分组展示）
  const subscribedFeeds = useMemo(() => {
    return $feeds.map((feed) => ({
      ...feed,
      categoryTitle:
        $categories.find((c) => c.id === feed.categoryId)?.title || null,
    }));
  }, [$feeds, $categories]);

  return (
    <CustomModal
      open={$discoverModalOpen}
      onOpenChange={(open) => discoverModalOpen.set(open)}
      title={
        <span className="flex items-center gap-2">
          <Compass className="size-4 text-muted-foreground" />
          {t("sidebar.discover")}
        </span>
      }
      wide
    >
      <div className="flex flex-col gap-4 px-4 pb-4">
        {/* Search bar */}
        <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-lg border bg-background px-3 py-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !isComposing) {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              onCompositionStart={() => setIsComposing(true)}
              onCompositionEnd={() => setIsComposing(false)}
              placeholder={
                currentType.placeholder.startsWith("feed.")
                  ? t(currentType.placeholder)
                  : currentType.placeholder
              }
              className="h-auto flex-1 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
            />
            {searching && <Loader2 className="size-4 animate-spin" />}
          </div>
          <Select
            value={searchType}
            onValueChange={(value) => {
              setSearchType(value);
              // 旧类型的请求作废，否则结果会带着旧类型的 rewrite_rules 显示出来；
              // 过期的 finally 不再负责复位 loading，这里要一并清掉
              searchSeqRef.current += 1;
              setSearching(false);
              // 切换类型后旧结果不再适用，清掉确认态避免串用 rewrite_rules
              setResults([]);
              setResultsTypeId(null);
              setSubscribingUrl(null);
              setSubscribeCategoryId("");
            }}
          >
            <SelectTrigger className="w-auto shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent variant="glass">
              <SelectGroup>
                {supportedTypes.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    <span className="flex items-center gap-2">
                      {type.icon}
                      {t(type.label)}
                    </span>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button
            onClick={handleSearch}
            disabled={!searchQuery.trim() || searching}
            size="sm"
          >
            {t("common.search")}
          </Button>
        </div>

        {/* Search results */}
        {results.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-medium text-muted-foreground">
              {t("discover.searchResults")}
            </div>
            <ScrollArea
              className="max-h-72 rounded-xl border bg-background/50"
              viewportClassName="overscroll-contain"
            >
              <div className="flex flex-col gap-1 p-2">
                {results.map((item) => (
                  <div
                    key={item.url}
                    className="flex items-center gap-3 rounded-lg p-2 hover:bg-muted/50"
                  >
                    <FeedIcon
                      feedId={null}
                      url={item.url}
                      iconUrl={item.icon_url || null}
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">
                        {item.title || item.url}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {item.url}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSelectResult(item)}
                      disabled={subscribingUrl === item.url || subscribing}
                    >
                      <Plus className="size-3.5" />
                      {t("discover.subscribe", { defaultValue: "Subscribe" })}
                    </Button>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        )}

        {/* Subscribe confirmation */}
        {subscribingUrl && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
            <div className="flex min-w-0 flex-1 basis-full flex-col">
              <span className="truncate text-sm font-medium">
                {results.find((r) => r.url === subscribingUrl)?.title ||
                  subscribingUrl}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {subscribingUrl}
              </span>
            </div>
            <Select
              value={
                subscribeCategoryId === "" ? null : Number(subscribeCategoryId)
              }
              items={[
                {
                  value: null,
                  label: t("feed.feedCategoryPlaceholder"),
                },
                ...$categories.map((cat) => ({
                  value: cat.id,
                  label: cat.title,
                })),
              ]}
              onValueChange={(value) =>
                setSubscribeCategoryId(value == null ? "" : String(value))
              }
            >
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder={t("feed.feedCategoryPlaceholder")} />
              </SelectTrigger>
              <SelectContent variant="glass">
                <SelectGroup>
                  {$categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              onClick={handleSubscribe}
              disabled={searching || subscribing}
            >
              {searching || subscribing ? (
                <Spinner className="size-3.5" />
              ) : (
                <Check className="size-3.5" />
              )}
              {t("discover.subscribe", { defaultValue: "Subscribe" })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSubscribingUrl(null)}
            >
              {t("common.back")}
            </Button>
          </div>
        )}

        {/* Already subscribed feeds */}
        {subscribedFeeds.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-medium text-muted-foreground">
              {t("discover.mySubscriptions", {
                defaultValue: "Your subscriptions",
              })}
            </div>
            <ScrollArea
              className="max-h-48 rounded-xl border bg-background/50"
              viewportClassName="overscroll-contain"
            >
              <div className="flex flex-col gap-1 p-2">
                {subscribedFeeds.map((feed) => (
                  <button
                    key={feed.id}
                    onClick={() => navigate(`/feed/${feed.id}`)}
                    className="flex items-center gap-3 rounded-lg p-2 text-left hover:bg-muted/50"
                  >
                    <FeedIcon feedId={feed.id} url={feed.url} />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">
                        {feed.title || feed.url}
                      </span>
                      {feed.categoryTitle && (
                        <span className="truncate text-xs text-muted-foreground">
                          {feed.categoryTitle}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </ScrollArea>
          </div>
        )}

        {/* Empty state */}
        {results.length === 0 &&
          !subscribingUrl &&
          subscribedFeeds.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-muted-foreground">
              <Compass className="size-8 opacity-50" />
              <p className="text-sm">
                {t("discover.searchHint", {
                  defaultValue:
                    "Search for feeds by URL, YouTube channel, Reddit community, podcast, or Mastodon account.",
                })}
              </p>
            </div>
          )}
      </div>
    </CustomModal>
  );
}
