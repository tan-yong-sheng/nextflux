import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LiquidGlass } from "@/components/ui/liquid-glass";
import { audioDock } from "@/stores/audioStore.js";
import { filter } from "@/stores/articlesStore";
import { Circle, Star, Text } from "lucide-react";
import { useStore } from "@nanostores/react";
import { useTranslation } from "react-i18next";
export default function ArticleListFooter() {
  const { t } = useTranslation();
  const $filter = useStore(filter);
  return (
    <div className="article-list-footer absolute bottom-0 w-full flex flex-col items-center pb-4 standalone:pb-safe-or-4 pointer-events-none">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-background via-background/85 to-transparent" />
      <div
        ref={audioDock.set}
        className="absolute inset-x-0 bottom-full mb-3 pointer-events-auto"
      />
      <div className="pointer-events-auto relative flex items-center justify-center">
      <Tabs
        aria-label="filter"
        value={$filter}
        onValueChange={(value) => {
          filter.set(value);
        }}
      >
        <LiquidGlass>
          <TabsList
            variant="pill"
            aria-label="filter"
            className="bg-transparent w-fit *:h-6 *:w-fit *:px-3 *:text-xs *:font-normal"
          >
            <TabsTrigger value="starred">
              <div className="flex items-center gap-1.5">
                <Star className="size-3 fill-current" strokeWidth={0} />
                <span>{t("articleList.starred")}</span>
              </div>
            </TabsTrigger>
            <TabsTrigger value="unread">
              <div className="flex items-center gap-1.5">
                <Circle className="size-3 p-px fill-current" strokeWidth={0} />
                <span>{t("articleList.unread")}</span>
              </div>
            </TabsTrigger>
            <TabsTrigger value="all">
              <div className="flex items-center gap-1.5">
                <Text strokeWidth={4} className="size-3" />
                <span>{t("articleList.all")}</span>
              </div>
            </TabsTrigger>
          </TabsList>
        </LiquidGlass>
      </Tabs>
      </div>
    </div>
  );
}
