import type { Fragment, Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";

export const MEMOS_CLIPBOARD_HTML_ATTR = "data-memos-clipboard-html";

interface ClipboardLine {
  plain: string;
  html: string;
}

export interface SerializedClipboardPayload {
  text: string;
  html: string;
}

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DETAILS",
  "DIV",
  "DL",
  "DT",
  "DD",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "SUMMARY",
  "TABLE",
  "TBODY",
  "THEAD",
  "TFOOT",
  "TR",
  "UL",
]);

const INLINE_FORMAT_TAGS = new Set(["STRONG", "B", "EM", "I", "U", "S", "DEL", "CODE", "MARK", "SUB", "SUP"]);

const escapeHTML = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const normalizePlainText = (value: string): string => value.replace(/\u00a0/g, " ");

const wrapClipboardHTML = (externalHTML: string, internalHTML: string): string =>
  `<span ${MEMOS_CLIPBOARD_HTML_ATTR}="${escapeHTML(encodeURIComponent(internalHTML))}">${externalHTML}</span>`;

/** Restore rich internal Memos HTML when pasting a Memos-originated clipboard back into MemoEditor. */
export function unwrapMemosClipboardHTML(html: string): string {
  if (!html.includes(MEMOS_CLIPBOARD_HTML_ATTR)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const carrier = doc.querySelector(`[${MEMOS_CLIPBOARD_HTML_ATTR}]`);
  const encoded = carrier?.getAttribute(MEMOS_CLIPBOARD_HTML_ATTR);
  if (!encoded) return html;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return html;
  }
}

function stripLeadingSingleSpaceInFirstText(root: Element): void {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode() as Text | null;
  if (first?.data.startsWith(" ")) {
    first.data = first.data.slice(1);
  }
}

function serializeInlineDOM(nodes: Iterable<ChildNode>): ClipboardLine {
  let plain = "";
  let html = "";
  for (const node of nodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = normalizePlainText(node.textContent ?? "");
      plain += text;
      html += escapeHTML(text);
      continue;
    }
    if (!(node instanceof Element)) continue;
    const tag = node.tagName.toUpperCase();
    if (tag === "BR") {
      plain += "\n";
      html += "<br>";
      continue;
    }
    if (tag === "IMG") {
      const alt = node.getAttribute("alt") ?? "";
      plain += alt;
      html += escapeHTML(alt);
      continue;
    }
    const inner = serializeInlineDOM(node.childNodes);
    plain += inner.plain;
    if (tag === "A") {
      const href = node.getAttribute("href") ?? "";
      html += href && !href.startsWith("#") ? `<a href="${escapeHTML(href)}">${inner.html}</a>` : inner.html;
    } else if (INLINE_FORMAT_TAGS.has(tag)) {
      const lower = tag.toLowerCase();
      html += `<${lower}>${inner.html}</${lower}>`;
    } else {
      html += inner.html;
    }
  }
  return { plain, html };
}

const hasBlockElementChild = (el: Element): boolean => Array.from(el.children).some((child) => BLOCK_TAGS.has(child.tagName.toUpperCase()));

const isIntentionalBlankParagraph = (el: Element): boolean =>
  el.tagName.toUpperCase() === "P" &&
  el.children.length === 0 &&
  el.childNodes.length > 0 &&
  (el.textContent ?? "") !== "" &&
  (el.textContent ?? "").replace(/\u00a0/g, "") === "";

