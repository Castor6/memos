import type { Fragment, Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { FILE_TITLE, REFERENCE_TITLE, safeMediaURL } from "@/lib/inline-media";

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

function resolveExternalURL(rawSrc: string): string {
  const safe = safeMediaURL(rawSrc);
  if (!safe) return "";
  if (safe.startsWith("/") && typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    try {
      return new URL(safe, window.location.origin).href;
    } catch {
      return safe;
    }
  }
  return safe;
}

const formatImgTag = (src: string, alt: string): string =>
  src ? `<img src="${escapeHTML(src)}"${alt ? ` alt="${escapeHTML(alt)}"` : ""}>` : escapeHTML(alt);

const wrapClipboardHTML = (externalHTML: string, internalHTML: string): string =>
  `<span ${MEMOS_CLIPBOARD_HTML_ATTR}="${escapeHTML(encodeURIComponent(internalHTML))}">${externalHTML}</span>`;

function isSoleClipboardCarrier(body: HTMLElement, carrier: Element): boolean {
  let current: Element | null = carrier;
  while (current && current.parentElement && current.parentElement !== body) {
    const parent: HTMLElement = current.parentElement;
    if (BLOCK_TAGS.has(parent.tagName.toUpperCase())) return false;
    for (const sibling of Array.from(parent.childNodes)) {
      if (sibling === current) continue;
      if (sibling.nodeType === Node.TEXT_NODE && (sibling.textContent ?? "").trim() === "") continue;
      return false;
    }
    current = parent;
  }
  if (!current || current.parentElement !== body) return false;
  for (const child of Array.from(body.childNodes)) {
    if (child === current) continue;
    if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim() === "") continue;
    if (child instanceof Element && ["META", "STYLE"].includes(child.tagName.toUpperCase())) continue;
    return false;
  }
  return true;
}

function splitBlockParentAroundCarrier(carrier: Element): void {
  const parent = carrier.parentElement;
  if (!parent || parent.tagName.toUpperCase() !== "P" || !parent.parentElement) return;

  const doc = carrier.ownerDocument;
  const beforeP = parent.cloneNode(false) as HTMLElement;
  const afterP = parent.cloneNode(false) as HTMLElement;

  while (parent.firstChild && parent.firstChild !== carrier) {
    beforeP.appendChild(parent.firstChild);
  }
  let next = carrier.nextSibling;
  while (next) {
    const move = next;
    next = next.nextSibling;
    afterP.appendChild(move);
  }

  const grandParent = parent.parentElement;
  if ((beforeP.textContent ?? "").trim() !== "" || beforeP.querySelector("img, br")) {
    grandParent.insertBefore(beforeP, parent);
  }
  grandParent.insertBefore(carrier, parent);
  if ((afterP.textContent ?? "").trim() !== "" || afterP.querySelector("img, br")) {
    grandParent.insertBefore(afterP, parent);
  }
  parent.remove();
  void doc;
}

/**
 * Restore rich internal Memos HTML when pasting back into MemoEditor.
 * Direct Memos-to-Memos pastes return the original slice HTML verbatim; mixed pastes
 * replace each embedded Memos carrier in place while keeping surrounding external content.
 */
