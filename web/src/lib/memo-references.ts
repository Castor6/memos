import type { Image, Nodes } from "mdast";
import { REFERENCE_TITLE } from "@/lib/inline-media";
import { parseMarkdown } from "@/lib/memo-image-grid";

/** Only reference cards count. Ignore ordinary links, code and IDs that merely share a prefix. */
export function referenceCards(content: string): Map<string, Image[]> {
  const cards = new Map<string, Image[]>();
  if (!content.includes(REFERENCE_TITLE)) return cards;
  const visit = (node: Nodes) => {
    if (node.type === "image" && node.title === REFERENCE_TITLE && node.url.startsWith("/memos/")) {
      const name = node.url.slice(1);
      const group = cards.get(name);
      if (group) group.push(node);
      else cards.set(name, [node]);
    }
    if ("children" in node) node.children.forEach(visit);
  };
  visit(parseMarkdown(content));
  return cards;
}