function collectDOMLines(parent: ParentNode, out: ClipboardLine[]): void {
  let inlineBuffer: ChildNode[] = [];
  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const hasSignificantNode = inlineBuffer.some(
      (n) =>
        (n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").replace(/[\r\n]+/g, "") !== "") ||
        (n instanceof Element && (n.tagName.toUpperCase() === "BR" || (n.textContent ?? "") !== "")),
    );
    if (hasSignificantNode) {
      const line = serializeInlineDOM(inlineBuffer);
      // Drop whitespace-only inter-element formatting newlines left between HTML block tags.
      if (line.plain.trim() !== "" || inlineBuffer.some((n) => n instanceof Element && n.tagName.toUpperCase() === "BR")) {
        out.push(line);
      }
    }
    inlineBuffer = [];
  };

  for (const child of Array.from(parent.childNodes)) {
    if (!(child instanceof Element) || !BLOCK_TAGS.has(child.tagName.toUpperCase())) {
      inlineBuffer.push(child);
      continue;
    }
    flushInline();
    const tag = child.tagName.toUpperCase();
    if (tag === "HR") {
      out.push({ plain: "---", html: "---" });
      continue;
    }
    if (tag === "PRE") {
      const raw = (child.textContent ?? "").replace(/\n$/, "");
      out.push({ plain: raw, html: `<code>${escapeHTML(raw).replace(/\n/g, "<br>")}</code>` });
      continue;
    }
    if (tag === "TR") {
      const cells = Array.from(child.children).filter((c) => c.tagName === "TD" || c.tagName === "TH");
      if (cells.length > 0) {
        const serialized = cells.map((c) => serializeInlineDOM(c.childNodes));
        out.push({
          plain: serialized.map((c) => c.plain.trim()).join("\t"),
          html: serialized.map((c) => c.html.trim()).join("\t"),
        });
      }
      continue;
    }
    if (isIntentionalBlankParagraph(child)) {
      out.push({ plain: "", html: "" });
      continue;
    }
    if (hasBlockElementChild(child)) {
      collectDOMLines(child, out);
      continue;
    }
    // Skip empty Range.cloneContents() boundary wrappers (e.g., <p></p> at selection edge).
    if (child.childNodes.length === 0) {
      continue;
    }
    const line = serializeInlineDOM(child.childNodes);
    if (line.plain !== "" || child.querySelector("br")) {
      out.push(line);
    }
  }
  flushInline();
}

function buildInternalHTMLFromMemoContent(fragment: DocumentFragment): string {
  const doc = document.implementation.createHTMLDocument("");
  const root = doc.createElement("div");
  root.appendChild(doc.importNode(fragment, true));

  root.querySelectorAll(".memo-details-footer, .memo-details-toggle").forEach((el) => el.remove());

  // Restore intentional empty paragraphs (<p>\u00a0</p>) as empty <p></p> for TipTap.
  root.querySelectorAll("p").forEach((p) => {
    if (isIntentionalBlankParagraph(p)) {
      p.textContent = "";
    }
  });

  // Convert read-only task list items into TipTap's taskItem HTML structure.
  root.querySelectorAll("li.task-list-item").forEach((li) => {
    const checkbox = li.querySelector('[data-slot="checkbox"]');
    const input = li.querySelector('input[type="checkbox"]');
    const checked =
      checkbox?.getAttribute("aria-checked") === "true" ||
      checkbox?.hasAttribute("data-checked") ||
      Boolean(input?.hasAttribute("checked"));
    checkbox?.remove();
    input?.remove();

    // Unwrap the read-only grid content wrapper div so children live directly under li.
    const wrapper = Array.from(li.children).find((c) => c.tagName === "DIV" && !c.hasAttribute("data-details-body"));
    if (wrapper) {
      while (wrapper.firstChild) {
        li.insertBefore(wrapper.firstChild, wrapper);
      }
      wrapper.remove();
    }
    stripLeadingSingleSpaceInFirstText(li);

    // Ensure inline content before any nested list is wrapped in <p> for TipTap taskItem.
    const inlineNodes: ChildNode[] = [];
    for (const node of Array.from(li.childNodes)) {
      if (node instanceof Element && BLOCK_TAGS.has(node.tagName.toUpperCase())) break;
      inlineNodes.push(node);
    }
    if (inlineNodes.length > 0) {
      const p = doc.createElement("p");
      li.insertBefore(p, inlineNodes[0]);
      for (const node of inlineNodes) p.appendChild(node);
    } else if (!li.querySelector(":scope > p")) {
      li.insertBefore(doc.createElement("p"), li.firstChild);
    }

    li.removeAttribute("class");
    li.setAttribute("data-type", "taskItem");
    li.setAttribute("data-checked", String(checked));
  });

  root.querySelectorAll("ul.contains-task-list").forEach((ul) => {
    ul.removeAttribute("class");
    ul.setAttribute("data-type", "taskList");
  });

  // Wrap bare top-level <li> elements when selection stayed inside a single list.
  let currentList: HTMLUListElement | null = null;
  let currentIsTask = false;
  for (const child of Array.from(root.childNodes)) {
    if (child instanceof Element && child.tagName === "LI") {
      const isTask = child.getAttribute("data-type") === "taskItem";
      if (!currentList || currentIsTask !== isTask) {
        currentList = doc.createElement("ul");
        if (isTask) currentList.setAttribute("data-type", "taskList");
        currentIsTask = isTask;
        root.insertBefore(currentList, child);
      }
      currentList.appendChild(child);
    } else if (!(child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim() === "")) {
      currentList = null;
    }
  }

  return root.innerHTML;
}

