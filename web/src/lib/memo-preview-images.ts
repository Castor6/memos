import type { Definition, Nodes, Root } from "mdast";
import { memoUrlTransform } from "@/components/MemoContent/constants";
import { FILE_TITLE, safeMediaURL } from "@/lib/inline-media";
import { isGridImage, parseMarkdown } from "@/lib/memo-image-grid";
import type { Attachment } from "@/types/proto/api/v1/attachment_service_pb";
import { getAttachmentThumbnailUrl, getAttachmentUrl } from "@/utils/attachment";
import { resolveInlineAttachmentUrl } from "@/utils/inline-attachment";
import type { PreviewMediaItem } from "@/utils/media-item";

interface RawImageEntry {
  sourceUrl: string;
  posterUrl: string;
  filename: string;
}

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;
const LINK_TAG_RE = /<(\/?)a(?:\s[^<>]*)?(\/?)>/gi;

/** Match rehype-sanitize's `protocols.src: ["https"]` allowlist (relative URLs and https:). */
function isAllowedSanitizedSrc(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  const slashIndex = trimmed.search(/[/?#]/);
  const schemePart = slashIndex >= 0 ? trimmed.slice(0, slashIndex) : trimmed;
  const match = SCHEME_RE.exec(schemePart);
  if (!match) return true;
  return match[1].toLowerCase() === "https";
}

function attachmentPath(attachment: Attachment): string {
  return `/file/${attachment.name}/${encodeURIComponent(attachment.filename)}`;
}

export function findMemoAttachment(src: string, attachments: readonly Attachment[], origin: string): Attachment | undefined {
  if (!src || !attachments.length) return undefined;
  try {
    const url = new URL(src, origin);
    if (url.origin !== origin) {
      return attachments.find((item) => item.externalLink === src || getAttachmentUrl(item) === src);
    }
    return attachments.find(
      (item) =>
        url.pathname === attachmentPath(item) || url.pathname === `/file/${item.name}/${item.filename}` || getAttachmentUrl(item) === src,
    );
  } catch {
    return undefined;
  }
}

function normalizeUrlForMatch(url: string, origin: string): string {
  try {
    return new URL(url, origin).href;
  } catch {
    return url;
  }
}

function buildEntry(
  rawUrl: string,
  title: string | null | undefined,
  alt: string | null | undefined,
  attachments: readonly Attachment[],
  origin: string,
): RawImageEntry | null {
  if (title?.startsWith("memos:") && !title.startsWith(`${FILE_TITLE}image/`)) {
    return null;
  }
  const transformed = memoUrlTransform(rawUrl.trim());
  if (!transformed || !isAllowedSanitizedSrc(transformed)) {
    return null;
  }
  const resolved = resolveInlineAttachmentUrl(transformed, attachments, origin);
  const sourceUrl = title?.startsWith("memos:") ? safeMediaURL(resolved) : resolved;
  if (!sourceUrl) {
    return null;
  }
  const attachment = findMemoAttachment(transformed, attachments, origin) ?? findMemoAttachment(sourceUrl, attachments, origin);
  return {
    sourceUrl,
    posterUrl: attachment ? getAttachmentThumbnailUrl(attachment) : sourceUrl,
    filename: alt?.trim() || attachment?.filename || "Image",
  };
}

function updateHtmlLinkDepth(html: string, initialDepth: number): number {
  let depth = initialDepth;
  for (const match of html.matchAll(LINK_TAG_RE)) {
    const isClosing = match[1] === "/";
    const isSelfClosing = match[2] === "/";
    if (isClosing) {
      depth = Math.max(0, depth - 1);
    } else if (!isSelfClosing) {
      depth += 1;
    }
  }
  return depth;
}

function extractHtmlImages(html: string, openLinkDepth: number, attachments: readonly Attachment[], origin: string): RawImageEntry[] {
  if (!/<img\b/i.test(html) || typeof DOMParser === "undefined") {
    return [];
  }
  const wrapped = openLinkDepth > 0 ? `${"<a>".repeat(openLinkDepth)}${html}` : html;
  const doc = new DOMParser().parseFromString(wrapped, "text/html");
  const entries: RawImageEntry[] = [];
  for (const img of Array.from(doc.body.querySelectorAll("img"))) {
    if (img.closest("a")) continue;
    const rawSrc = img.getAttribute("src");
    if (!rawSrc) continue;
    const entry = buildEntry(rawSrc, img.getAttribute("title"), img.getAttribute("alt"), attachments, origin);
    if (entry) entries.push(entry);
  }
  return entries;
}

function collectDefinitions(tree: Root): Map<string, Definition> {
  const definitions = new Map<string, Definition>();
  const visit = (node: Nodes) => {
    if (node.type === "definition") {
      const key = node.identifier.toLowerCase();
      if (!definitions.has(key)) {
        definitions.set(key, node);
      }
      return;
    }
    if ("children" in node) {
      for (const child of node.children) visit(child);
    }
  };
  visit(tree);
  return definitions;
}

function toPreviewItems(entries: RawImageEntry[]): PreviewMediaItem[] {
  return entries.map((entry, index) => ({
    id: `${index}:${entry.sourceUrl}`,
    kind: "image" as const,
    sourceUrl: entry.sourceUrl,
    posterUrl: entry.posterUrl,
    filename: entry.filename,
  }));
}

/**
 * Collect all previewable images from a memo's full markdown in rendered order,
 * including images inside `<details>` blocks and beyond collapsed card truncation.
 * Images wrapped in links and non-image `memos:` media are excluded.
 */
export function collectMemoPreviewImages(
  content: string,
  attachments: readonly Attachment[] = [],
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost",
): PreviewMediaItem[] {
  if (!content || (!content.includes("![") && !/<img\b/i.test(content))) return [];
  const tree = parseMarkdown(content);
  const definitions = collectDefinitions(tree);
  const mainEntries: RawImageEntry[] = [];
  const footnoteEntries: RawImageEntry[] = [];

  const walk = (node: Nodes, target: RawImageEntry[], linkState: { htmlDepth: number }) => {
    if (node.type === "link" || node.type === "linkReference") return;

    if (node.type === "footnoteDefinition") {
      const footnoteState = { htmlDepth: 0 };
      for (const child of node.children) {
        walk(child, footnoteEntries, footnoteState);
      }
      return;
    }

    if (node.type === "image") {
      if (linkState.htmlDepth > 0 || !isGridImage(node)) return;
      const entry = buildEntry(node.url, node.title, node.alt, attachments, origin);
      if (entry) target.push(entry);
      return;
    }

    if (node.type === "imageReference") {
      if (linkState.htmlDepth > 0) return;
      const def = definitions.get(node.identifier.toLowerCase());
      if (!def) return;
      if (def.title?.startsWith("memos:") && !def.title.startsWith(`${FILE_TITLE}image/`)) return;
      const entry = buildEntry(def.url, def.title, node.alt, attachments, origin);
      if (entry) target.push(entry);
      return;
    }

    if (node.type === "html") {
      const entries = extractHtmlImages(node.value, linkState.htmlDepth, attachments, origin);
      target.push(...entries);
      linkState.htmlDepth = updateHtmlLinkDepth(node.value, linkState.htmlDepth);
      return;
    }

    if ("children" in node) {
      const childState =
        node.type === "paragraph" || node.type === "heading" || node.type === "tableCell" ? { htmlDepth: linkState.htmlDepth } : linkState;
      for (const child of node.children) {
        walk(child, target, childState);
      }
    }
  };

  walk(tree, mainEntries, { htmlDepth: 0 });
  return toPreviewItems([...mainEntries, ...footnoteEntries]);
}

export function getPreviewableImageElements(container: ParentNode | null | undefined): HTMLImageElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll("img")).filter(
    (img): img is HTMLImageElement => !img.closest("a") && Boolean(img.getAttribute("src")?.trim()),
  );
}