export function unwrapMemosClipboardHTML(html: string): string {
  if (!html.includes(MEMOS_CLIPBOARD_HTML_ATTR)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const carriers = Array.from(doc.body.querySelectorAll(`[${MEMOS_CLIPBOARD_HTML_ATTR}]`));
  if (carriers.length === 0) return html;

  if (carriers.length === 1 && isSoleClipboardCarrier(doc.body, carriers[0])) {
    const encoded = carriers[0].getAttribute(MEMOS_CLIPBOARD_HTML_ATTR);
    if (!encoded) return html;
    try {
      return decodeURIComponent(encoded);
    } catch {
      return html;
    }
  }

  for (const carrier of carriers) {
    const encoded = carrier.getAttribute(MEMOS_CLIPBOARD_HTML_ATTR);
    if (!encoded) continue;
    let decoded: string;
    try {
      decoded = decodeURIComponent(encoded);
    } catch {
      carrier.removeAttribute(MEMOS_CLIPBOARD_HTML_ATTR);
      continue;
    }
    const fragDoc = new DOMParser().parseFromString(decoded, "text/html");
    fragDoc.body.querySelectorAll("[data-pm-slice]").forEach((el) => el.removeAttribute("data-pm-slice"));
    const hasBlocks = Array.from(fragDoc.body.children).some((el) => BLOCK_TAGS.has(el.tagName.toUpperCase()));
    if (hasBlocks) {
      splitBlockParentAroundCarrier(carrier);
    }
    const replacement = doc.createDocumentFragment();
    while (fragDoc.body.firstChild) {
      const child = fragDoc.body.firstChild;
      fragDoc.body.removeChild(child);
      replacement.appendChild(doc.importNode(child, true));
    }
    carrier.replaceWith(replacement);
  }
  return doc.body.innerHTML;
}

function stripLeadingSingleSpaceInFirstText(root: Element): void {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode() as Text | null;
  if (first?.data.startsWith(" ")) {
    first.data = first.data.slice(1);
  }
}

function orderedListStart(ol: Element): number {
  const start = Number.parseInt(ol.getAttribute("start") ?? "", 10);
  return Number.isFinite(start) ? start : 1;
}

/** Prefix the first line an ordered list item produced with its `N. ` marker. */
function prefixListMarker(out: ClipboardLine[], index: number, marker: string): void {
  const line = out[index];
  if (!line) return;
  out[index] = { plain: marker + line.plain, html: escapeHTML(marker) + line.html };
}

function isTaskElementChecked(el: Element): boolean {
  const explicit = el.getAttribute("data-task-checked");
  if (explicit === "true") return true;
  if (explicit === "false") return false;
  const checkbox = el.querySelector(':scope > [data-slot="checkbox"], [data-slot="checkbox"]');
  const input = el.querySelector(':scope > input[type="checkbox"], input[type="checkbox"]');
  return (
    checkbox?.getAttribute("aria-checked") === "true" ||
    Boolean(checkbox?.hasAttribute("data-checked")) ||
    Boolean(input?.hasAttribute("checked"))
  );
}

/**
 * Clone a live DOM Range while preserving ancestor inline marks/links, boundary task checked
 * state, and enclosing ordered/task list containers omitted by `Range.cloneContents()`.
 */
export function cloneRangeWithContext(range: Range, boundaryRoot?: Element | null): DocumentFragment {
  const doc = range.startContainer.ownerDocument ?? document;
  let content: DocumentFragment = range.cloneContents();

  const commonEl =
    range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  const startEl = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;

  // 1. Preserve checked state when selection starts mid-way inside a task item (after its checkbox).
  const startTaskLi = startEl?.closest("li.task-list-item");
  if (startTaskLi && (!boundaryRoot || boundaryRoot.contains(startTaskLi))) {
    const firstClonedTaskLi = content.querySelector("li.task-list-item");
    if (firstClonedTaskLi && !firstClonedTaskLi.querySelector('[data-slot="checkbox"], input[type="checkbox"]')) {
      firstClonedTaskLi.setAttribute("data-task-checked", String(isTaskElementChecked(startTaskLi)));
    }
  }

  // 2. Re-number ordered lists below the common ancestor that the selection enters mid-way:
  // walk the start boundary's ancestor chain alongside the clone's left edge.
  const startChain: Node[] = [];
  for (let node: Node | null = range.startContainer; node && node !== range.commonAncestorContainer; node = node.parentNode) {
    startChain.unshift(node);
  }
  let edgeClone: Node | null = content.firstChild;
  for (let i = 0; i < startChain.length && edgeClone; i++) {
    const original = startChain[i];
    const nextOriginal = startChain[i + 1];
    if (
      original instanceof Element &&
      edgeClone instanceof Element &&
      original.tagName.toUpperCase() === "OL" &&
      edgeClone.tagName.toUpperCase() === "OL" &&
      nextOriginal
    ) {
      const idx = Array.from(original.children)
        .filter((child) => child.tagName.toUpperCase() === "LI")
        .indexOf(nextOriginal as Element);
      if (idx > 0) edgeClone.setAttribute("start", String(orderedListStart(original) + idx));
    }
    edgeClone = edgeClone.firstChild;
  }

  // 3. Preserve enclosing <ol> (with start offset) or <ul class="contains-task-list"> when bare <li>s were cloned.
  if (commonEl && (commonEl.tagName.toUpperCase() === "OL" || commonEl.tagName.toUpperCase() === "UL")) {
    const hasDirectLi = Array.from(content.children).some((child) => child.tagName.toUpperCase() === "LI");
    if (hasDirectLi && (!boundaryRoot || boundaryRoot.contains(commonEl))) {
      const listClone = commonEl.cloneNode(false) as HTMLElement;
      if (commonEl.tagName.toUpperCase() === "OL") {
        const directItems = Array.from(commonEl.children).filter((child) => child.tagName.toUpperCase() === "LI");
        const idx = directItems.findIndex((li) => li === startEl || li.contains(range.startContainer));
        const baseStart = orderedListStart(commonEl) + Math.max(0, idx);
        if (baseStart > 1) listClone.setAttribute("start", String(baseStart));
        else listClone.removeAttribute("start");
      }
      listClone.appendChild(content);
      const wrapped = doc.createDocumentFragment();
      wrapped.appendChild(listClone);
      content = wrapped;
    }
  }

  // 4. Preserve ancestor inline formatting / links when selection stayed inside an inline element.
  let cursor: Element | null = commonEl;
  while (cursor && cursor !== boundaryRoot && !BLOCK_TAGS.has(cursor.tagName.toUpperCase())) {
    const tag = cursor.tagName.toUpperCase();
    if (tag === "A" || INLINE_FORMAT_TAGS.has(tag)) {
      const wrapper = cursor.cloneNode(false) as HTMLElement;
      wrapper.appendChild(content);
      const nextFrag = doc.createDocumentFragment();
      nextFrag.appendChild(wrapper);
      content = nextFrag;
    }
    cursor = cursor.parentElement;
  }

  return content;
}

/** Clone all ranges of a browser Selection with ancestor list/task/link context intact. */
export function cloneSelectionForClipboard(selection: Selection, boundaryRoot?: Element | null): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < selection.rangeCount; i++) {
    fragment.appendChild(cloneRangeWithContext(selection.getRangeAt(i), boundaryRoot));
  }
  return fragment;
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
      const src = resolveExternalURL(node.getAttribute("src") ?? "");
      plain += alt;
      html += formatImgTag(src, alt);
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

