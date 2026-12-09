import type { Editor, JSONContent } from "@tiptap/core";
import { Node as ProseMirrorNode, type ResolvedPos, Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { MEMOS_CLIPBOARD_HTML_ATTR } from "@/lib/memo-clipboard";
import { isHttpUrl } from "@/utils/http-url";
import { prepareMarkdown } from "./preserved-content";

const SEMANTIC_HTML_SELECTOR =
  "a, img, ul, ol, li, h1, h2, h3, h4, h5, h6, strong, b, em, i, del, s, u, mark, blockquote, pre, code, table, thead, tbody, tfoot, tr, th, td, details, summary, hr, input, iframe, svg, video, audio";

const PLAIN_NODES = new Set(["doc", "paragraph", "text", "hardBreak"]);
const LIST_NODE_TYPES = new Set(["bulletList", "orderedList", "taskList"]);
const LIST_ITEM_TYPES = new Set(["listItem", "taskItem"]);
const EXPLICIT_MARKDOWN_LINK = /\[[^\]\n]+\]\(|<https?:\/\/[^>\s]+>/i;

/**
 * Returns true when clipboard HTML contains only non-semantic layout wrappers (such as
 * `<div>`/`<span>`/`<p>` from code editors or plain chat bubbles) and no Memos internal
 * clipboard payload or rich semantic markup.
 */
export function isPlainWrapperHTML(html: string): boolean {
  if (!html) return true;
  if (html.includes(MEMOS_CLIPBOARD_HTML_ATTR)) return false;
  if (typeof DOMParser === "undefined") return false;
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.body.querySelector(SEMANTIC_HTML_SELECTOR) === null;
}

/**
 * Returns true when the parsed Markdown document contains actual Markdown block structures
 * or formatting marks rather than plain text (or bare autolinked URLs without Markdown syntax).
 */
export function hasRichMarkdownContent(doc: JSONContent, rawPlain: string): boolean {
  let rich = false;
  const visit = (node: JSONContent) => {
    if (rich) return;
    if (node.type && !PLAIN_NODES.has(node.type)) {
      rich = true;
      return;
    }
    if (node.type === "text" && node.marks?.length) {
      for (const mark of node.marks) {
        if (mark.type !== "link") {
          rich = true;
          return;
        }
        const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
        if (node.text !== href || EXPLICIT_MARKDOWN_LINK.test(rawPlain)) {
          rich = true;
          return;
        }
      }
    }
    node.content?.forEach(visit);
  };
  visit(doc);
  return rich;
}

function isDirectParagraphInList($pos: ResolvedPos, listTypeName: string): boolean {
  return (
    $pos.depth >= 3 &&
    $pos.parent.type.name === "paragraph" &&
    LIST_ITEM_TYPES.has($pos.node($pos.depth - 1).type.name) &&
    $pos.node($pos.depth - 2).type.name === listTypeName
  );
}

/** Builds a ProseMirror slice with open depths matched to the current insertion context. */
export function buildPastedMarkdownSlice(docNode: ProseMirrorNode, $from: ResolvedPos): Slice {
  if (docNode.childCount === 1 && docNode.firstChild?.type.name === "paragraph") {
    return new Slice(docNode.content, 1, 1);
  }
  if (
    docNode.childCount === 1 &&
    docNode.firstChild &&
    LIST_NODE_TYPES.has(docNode.firstChild.type.name) &&
    isDirectParagraphInList($from, docNode.firstChild.type.name)
  ) {
    const list = docNode.firstChild;
    const openStart = list.firstChild?.firstChild?.type.name === "paragraph" ? 3 : 2;
    const openEnd = list.lastChild?.lastChild?.type.name === "paragraph" ? 3 : 2;
    return new Slice(docNode.content, openStart, openEnd);
  }
  const openStart = docNode.firstChild?.type.name === "paragraph" ? 1 : 0;
  const openEnd = docNode.lastChild?.type.name === "paragraph" ? 1 : 0;
  return new Slice(docNode.content, openStart, openEnd);
}

/**
 * Converts pasted Markdown text (or plain-wrapper HTML carrying Markdown text) into rich
 * ProseMirror nodes via the editor's Markdown parser while preserving plain-text, code,
 * rich-HTML, Memos-internal, and link-on-paste behaviors.
 */
export function handleMarkdownPaste(editor: Editor | null, view: EditorView, event: ClipboardEvent, isPlainTextPaste: boolean): boolean {
  if (!editor?.markdown || isPlainTextPaste) return false;

  const { selection } = view.state;
  const { $from } = selection;
  if ($from.parent.type.spec.code || editor.isActive("code")) return false;

  const clipboard = event.clipboardData;
  if (!clipboard) return false;

  const plain = clipboard.getData("text/plain") || "";
  if (!plain.trim()) return false;

  const html = clipboard.getData("text/html") || "";
  if (html && !isPlainWrapperHTML(html)) return false;

  // Preserve Link extension's `linkOnPaste` when pasting a single URL over selected text.
  const trimmed = plain.trim();
  if (!selection.empty && !/\s/.test(trimmed) && isHttpUrl(trimmed)) return false;

  const normalized = plain.replace(/\r\n?/g, "\n");
  const prepared = prepareMarkdown(normalized, { preserveUnknownHtml: false });
  const parsed = editor.markdown.parse(prepared);
  if (!parsed.content?.length || !hasRichMarkdownContent(parsed, normalized)) return false;

  let docNode: ProseMirrorNode;
  try {
    docNode = ProseMirrorNode.fromJSON(view.state.schema, parsed);
  } catch {
    return false;
  }
  if (docNode.childCount === 0) return false;

  // Details summaries only accept inline content; keep block pastes on the safe default path.
  if ($from.parent.type.name === "detailsSummary" && !(docNode.childCount === 1 && docNode.firstChild?.type.name === "paragraph")) {
    return false;
  }

  const slice = buildPastedMarkdownSlice(docNode, $from);
  // Omit `meta("paste", true)` so TipTap's regex PasteRules do not double-process parsed Markdown.
  const tr = view.state.tr.replaceSelection(slice).scrollIntoView().setMeta("uiEvent", "paste");
  view.dispatch(tr);
  return true;
}
