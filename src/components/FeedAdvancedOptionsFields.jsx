import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

// Shared advanced feed rules fields used by both the add-feed and edit-feed
// modals. `values` holds the four rule strings; `onChange(field, value)`
// reports a single field change back to the owning form.
export default function FeedAdvancedOptionsFields({ values, onChange }) {
  const { t } = useTranslation();

  return (
    <>
      <Field>
        <FieldLabel htmlFor="scraper_rules">
          {
            <a
              className="inline-flex items-center gap-1 no-underline hover:underline"
              href="https://miniflux.app/docs/rules.html#scraper-rules"
              target="_blank"
            >
              {t("feed.feedScraperRules")}
              <ArrowUpRight className="size-3.5" />
            </a>
          }
        </FieldLabel>
        <Input
          placeholder={t("feed.feedScraperRulesPlaceholder")}
          value={values.scraper_rules}
          onChange={(event) => onChange("scraper_rules", event.target.value)}
          name="scraper_rules"
          id="scraper_rules"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="keeplist_rules">
          {
            <a
              className="inline-flex items-center gap-1 no-underline hover:underline"
              href="https://miniflux.app/docs/rules.html#feed-filtering-rules"
              target="_blank"
            >
              {t("feed.feedKeeplistRules")}
              <ArrowUpRight className="size-3.5" />
            </a>
          }
        </FieldLabel>
        <Input
          placeholder={t("feed.feedKeeplistRulesPlaceholder")}
          value={values.keeplist_rules}
          onChange={(event) => onChange("keeplist_rules", event.target.value)}
          name="keeplist_rules"
          id="keeplist_rules"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="blocklist_rules">
          {
            <a
              className="inline-flex items-center gap-1 no-underline hover:underline"
              href="https://miniflux.app/docs/rules.html#feed-filtering-rules"
              target="_blank"
            >
              {t("feed.feedBlocklistRules")}
              <ArrowUpRight className="size-3.5" />
            </a>
          }
        </FieldLabel>
        <Input
          placeholder={t("feed.feedBlocklistRulesPlaceholder")}
          value={values.blocklist_rules}
          onChange={(event) => onChange("blocklist_rules", event.target.value)}
          name="blocklist_rules"
          id="blocklist_rules"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="rewrite_rules">
          {
            <a
              className="inline-flex items-center gap-1 no-underline hover:underline"
              href="https://miniflux.app/docs/rules.html#rewrite-rules"
              target="_blank"
            >
              {t("feed.feedRewriteRules")}
              <ArrowUpRight className="size-3.5" />
            </a>
          }
        </FieldLabel>
        <Textarea
          placeholder={t("feed.feedRewriteRulesPlaceholder")}
          value={values.rewrite_rules}
          onChange={(event) => onChange("rewrite_rules", event.target.value)}
          name="rewrite_rules"
          id="rewrite_rules"
        />
      </Field>
    </>
  );
}