function extractPreCodeText(pre: Element): string {
  const clone = pre.cloneNode(true) as Element;
  clone.querySelectorAll("[data-code-block-header], button").forEach((el) => el.remove());
  const code = clone.querySelector("code");
  return ((code ?? clone).textContent ?? "").replace(/\n$/, "");
}

function orderedListItemMarker(parent: ParentNode, child: Element): string {
  if (!(parent instanceof Element) || parent.tagName.toUpperCase() !== "OL" || child.tagName.toUpperCase() !== "LI") return "";
  const index = Array.from(parent.children)
    .filter((item) => item.tagName.toUpperCase() === "LI")
    .indexOf(child);
  return `${orderedListStart(parent) + index}. `;
}

function collectDOMBlock(child: Element, out: ClipboardLine[]): void {
  const tag = child.tagName.toUpperCase();
  if (tag === "HR") {
    out.push({ plain: "---", html: "---" });
    return;
  }
  if (tag === "PRE") {
    const raw = extractPreCodeText(child);
    out.push({ plain: raw, html: `<code>${escapeHTML(raw).replace(/\n/g, "<br>")}</code>` });
    return;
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
    return;
  }
  if (isIntentionalBlankParagraph(child)) {
    out.push({ plain: "", html: "" });
    return;
  }
  if (hasBlockElementChild(child)) {
    collectDOMLines(child, out);
    return;
  }
  if (child.childNodes.length === 0) {
    return;
  }
  const line = serializeInlineDOM(child.childNodes);
  if (line.plain !== "" || line.html !== "" || child.querySelector("br, img")) {
    out.push(line);
  }
}