/** Collect all currently rendered previewable images inside a DOM container in document order. */
export function collectRenderedPreviewImages(
  container: ParentNode | null | undefined,
  attachments: readonly Attachment[] = [],
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost",
): PreviewMediaItem[] {
  const images = getPreviewableImageElements(container);
  return images.map((img, index) => {
    const rawSrc = img.getAttribute("src") || "";
    const sourceUrl = resolveInlineAttachmentUrl(rawSrc, attachments, origin);
    const attachment = findMemoAttachment(rawSrc, attachments, origin) ?? findMemoAttachment(sourceUrl, attachments, origin);
    return {
      id: `${index}:${sourceUrl}`,
      kind: "image" as const,
      sourceUrl,
      posterUrl: attachment ? getAttachmentThumbnailUrl(attachment) : sourceUrl,
      filename: img.getAttribute("alt")?.trim() || attachment?.filename || "Image",
    };
  });
}

/**
 * Resolve the preview gallery and starting index when clicking an `<img>` element.
 * Uses the pre-collected full memo gallery when available so collapsed cards still expose all images.
 */
export function resolveClickedImagePreview(
  targetImg: HTMLImageElement,
  container: ParentNode | null | undefined,
  memoItems: readonly PreviewMediaItem[] | undefined,
  attachments: readonly Attachment[] = [],
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost",
): { items: PreviewMediaItem[]; index: number } | null {
  const rawSrc = targetImg.getAttribute("src")?.trim();
  if (!rawSrc) return null;

  const clickedUrl = resolveInlineAttachmentUrl(rawSrc, attachments, origin);
  const normalizedClicked = normalizeUrlForMatch(clickedUrl, origin);
  const renderedImgs = getPreviewableImageElements(container);
  const domIndex = renderedImgs.indexOf(targetImg);

  if (memoItems && memoItems.length > 0) {
    if (domIndex >= 0 && domIndex < memoItems.length) {
      const candidate = memoItems[domIndex];
      if (candidate.kind === "image" && normalizeUrlForMatch(candidate.sourceUrl, origin) === normalizedClicked) {
        return { items: [...memoItems], index: domIndex };
      }
    }

    let occurrenceBefore = 0;
    if (domIndex > 0) {
      for (let i = 0; i < domIndex; i++) {
        const prevSrc = renderedImgs[i].getAttribute("src") || "";
        const prevUrl = resolveInlineAttachmentUrl(prevSrc, attachments, origin);
        if (normalizeUrlForMatch(prevUrl, origin) === normalizedClicked) {
          occurrenceBefore += 1;
        }
      }
    }

    let seen = 0;
    let firstMatch = -1;
    for (let i = 0; i < memoItems.length; i++) {
      const item = memoItems[i];
      if (item.kind !== "image") continue;
      if (normalizeUrlForMatch(item.sourceUrl, origin) !== normalizedClicked) continue;
      if (firstMatch < 0) firstMatch = i;
      if (seen === occurrenceBefore) {
        return { items: [...memoItems], index: i };
      }
      seen += 1;
    }

    if (firstMatch >= 0) {
      return { items: [...memoItems], index: firstMatch };
    }
  }

  const renderedItems = collectRenderedPreviewImages(container, attachments, origin);
  if (domIndex >= 0 && domIndex < renderedItems.length) {
    return { items: renderedItems, index: domIndex };
  }

  const attachment = findMemoAttachment(rawSrc, attachments, origin) ?? findMemoAttachment(clickedUrl, attachments, origin);
  return {
    items: [
      {
        id: `0:${clickedUrl}`,
        kind: "image",
        sourceUrl: clickedUrl,
        posterUrl: attachment ? getAttachmentThumbnailUrl(attachment) : clickedUrl,
        filename: targetImg.getAttribute("alt")?.trim() || attachment?.filename || "Image",
      },
    ],
    index: 0,
  };
}
