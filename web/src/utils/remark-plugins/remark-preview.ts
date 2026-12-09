import type { Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

interface PreviewNode {
  type: string;
  value?: string;
  children?: PreviewNode[];
}

interface DetailsTracker {
  /** Stack of open `<details>` blocks: `true` for collapsed (default), `false` for `<details open>`. */
  detailsStack: boolean[];
  /** 1-based depth in `detailsStack` of an active `<summary>`, or `0` when outside `<summary>`. */
  summaryDepth: number;
}

const TEXT_NODE_TYPES = new Set(["text", "inlineCode", "code", "math", "inlineMath"]);
const HTML_TOKEN_PATTERN = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
const DETAILS_OPEN_ATTR = /(?:^|\s)open(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)|(?=\s|\/?>|$))/i;

const segments = (text: string) =>
  Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment);

const decodeHtmlEntities = (text: string): string =>
  text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _match;
    })
    .replace(/&#(\d+);/g, (_match, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _match;
    })
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gi, (entity) => {
      switch (entity.toLowerCase()) {
        case "&amp;":
          return "&";
        case "&lt;":
          return "<";
        case "&gt;":
          return ">";
        case "&quot;":
          return '"';
        case "&apos;":
        case "&#39;":
          return "'";
        case "&nbsp;":
          return "\u00a0";
        default:
          return entity;
      }
    });

const createDetailsTracker = (): DetailsTracker => ({ detailsStack: [], summaryDepth: 0 });

const isInsideClosedDetails = (tracker: DetailsTracker): boolean => tracker.detailsStack.some(Boolean);

const isNodeHiddenByDetails = (tracker: DetailsTracker): boolean => {
  if (tracker.detailsStack.length === 0) return false;
  if (tracker.summaryDepth > 0) {
    return tracker.detailsStack.slice(0, tracker.summaryDepth - 1).some(Boolean);
  }
  return tracker.detailsStack.some(Boolean);
};

/**
 * Advances the `<details>`/`<summary>` HTML state across a raw HTML node and returns the
 * visible character count contributed by visible text inside `<summary>` (or `<details open>`).
 */
function consumeHtmlNode(rawHtml: string, tracker: DetailsTracker): number {
  let visibleChars = 0;
  let cursor = 0;

  const countChunk = (chunk: string) => {
    if (!chunk || tracker.detailsStack.length === 0 || isNodeHiddenByDetails(tracker)) return;
    // Only count inline text inside a `<summary>` or an explicitly `<details open>` HTML block.
    const text = decodeHtmlEntities(chunk).replace(/^\s*\n\s*|\s*\n\s*$/g, "");
    if (text) visibleChars += segments(text).length;
  };

  for (const match of rawHtml.matchAll(HTML_TOKEN_PATTERN)) {
    const index = match.index ?? 0;
    countChunk(rawHtml.slice(cursor, index));
    cursor = index + match[0].length;

    const token = match[0];
    const tagName = match[1]?.toLowerCase();
    if (!tagName) continue;

    const isClosing = token.startsWith("</");
    const isSelfClosing = token.endsWith("/>");
    if (isSelfClosing) continue;

    if (tagName === "details") {
      if (isClosing) {
        if (tracker.detailsStack.length > 0) {
          if (tracker.summaryDepth === tracker.detailsStack.length) tracker.summaryDepth = 0;
          tracker.detailsStack.pop();
        }
      } else {
        const attrPart = token.slice(tagName.length + 1, -1);
        tracker.detailsStack.push(!DETAILS_OPEN_ATTR.test(attrPart));
      }
    } else if (tagName === "summary") {
      if (isClosing) {
        if (tracker.summaryDepth === tracker.detailsStack.length) tracker.summaryDepth = 0;
      } else if (tracker.detailsStack.length > 0 && tracker.summaryDepth === 0) {
        tracker.summaryDepth = tracker.detailsStack.length;
      }
    }
  }

  countChunk(rawHtml.slice(cursor));
  return visibleChars;
}

function trimBoundaryBlankParagraphs(tree: Root) {
  const isBlank = (node: RootContent) =>
    node.type === "paragraph" &&
    !node.data &&
    node.children.every((child) => !child.data && (child.type === "break" || (child.type === "text" && child.value.trim() === "")));
  let start = 0;
  let end = tree.children.length;
  while (start < end && isBlank(tree.children[start])) start++;
  while (end > start && isBlank(tree.children[end - 1])) end--;
  tree.children = tree.children.slice(start, end);
}

export function visibleCharacterCount(markdown: string): number {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  trimBoundaryBlankParagraphs(tree);
  const tracker = createDetailsTracker();
  const count = (node: PreviewNode): number => {
    if (node.type === "html") return consumeHtmlNode(node.value || "", tracker);
    if (TEXT_NODE_TYPES.has(node.type)) {
      if (isNodeHiddenByDetails(tracker)) return 0;
      return segments(node.value || "").length;
    }
    return node.children?.reduce((sum, child) => sum + count(child), 0) || 0;
  };
  return count(tree);
}

/** Trim rendered text nodes, preserving markup, grapheme boundaries, and collapsed `<details>` bodies. */
export function remarkPreview({ limit = 0 }: { limit?: number } = {}) {
  return (tree: Root) => {
    if (limit <= 0) return;
    trimBoundaryBlankParagraphs(tree);
    let remaining = limit;
    const tracker = createDetailsTracker();
    const trim = (node: PreviewNode) => {
      if (node.type === "html") {
        const htmlVisible = consumeHtmlNode(node.value || "", tracker);
        if (htmlVisible > 0) remaining = Math.max(0, remaining - htmlVisible);
        return;
      }
      if (TEXT_NODE_TYPES.has(node.type)) {
        if (isNodeHiddenByDetails(tracker)) return;
        const text = segments(node.value || "");
        node.value = text.slice(0, remaining).join("");
        remaining = Math.max(0, remaining - text.length);
      }
      if (node.children) {
        const kept: PreviewNode[] = [];
        for (const child of node.children) {
          if (!remaining && !isInsideClosedDetails(tracker)) break;
          trim(child);
          kept.push(child);
        }
        node.children = kept;
      }
    };
    trim(tree);
  };
}