/**
 * Serialize a read-only MemoContent DOM selection fragment so external pastes use single
 * line breaks (preserving intentional blank lines and stripping task checkboxes), while
 * internal pastes back into MemoEditor retain rich structure.
 */
export function serializeDOMSelectionForClipboard(fragment: DocumentFragment, inTaskItem = false): SerializedClipboardPayload | null {
  const doc = document.implementation.createHTMLDocument("");
  const root = doc.createElement("div");
  root.appendChild(doc.importNode(fragment, true));

  const hadCheckbox = Boolean(root.querySelector('[data-slot="checkbox"], input[type="checkbox"]'));
  root
    .querySelectorAll('[data-slot="checkbox"], input[type="checkbox"], .memo-details-footer, .memo-details-toggle')
    .forEach((el) => el.remove());

  root.querySelectorAll("li.task-list-item").forEach((li) => stripLeadingSingleSpaceInFirstText(li));
  if (inTaskItem && hadCheckbox) {
    stripLeadingSingleSpaceInFirstText(root);
  }

  const lines: ClipboardLine[] = [];
  collectDOMLines(root, lines);
  if (lines.length === 0) return null;

  const internalHTML = buildInternalHTMLFromMemoContent(fragment);
  return {
    text: lines.map((line) => line.plain).join("\n"),
    html: wrapClipboardHTML(lines.map((line) => line.html).join("<br>"), internalHTML),
  };
}

function serializeEditorMarks(text: string, marks: readonly Mark[]): string {
  let html = escapeHTML(text);
  const tagMap: Record<string, string> = {
    bold: "strong",
    italic: "em",
    underline: "u",
    strike: "del",
    code: "code",
    highlight: "mark",
  };
  for (const mark of marks) {
    if (mark.type.name === "link") {
      const href = String(mark.attrs?.href ?? "");
      if (href) html = `<a href="${escapeHTML(href)}">${html}</a>`;
    } else if (tagMap[mark.type.name]) {
      const tag = tagMap[mark.type.name];
      html = `<${tag}>${html}</${tag}>`;
    }
  }
  return html;
}

function serializeProseMirrorInline(fragment: Fragment): ClipboardLine {
  let plain = "";
  let html = "";
  fragment.forEach((node) => {
    if (node.isText) {
      const raw = normalizePlainText(node.text ?? "");
      plain += raw;
      html += serializeEditorMarks(raw, node.marks);
    } else if (node.type.name === "hardBreak") {
      plain += "\n";
      html += "<br>";
    } else if (node.type.name === "image") {
      const alt = String(node.attrs?.alt ?? "");
      plain += alt;
      html += escapeHTML(alt);
    } else if (node.isInline) {
      const inner = serializeProseMirrorInline(node.content);
      plain += inner.plain;
      html += inner.html;
    }
  });
  return { plain, html };
}

