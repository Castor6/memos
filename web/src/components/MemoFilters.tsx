import { isEqual } from "lodash-es";
import {
  BookmarkIcon,
  CalendarIcon,
  CheckCircleIcon,
  CodeIcon,
  EyeIcon,
  HashIcon,
  LinkIcon,
  ListTodoIcon,
  LucideIcon,
  SearchIcon,
  ShieldOffIcon,
  XIcon,
} from "lucide-react";
import { MemoTagIcon } from "@/components/MemoTagIcon";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { FilterFactor, getMemoFilterKey, MemoFilter, useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { findTagMetadata, getTagStyle } from "@/lib/tag";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";

interface FilterConfig {
  icon: LucideIcon;
  getLabel: (value: string, t: ReturnType<typeof useTranslate>) => string;
}

const FILTER_CONFIGS: Record<FilterFactor, FilterConfig> = {
  tagSearch: {
    icon: HashIcon,
    getLabel: (value) => value,
  },
  visibility: {
    icon: EyeIcon,
    getLabel: (value) => value,
  },
  contentSearch: {
    icon: SearchIcon,
    getLabel: (value) => value,
  },
  displayTime: {
    icon: CalendarIcon,
    getLabel: (value) => value,
  },
  pinned: {
    icon: BookmarkIcon,
    getLabel: (value) => value,
  },
  "property.hasLink": {
    icon: LinkIcon,
    getLabel: (_, t) => t("memo.filters.has-link"),
  },
  "property.hasTaskList": {
    icon: CheckCircleIcon,
    getLabel: (_, t) => t("memo.filters.has-task-list"),
  },
  "property.hasIncompleteTasks": {
    icon: ListTodoIcon,
    getLabel: (_, t) => t("memo.filters.incomplete"),
  },
  mcpHidden: {
    icon: ShieldOffIcon,
    getLabel: (_, t) => t("memo.mcp-privacy.label"),
  },
  "property.hasCode": {
    icon: CodeIcon,
    getLabel: (_, t) => t("memo.filters.has-code"),
  },
};

const MemoFilters = ({ className }: { className?: string }) => {
  const t = useTranslate();
  const { filters, removeFilter, clearAllFilters } = useMemoFilterContext();
  const { userTagsSetting } = useAuth();

  const handleRemoveFilter = (filter: MemoFilter) => {
    removeFilter((f: MemoFilter) => isEqual(f, filter));
  };

  const getFilterDisplayText = (filter: MemoFilter): string => {
    const config = FILTER_CONFIGS[filter.factor];
    if (!config) {
      return filter.value || filter.factor;
    }
    return config.getLabel(filter.value, t);
  };

  if (filters.length === 0) {
    return null;
  }

  return (
    <div className={cn("w-full flex flex-row justify-start items-center flex-wrap gap-2", className)}>
      {filters.map((filter) => {
        const config = FILTER_CONFIGS[filter.factor];
        const Icon = config?.icon;
        const isTag = filter.factor === "tagSearch";
        const isPropertyChip = filter.factor === "property.hasIncompleteTasks" || filter.factor === "mcpHidden";
        const metadata = isTag && userTagsSetting ? findTagMetadata(filter.value, userTagsSetting) : undefined;

        return (
          <div
            key={getMemoFilterKey(filter)}
            data-tag={isTag ? filter.value : undefined}
            data-filter-chip={isPropertyChip || undefined}
            style={isTag ? getTagStyle(metadata) : undefined}
            className="group inline-flex items-center gap-1.5 h-7 px-2.5 bg-accent/50 hover:bg-accent border border-border/50 rounded-full text-sm transition-all duration-200 hover:shadow-sm"
          >
            {metadata?.emoji ? (
              <MemoTagIcon value={metadata.emoji} />
            ) : (
              Icon && <Icon className={cn("w-3.5 h-3.5 shrink-0", !isTag && !isPropertyChip && "text-muted-foreground")} />
            )}
            <span className={cn("font-medium max-w-32 truncate", !isTag && !isPropertyChip && "text-foreground/80")}>
              {getFilterDisplayText(filter)}
            </span>
            <span className="ml-0.5 -mr-1">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => handleRemoveFilter(filter)}
                aria-label={t("memo.filters.remove", { name: getFilterDisplayText(filter) })}
              >
                <XIcon className="w-3 h-3" />
              </Button>
            </span>
          </div>
        );
      })}
      {filters.length > 1 && (
        <Button
          variant="ghost"
          size="sm"
          className="gap-1 px-1.5 text-xs font-normal text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={clearAllFilters}
          aria-label={t("memo.filters.clear-all")}
        >
          <XIcon className="size-3" aria-hidden />
          {t("memo.filters.clear")}
        </Button>
      )}
    </div>
  );
};

MemoFilters.displayName = "MemoFilters";

export default MemoFilters;
