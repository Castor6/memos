import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import { collectMemoPreviewImages, resolveClickedImagePreview } from "@/lib/memo-preview-images";
import { AttachmentSchema } from "@/types/proto/api/v1/attachment_service_pb";

const origin = "https://memos.example.com";

const photo = create(AttachmentSchema, {
  name: "attachments/p1",
  filename: "photo.png",
  type: "image/png",
});

const externalPhoto = create(AttachmentSchema, {
  name: "attachments/p2",
  filename: "s3-shot.jpg",
  type: "image/jpeg",
  externalLink: "https://cdn.example.com/s3-shot.jpg?sig=abc",
});

describe("collectMemoPreviewImages", () => {
  it("collects inline, markdown, reference, details and HTML images in rendered order", () => {
    const content = [
      "开头",
      `![上传图](</file/${photo.name}/${photo.filename}> "memos:file:image/png")`,
      "![外链图](https://img.example.com/1.png)",
      "<details>\n<summary>折叠块</summary>\n\n![折叠内图](https://img.example.com/2.png)\n\n</details>",
      `<details><summary>原始HTML</summary><img src="https://img.example.com/3.png" alt="HTML图"></details>`,
      "![引用图][ref-img]",
      "",
      "[ref-img]: https://img.example.com/4.png",
      "[^fn]: ![脚注图](https://img.example.com/5.png)",
    ].join("\n\n");

    const items = collectMemoPreviewImages(content, [photo], origin);
    expect(items.map((item) => item.filename)).toEqual(["上传图", "外链图", "折叠内图", "HTML图", "引用图", "脚注图"]);
    expect(items.map((item) => item.kind === "image" && item.sourceUrl)).toEqual([
      "/file/attachments/p1/photo.png",
      "https://img.example.com/1.png",
      "https://img.example.com/2.png",
      "https://img.example.com/3.png",
      "https://img.example.com/4.png",
      "https://img.example.com/5.png",
    ]);
  });

  it("excludes linked images, non-image memos files, and unsafe URLs", () => {
    const content = [
      "[![链接徽章](https://img.example.com/badge.png)](https://example.com)",
      '<a href="https://example.com"><img src="https://img.example.com/html-link.png" alt="外链"></a>',
      '<a href="https://example.com">![跨节点链接图](https://img.example.com/cross.png)</a>',
      '![视频](</file/attachments/v1/demo.mp4> "memos:file:video/mp4")',
      '![附件](</file/attachments/d1/doc.pdf> "memos:file:application/pdf")',
      '![引用](/memos/123 "memos:reference")',
      "![不安全](javascript:alert(1))",
      "![明文HTTP](http://img.example.com/plain.png)",
      "![合法图](https://img.example.com/ok.png)",
    ].join("\n\n");

    const items = collectMemoPreviewImages(content, [], origin);
    expect(items).toHaveLength(1);
    expect(items[0].filename).toBe("合法图");
  });

  it("resolves authorized attachment URLs, falls back to attachment filename, and gives duplicate URLs unique ids", () => {
    const content = [
      `![](</file/${externalPhoto.name}/${externalPhoto.filename}> "memos:file:image/jpeg")`,
      "![第一张](https://img.example.com/dup.png)",
      "![第二张](https://img.example.com/dup.png)",
    ].join("\n\n");

    const items = collectMemoPreviewImages(content, [externalPhoto], origin);
    expect(items).toHaveLength(3);
    expect(items[0].filename).toBe("s3-shot.jpg");
    expect(items[0].kind === "image" && items[0].sourceUrl).toBe(externalPhoto.externalLink);
    expect(items[1].id).not.toBe(items[2].id);
  });
});

describe("resolveClickedImagePreview", () => {
  it("matches duplicate occurrences and exposes truncated memo images", () => {
    const container = document.createElement("div");
    container.innerHTML = [
      '<a href="https://example.com"><img src="https://img.example.com/dup.png" alt="链接图" /></a>',
      '<img src="https://img.example.com/dup.png" alt="第一张" />',
      '<img src="https://img.example.com/mid.png" alt="中间图" />',
      '<img src="https://img.example.com/dup.png" alt="第二张" />',
    ].join("");
    const imgs = container.querySelectorAll("img");
    const fullItems = collectMemoPreviewImages(
      [
        "[![链接图](https://img.example.com/dup.png)](https://example.com)",
        "![第一张](https://img.example.com/dup.png)",
        "![中间图](https://img.example.com/mid.png)",
        "![第二张](https://img.example.com/dup.png)",
        "![折叠后图](https://img.example.com/tail.png)",
      ].join("\n\n"),
      [],
      origin,
    );

    const resolved = resolveClickedImagePreview(imgs[3], container, fullItems, [], origin);
    expect(resolved?.index).toBe(2);
    expect(resolved?.items).toHaveLength(4);
    expect(resolved?.items[3].filename).toBe("折叠后图");
  });
});