function collectProseMirrorLines(
  fragment: Fragment,
  out: ClipboardLine[],
  options: { parentType?: string; trimLeadingBoundaryEmpty?: boolean; trimTrailingBoundaryEmpty?: boolean } = {},
): void {
  const count = fragment.childCount;
  fragment.forEach((node: ProseMirrorNode, _offset: number, index: number) => {
    const isBoundaryStart = index === 0 && Boolean(options.trimLeadingBoundaryEmpty);
    const isBoundaryEnd = index === count - 1 && Boolean(options.trimTrailingBoundaryEmpty);

    const name = node.type.name;
    if (name === "paragraph" || name === "heading" || name === "detailsSummary") {
      if (node.content.size === 0) {
        if (isBoundaryStart || isBoundaryEnd) return;
        // Empty first paragraph of an empty listItem/taskItem represents an empty item line.
        out.push({ plain: "", html: "" });
        return;
      }
      const line = serializeProseMirrorInline(node.content);
      // Treat a paragraph containing only NBSP as an intentional blank line.
      if (name === "paragraph" && (node.textContent ?? "").replace(/\u00a0/g, "") === "") {
        out.push({ plain: "", html: "" });
        return;
      }
      out.push(line);
      return;
    }
    if (name === "codeBlock" || name === "preservedContent") {
      const raw = (node.textContent ?? "").replace(/\n$/, "");
      out.push({ plain: raw, html: `<code>${escapeHTML(raw).replace(/\n/g, "<br>")}</code>` });
      return;
    }
    if (name === "horizontalRule") {
      out.push({ plain: "---", html: "---" });
      return;
    }
    if (name === "tableRow") {
      const cells: ClipboardLine[] = [];
      node.content.forEach((cell) => {
        const cellLines: ClipboardLine[] = [];
        collectProseMirrorLines(cell.content, cellLines, { parentType: cell.type.name });
        cells.push({
          plain: cellLines.map((l) => l.plain).join(" "),
          html: cellLines.map((l) => l.html).join(" "),
        });
      });
      out.push({
        plain: cells.map((c) => c.plain).join("\t"),
        html: cells.map((c) => c.html).join("\t"),
      });
      return;
    }
    if (node.isInline || node.isText) {
      return;
    }
    if (node.content.childCount > 0) {
      collectProseMirrorLines(node.content, out, {
        parentType: name,
        trimLeadingBoundaryEmpty: isBoundaryStart,
        trimTrailingBoundaryEmpty: isBoundaryEnd,
      });
    }
  });

  // Handle pure inline selection (e.g. selecting words within a single paragraph).
  if (count > 0 && Array.from({ length: count }, (_, i) => fragment.child(i)).every((n) => n.isInline || n.isText)) {
    const inline = serializeProseMirrorInline(fragment);
    if (inline.plain !== "" || inline.html !== "") {
      out.push(inline);
    }
  }
}

/**
 * Serialize the current ProseMirror selection for copy/cut so external pastes use single
 * line breaks and omit task checkboxes, while internal pastes retain exact ProseMirror slices.
 */
export function serializeEditorSelectionForClipboard(view: EditorView): SerializedClipboardPayload | null {
  const { selection } = view.state;
  if (selection.empty) return null;

  const slice = selection.content();
  const { $from, $to } = selection;
  const trimLeadingBoundaryEmpty = slice.openStart > 0 && $from.parent.content.size > 0 && $from.parentOffset === $from.parent.content.size;
  const trimTrailingBoundaryEmpty = slice.openEnd > 0 && $to.parent.content.size > 0 && $to.parentOffset === 0;

  const lines: ClipboardLine[] = [];
  collectProseMirrorLines(slice.content, lines, { trimLeadingBoundaryEmpty, trimTrailingBoundaryEmpty });
  if (lines.length === 0) return null;

  const { dom } = view.serializeForClipboard(slice);
  return {
    text: lines.map((line) => line.plain).join("\n"),
    html: wrapClipboardHTML(lines.map((line) => line.html).join("<br>"), dom.innerHTML),
  };
}

export function handleEditorClipboardCopy(view: EditorView, event: ClipboardEvent, isCut: boolean): boolean {
  if (!event.clipboardData || view.state.selection.empty) return false;
  const payload = serializeEditorSelectionForClipboard(view);
  if (!payload) return false;

  event.preventDefault();
  event.clipboardData.clearData();
  event.clipboardData.setData("text/plain", payload.text);
  event.clipboardData.setData("text/html", payload.html);

  if (isCut && view.editable) {
    view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta("uiEvent", "cut"));
  }
  return true;
}
