import { fromMarkdown } from "mdast-util-from-markdown";
import { describe, expect, it } from "vitest";
import { remarkPreview, visibleCharacterCount } from "@/utils/remark-plugins/remark-preview";

describe("preview boundary blank paragraphs", () => {
  it("does not spend the preview budget on leading editor blank paragraphs", () => {
    const source = `${"&nbsp;\n\n".repeat(5)}Visible body`;
    const tree = fromMarkdown(source);
    remarkPreview({ limit: 5 })(tree);

    expect(tree.children).toHaveLength(1);
    expect(tree.children[0]).toMatchObject({ type: "paragraph", children: [{ type: "text", value: "Visib" }] });
    expect(visibleCharacterCount(source)).toBe(12);
  });

  it("does not count trailing blank paragraphs as hidden content requiring expansion", () => {
    const source = `Body\n\n${"&nbsp;\n\n".repeat(5)}`;
    const tree = fromMarkdown(source);
    remarkPreview({ limit: 4 })(tree);

    expect(visibleCharacterCount(source)).toBe(4);
    expect(tree.children).toHaveLength(1);
    expect(tree.children[0]).toMatchObject({ children: [{ value: "Body" }] });
  });

  it("keeps interior blank paragraphs and their character count", () => {
    const source = "First\n\n&nbsp;\n\nSecond";
    const tree = fromMarkdown(source);
    const original = structuredClone(tree);
    remarkPreview({ limit: 100 })(tree);

    expect(tree).toEqual(original);
    expect(visibleCharacterCount(source)).toBe(12);
  });

  it("does not trim root paragraphs enclosed by raw HTML folding boundaries", () => {
    const source = "<details>\n<summary>Fold</summary>\n\n&nbsp;\n\nBody\n\n&nbsp;\n\n</details>";
    const tree = fromMarkdown(source);
    const original = structuredClone(tree);
    remarkPreview({ limit: 100 })(tree);

    expect(tree).toEqual(original);
    // Only the visible summary ("Fold") counts while the collapsed body is excluded.
    expect(visibleCharacterCount(source)).toBe(4);
  });

  it.each([
    "> &nbsp;\n>\n> Body\n>\n> &nbsp;",
    "- &nbsp;\n- Body\n- &nbsp;",
    "```\n\n Body\n\n```",
  ])("keeps nested and code whitespace in %s", (source) => {
    const tree = fromMarkdown(source);
    const original = structuredClone(tree);
    remarkPreview({ limit: 100 })(tree);
    expect(tree).toEqual(original);
    expect(visibleCharacterCount(source)).toBeGreaterThan(4);
  });

  it("preserves semantic blank content at the root boundary", () => {
    const source = "[&nbsp;](https://example.com)\n\n![ ](https://example.com/image.png)\n\nBody";
    const tree = fromMarkdown(source);
    const original = structuredClone(tree);
    remarkPreview({ limit: 100 })(tree);

    expect(tree).toEqual(original);
    expect(visibleCharacterCount(source)).toBe(5);
  });

  it("produces an empty preview and count for an entirely blank document", () => {
    const source = "&nbsp;\n\n&nbsp;\n\n";
    const tree = fromMarkdown(source);
    remarkPreview({ limit: 1 })(tree);

    expect(tree.children).toEqual([]);
    expect(visibleCharacterCount(source)).toBe(0);
  });
});

describe("collapsed details in preview character count", () => {
  it("excludes hidden body of collapsed details and counts only the visible summary", () => {
    const source = [
      "- [ ] 从龙哥评审vibely_cli的CI用lightbox ci规范来做的方向提炼规范skill，复用到monkeyclaw cli 的CI开发",
      "",
      "<details>",
      "<summary>CLI自动构建打包的CI开发规范</summary>",
      "",
      "隐藏正文".repeat(200),
      "",
      "</details>",
    ].join("\n");

    const todoLen = "从龙哥评审vibely_cli的CI用lightbox ci规范来做的方向提炼规范skill，复用到monkeyclaw cli 的CI开发".length;
    const summaryLen = "CLI自动构建打包的CI开发规范".length;
    expect(visibleCharacterCount(source)).toBe(todoLen + summaryLen);
  });

  it("handles single-block HTML details, rich summary tags, entities, nested details, and details open", () => {
    expect(visibleCharacterCount("<details><summary>A &amp; <strong>B</strong></summary>隐藏长正文</details>")).toBe(5);
    expect(
      visibleCharacterCount(
        "<details>\n<summary>外层</summary>\n\n<details>\n<summary>内层</summary>\n\n内层正文\n\n</details>\n\n</details>",
      ),
    ).toBe(2);
    expect(visibleCharacterCount("<details open>\n<summary>展开</summary>\n\n可见正文\n\n</details>")).toBe(6);
    expect(visibleCharacterCount("```html\n<details><summary>A</summary>Body</details>\n```")).toBe(
      "<details><summary>A</summary>Body</details>".length,
    );
  });

  it("does not spend preview budget on collapsed details body and keeps details intact", () => {
    const source = [
      "Intro",
      "",
      "<details>",
      "<summary>Title</summary>",
      "",
      "Hidden body that is way longer than the preview limit",
      "",
      "</details>",
      "",
      "TailText",
    ].join("\n");

    // 5 ("Intro") + 5 ("Title") + 2 ("Ta") = 12, leaving hidden body untouched and closing </details> intact.
    const tree12 = fromMarkdown(source);
    remarkPreview({ limit: 12 })(tree12);
    expect(tree12.children).toHaveLength(5);
    expect(tree12.children[2]).toMatchObject({
      type: "paragraph",
      children: [{ type: "text", value: "Hidden body that is way longer than the preview limit" }],
    });
    expect(tree12.children[3]).toMatchObject({ type: "html", value: "</details>" });
    expect(tree12.children[4]).toMatchObject({ type: "paragraph", children: [{ type: "text", value: "Ta" }] });

    // Budget hits 0 at summary: keeps full closed <details>...</details> and omits TailText.
    const tree10 = fromMarkdown(source);
    remarkPreview({ limit: 10 })(tree10);
    expect(tree10.children).toHaveLength(4);
    expect(tree10.children[3]).toMatchObject({ type: "html", value: "</details>" });

    // Budget hits 0 before <details>: omits <details> and TailText completely.
    const tree4 = fromMarkdown(source);
    remarkPreview({ limit: 4 })(tree4);
    expect(tree4.children).toHaveLength(1);
    expect(tree4.children[0]).toMatchObject({ type: "paragraph", children: [{ type: "text", value: "Intr" }] });
  });
});
