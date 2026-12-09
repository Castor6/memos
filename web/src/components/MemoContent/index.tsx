import { type ClipboardEvent, memo, useCallback, useRef } from "react";
import { useContentSearchTerms } from "@/contexts/MemoFilterContext";
import { cloneSelectionForClipboard, serializeDOMSelectionForClipboard } from "@/lib/memo-clipboard";
import { cn } from "@/lib/utils";
import { MemoMarkdownRenderer } from "./MemoMarkdownRenderer";
import { useResolvedMentionUsernames } from "./MentionResolutionContext";
import type { MemoContentProps } from "./types";
import { useSearchMatchHighlight } from "./useSearchMatchHighlight";

// Stateless markdown renderer. Truncation is not this component's concern — compact cards
// are bounded by ClampedSection around the whole memo body; `compact` here only informs
// the renderer (e.g. footnote links navigate to the detail page instead of scrolling,
// since a collapsed card may hide the target).
const MemoContent = (props: MemoContentProps) => {
  const { className, contentClassName, content, onClick, onDoubleClick } = props;
  const resolvedMentionUsernames = useResolvedMentionUsernames(content);
  const contentRef = useRef<HTMLDivElement>(null);
  useSearchMatchHighlight(contentRef, useContentSearchTerms());

  const handleCopy = useCallback((event: ClipboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !event.clipboardData) return;
    const fragment = cloneSelectionForClipboard(selection, contentRef.current);
    const anchor = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode?.parentElement;
    const payload = serializeDOMSelectionForClipboard(fragment, Boolean(anchor?.closest("li.task-list-item")));
    if (!payload) return;
    event.preventDefault();
    event.clipboardData.clearData();
    event.clipboardData.setData("text/plain", payload.text);
    event.clipboardData.setData("text/html", payload.html);
  }, []);

  return (
    <div className={`w-full flex flex-col justify-start items-start text-foreground ${className || ""}`}>
      <div
        ref={contentRef}
        data-memo-content
        className={cn(
          "relative w-full max-w-full wrap-break-word text-base leading-6",
          "[&>*:last-child]:mb-0",
          "[&_.katex-display]:max-w-full",
          "[&_.katex-display]:overflow-x-auto",
          "[&_.katex-display]:overflow-y-hidden",
          // Footnotes: quiet GitHub-style footer — thin separator, smaller muted text, unobtrusive links.
          "[&_.footnotes]:mt-4 [&_.footnotes]:border-t [&_.footnotes]:border-border [&_.footnotes]:pt-2",
          "[&_.footnotes]:text-sm [&_.footnotes]:text-muted-foreground",
          // GitHub renders footnote ref/backref links without an underline (underline on hover only).
          "[&_[data-footnote-ref]]:no-underline [&_[data-footnote-ref]:hover]:underline",
          "[&_.data-footnote-backref]:no-underline [&_.data-footnote-backref]:hover]:underline",
          "[&_img]:cursor-zoom-in [&_a_img]:cursor-pointer",
          contentClassName,
        )}
        onCopy={handleCopy}
        onMouseDown={(event) => {
          // Native word selection starts on the second press, before dblclick opens the editor.
          if (onDoubleClick && event.button === 0 && event.detail === 2) event.preventDefault();
        }}
        onMouseUp={onClick}
        onDoubleClick={onDoubleClick}
      >
        <MemoMarkdownRenderer
          content={content}
          linkMetadata={props.linkMetadata}
          explicitTags={props.explicitTags}
          displayedTags={props.displayedTags}
          maxCharacters={props.maxCharacters}
          resolvedMentionUsernames={resolvedMentionUsernames}
          memoName={props.memoName}
          compact={Boolean(props.compact)}
        />
      </div>
    </div>
  );
};

export default memo(MemoContent);