function collectDOMLines(parent: ParentNode, out: ClipboardLine[]): void {
  let inlineBuffer: ChildNode[] = [];
  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const hasSignificantNode = inlineBuffer.some(
      (n) =>
        (n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").replace(/[\r\n]+/g, "") !== "") ||
        (n instanceof Element && (n.tagName.toUpperCase() === "BR" || n.tagName.toUpperCase() === "IMG" || (n.textContent ?? "") !== "")),
    );
    if (hasSignificantNode) {
      const line = serializeInlineDOM(inlineBuffer);
      if (
        line.plain.trim() !== "" ||
        line.html.includes("<img ") ||
        inlineBuffer.some((n) => n instanceof Element && n.tagName.toUpperCase() === "BR")
      ) {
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
    const marker = orderedListItemMarker(parent, child);
    const firstLine = out.length;
    collectDOMBlock(child, out);
    if (marker && out.length > firstLine) prefixListMarker(out, firstLine, marker);
  }
  flushInline();
}

function buildInternalHTMLFromMemoContent(fragment: DocumentFragment): string {
  const doc = document.implementation.createHTMLDocument("");
  const root = doc.createElement("div");
  root.appendChild(doc.importNode(fragment, true));

  root.querySelectorAll(".memo-details-footer, .memo-details-toggle, [data-code-block-header]").forEach((el) => el.remove());

  // Strip syntax-highlight wrapper divs and toolbar buttons from <pre> blocks so only <pre><code> remains.
  root.querySelectorAll("pre").forEach((pre) => {
    pre.querySelectorAll("button").forEach((btn) => btn.remove());
    const code = pre.querySelector("code");
    if (code) {
      const cleanCode = doc.createElement("code");
      const langClass = Array.from(code.classList).find((cls) => cls.startsWith("language-") && cls !== "language-");
      if (langClass) cleanCode.className = langClass;
      cleanCode.textContent = code.textContent ?? "";
      pre.removeAttribute("class");
      pre.replaceChildren(cleanCode);
    }
  });

  // Restore intentional empty paragraphs (<p>\u00a0</p>) as empty <p></p> for TipTap.
  root.querySelectorAll("p").forEach((p) => {
    if (isIntentionalBlankParagraph(p)) {
      p.textContent = "";
    }
  });

  // Convert read-only task list items into TipTap's taskItem HTML structure.
  root.querySelectorAll("li.task-list-item").forEach((li) => {
    const checked = isTaskElementChecked(li);
    li.querySelectorAll('[data-slot="checkbox"], input[type="checkbox"]').forEach((el) => el.remove());
    li.removeAttribute("data-task-checked");

    const wrapper = Array.from(li.children).find((c) => c.tagName === "DIV" && !c.hasAttribute("data-details-body"));
    if (wrapper) {
      while (wrapper.firstChild) {
        li.insertBefore(wrapper.firstChild, wrapper);
      }
      wrapper.remove();
    }
    stripLeadingSingleSpaceInFirstText(li);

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

  // Wrap any remaining bare top-level <li> elements if a synthetic fragment omitted their parent list.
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

function pruneClosedDetailsForExternalCopy(root: ParentNode): void {
  root.querySelectorAll("details:not([open])").forEach((details) => {
    for (const child of Array.from(details.children)) {
      if (child.tagName.toUpperCase() !== "SUMMARY") {
        child.remove();
      }
    }
  });
}

/**
 * Serialize a read-only MemoContent DOM selection fragment so external pastes use single
 * line breaks, omit hidden closed-details bodies & code headers, keep `<img>` tags, and strip
 * task checkboxes, while internal pastes back into MemoEditor retain rich structure.
 */
export function serializeDOMSelectionForClipboard(fragment: DocumentFragment, inTaskItem = false): SerializedClipboardPayload | null {
  const doc = document.implementation.createHTMLDocument("");
  const root = doc.createElement("div");
  root.appendChild(doc.importNode(fragment, true));

  const hadCheckbox = Boolean(root.querySelector('[data-slot="checkbox"], input[type="checkbox"]'));
  pruneClosedDetailsForExternalCopy(root);
  root
    .querySelectorAll(
      '[data-slot="checkbox"], input[type="checkbox"], .memo-details-footer, .memo-details-toggle, [data-code-block-header]',
    )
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

function serializeProseMirrorMediaNode(node: ProseMirrorNode): ClipboardLine {
  const rawSrc = String(node.attrs?.src ?? "");
  const src = resolveExternalURL(rawSrc);
  const title = String(node.attrs?.title ?? "");
  const alt = String(node.attrs?.alt ?? "");
  const mime = title.startsWith(FILE_TITLE) ? title.slice(FILE_TITLE.length) : "image/";

  if (title !== REFERENCE_TITLE && mime.startsWith("image/")) {
    return {
      plain: alt,
      html: formatImgTag(src, alt),
    };
  }
  const label = alt || rawSrc;
  return {
    plain: label,
    html: src ? `<a href="${escapeHTML(src)}">${escapeHTML(label)}</a>` : escapeHTML(label),
  };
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
      const media = serializeProseMirrorMediaNode(node);
      plain += media.plain;
      html += media.html;
    } else if (node.isInline) {
      const inner = serializeProseMirrorInline(node.content);
      plain += inner.plain;
      html += inner.html;
    }
  });
  return { plain, html };
}

function serializePreservedNodeForExternal(node: ProseMirrorNode, liveDOM: globalThis.Node | null): ClipboardLine[] {
  const raw = String(node.attrs?.raw ?? "").replace(/\n$/, "");
  // If preserved content renders closed <details> blocks in the editor, keep only their visible summary.
  if (liveDOM instanceof HTMLElement && liveDOM.querySelector("details:not([open])")) {
    const doc = document.implementation.createHTMLDocument("");
    const clone = doc.createElement("div");
    clone.appendChild(doc.importNode(liveDOM, true));
    pruneClosedDetailsForExternalCopy(clone);
    clone.querySelectorAll(".memo-details-footer, .memo-details-toggle, [data-code-block-header]").forEach((el) => el.remove());
    const lines: ClipboardLine[] = [];
    collectDOMLines(clone, lines);
    if (lines.length > 0) return lines;
  }
  if (!raw) return [];
  return [{ plain: raw, html: escapeHTML(raw).replace(/\n/g, "<br>") }];
}

function resolveOrderedListStart(node: ProseMirrorNode, overrides?: ReadonlyMap<ProseMirrorNode, number | null>): number | undefined {
  if (overrides?.has(node)) return overrides.get(node) ?? undefined;
  const start = Number(node.attrs?.start ?? 1);
  return Number.isFinite(start) ? start : 1;
}

function collectProseMirrorLines(
  fragment: Fragment,
  out: ClipboardLine[],
  options: {
    parentType?: string;
    trimLeadingBoundaryEmpty?: boolean;
    trimTrailingBoundaryEmpty?: boolean;
    collapsedDetailsNodes?: ReadonlySet<ProseMirrorNode>;
    collapsedDetailsIndices?: ReadonlySet<number>;
    detailsCounter?: { index: number };
    preservedNodeDOMs?: ReadonlyMap<ProseMirrorNode, globalThis.Node | null>;
    /** Start number overrides for ordered lists cut by the selection; `null` disables numbering. */
    orderedListStarts?: ReadonlyMap<ProseMirrorNode, number | null>;
    /** Number of the first item when `fragment` holds the items of an ordered list. */
    orderedStart?: number;
  } = {},
): void {
  const count = fragment.childCount;
  const detailsCounter = options.detailsCounter ?? { index: 0 };
  fragment.forEach((node: ProseMirrorNode, _offset: number, index: number) => {
    const isBoundaryStart = index === 0 && Boolean(options.trimLeadingBoundaryEmpty);
    const isBoundaryEnd = index === count - 1 && Boolean(options.trimTrailingBoundaryEmpty);

    const name = node.type.name;
    if (name === "details") {
      const currentDetailsIdx = detailsCounter.index++;
      if (options.collapsedDetailsNodes?.has(node) || options.collapsedDetailsIndices?.has(currentDetailsIdx)) {
        const summary = node.firstChild;
        if (summary) {
          const line = serializeProseMirrorInline(summary.content);
          out.push(line);
        }
        return;
      }
    }
    if (name === "paragraph" || name === "heading" || name === "detailsSummary") {
      if (node.content.size === 0) {
        if (isBoundaryStart || isBoundaryEnd) return;
        out.push({ plain: "", html: "" });
        return;
      }
      const line = serializeProseMirrorInline(node.content);
      if (name === "paragraph" && (node.textContent ?? "").replace(/\u00a0/g, "") === "" && !line.html.includes("<img ")) {
        out.push({ plain: "", html: "" });
        return;
      }
      out.push(line);
      return;
    }
    if (name === "image") {
      const media = serializeProseMirrorMediaNode(node);
      if (media.plain !== "" || media.html !== "") {
        out.push(media);
      }
      return;
    }
    if (name === "codeBlock") {
      const raw = (node.textContent ?? "").replace(/\n$/, "");
      out.push({ plain: raw, html: `<code>${escapeHTML(raw).replace(/\n/g, "<br>")}</code>` });
      return;
    }
    if (name === "preservedContent") {
      out.push(...serializePreservedNodeForExternal(node, options.preservedNodeDOMs?.get(node) ?? null));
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
        collectProseMirrorLines(cell.content, cellLines, {
          parentType: cell.type.name,
          collapsedDetailsNodes: options.collapsedDetailsNodes,
          preservedNodeDOMs: options.preservedNodeDOMs,
        });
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
      const marker = name === "listItem" && options.orderedStart !== undefined ? `${options.orderedStart + index}. ` : "";
      const firstLine = out.length;
      collectProseMirrorLines(node.content, out, {
        parentType: name,
        trimLeadingBoundaryEmpty: isBoundaryStart,
        trimTrailingBoundaryEmpty: isBoundaryEnd,
        collapsedDetailsNodes: options.collapsedDetailsNodes,
        collapsedDetailsIndices: options.collapsedDetailsIndices,
        detailsCounter,
        preservedNodeDOMs: options.preservedNodeDOMs,
        orderedListStarts: options.orderedListStarts,
        orderedStart: name === "orderedList" ? resolveOrderedListStart(node, options.orderedListStarts) : undefined,
      });
      if (marker && out.length > firstLine) prefixListMarker(out, firstLine, marker);
    }
  });

  if (count > 0 && Array.from({ length: count }, (_, i) => fragment.child(i)).every((n) => n.isInline || n.isText)) {
    const inline = serializeProseMirrorInline(fragment);
    if (inline.plain !== "" || inline.html !== "") {
      out.push(inline);
    }
  }
}

/**
 * Serialize the current ProseMirror selection for copy/cut so external pastes use single
 * line breaks, keep `<img>` tags & preserved formulas, and omit closed-details bodies and
 * task checkboxes, while internal pastes retain exact ProseMirror slices.
 */
export function serializeEditorSelectionForClipboard(view: EditorView): SerializedClipboardPayload | null {
  const { selection, doc } = view.state;
  if (selection.empty) return null;

  const collapsedDetailsNodes = new Set<ProseMirrorNode>();
  const collapsedDetailsIndices = new Set<number>();
  const preservedNodeDOMs = new Map<ProseMirrorNode, globalThis.Node | null>();
  let detailsIdx = 0;
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name === "details") {
      const currentIdx = detailsIdx++;
      const dom = view.nodeDOM(pos);
      if (dom instanceof HTMLElement && dom.dataset.expanded === "false") {
        collapsedDetailsNodes.add(node);
        collapsedDetailsIndices.add(currentIdx);
      }
    } else if (node.type.name === "preservedContent") {
      preservedNodeDOMs.set(node, view.nodeDOM(pos));
    }
  });

  const slice = selection.content();
  const { $from, $to } = selection;
  const trimLeadingBoundaryEmpty = slice.openStart > 0 && $from.parent.content.size > 0 && $from.parentOffset === $from.parent.content.size;
  const trimTrailingBoundaryEmpty = slice.openEnd > 0 && $to.parent.content.size > 0 && $to.parentOffset === 0;

  // Ordered lists on the slice's open left edge keep their original `start`; shift it to the first
  // selected item. Lists that fully contain the selection inside a single item stay unnumbered.
  const baseDepth = $from.depth - slice.openStart;
  const sharedDepth = $from.sharedDepth(selection.to);
  const orderedListStarts = new Map<ProseMirrorNode, number | null>();
  let edge: ProseMirrorNode | null = slice.content.firstChild;
  for (let depth = baseDepth + 1; edge && depth <= $from.depth; depth++) {
    if (edge.type.name === "orderedList") {
      orderedListStarts.set(edge, depth < sharedDepth ? null : Number($from.node(depth).attrs.start ?? 1) + $from.index(depth));
    }
    edge = edge.firstChild;
  }
  const baseNode = $from.node(baseDepth);
  const orderedStart =
    baseNode.type.name === "orderedList" && baseDepth === sharedDepth
      ? Number(baseNode.attrs.start ?? 1) + $from.index(baseDepth)
      : undefined;

  const lines: ClipboardLine[] = [];
  collectProseMirrorLines(slice.content, lines, {
    trimLeadingBoundaryEmpty,
    trimTrailingBoundaryEmpty,
    collapsedDetailsNodes,
    collapsedDetailsIndices,
    preservedNodeDOMs,
    orderedListStarts,
    orderedStart,
  });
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
