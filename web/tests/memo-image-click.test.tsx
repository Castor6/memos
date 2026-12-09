vi.mock("@/contexts/InstanceContext", () => ({
  useInstance: () => ({ memoRelatedSetting: { enableDoubleClickEdit: true } }),
}));

import { fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMemoHandlers } from "@/components/MemoView/hooks/useMemoHandlers";
import type { PreviewMediaItem } from "@/utils/media-item";

afterEach(() => window.getSelection()?.removeAllRanges());

function renderImage(getPreviewImages?: () => PreviewMediaItem[]) {
  const openPreview = vi.fn();
  const { result } = renderHook(() => useMemoHandlers({ readonly: false, openEditor: vi.fn(), openPreview, getPreviewImages }));
  const { container } = render(
    <div data-memo-content onMouseUp={result.current.handleMemoContentClick}>
      <p>说明文字</p>
      <a href="https://example.com">
        <img src="https://example.com/link.png" alt="链接图" />
      </a>
      <img src="https://example.com/a.png" alt="示意图" />
      <img src="https://example.com/b.png" alt="第二张" />
      <img src="https://example.com/a.png" alt="重复图" />
    </div>,
  );
  const images = container.querySelectorAll("img");
  return {
    openPreview,
    linkedImage: images[0],
    image: images[1],
    secondImage: images[2],
    duplicateImage: images[3],
    text: container.querySelector("p")!,
    wrapper: container.querySelector("[data-memo-content]")!,
  };
}

describe("memo content image click", () => {
  it("opens the memo image gallery at the clicked image index and skips linked images", () => {
    const { openPreview, secondImage } = renderImage();
    fireEvent.mouseUp(secondImage, { button: 0 });
    expect(openPreview).toHaveBeenCalledWith(
      [
        expect.objectContaining({ sourceUrl: "https://example.com/a.png", filename: "示意图" }),
        expect.objectContaining({ sourceUrl: "https://example.com/b.png", filename: "第二张" }),
        expect.objectContaining({ sourceUrl: "https://example.com/a.png", filename: "重复图" }),
      ],
      1,
    );
  });

  it("opens at the exact occurrence when the same image URL repeats in a memo", () => {
    const { openPreview, duplicateImage } = renderImage();
    fireEvent.mouseUp(duplicateImage, { button: 0 });
    expect(openPreview).toHaveBeenCalledWith(expect.any(Array), 2);
  });

  it("includes hidden images returned by getPreviewImages when a memo card is collapsed", () => {
    const fullGallery: PreviewMediaItem[] = [
      { id: "0:a", kind: "image", sourceUrl: "https://example.com/a.png", posterUrl: "https://example.com/a.png", filename: "示意图" },
      { id: "1:b", kind: "image", sourceUrl: "https://example.com/b.png", posterUrl: "https://example.com/b.png", filename: "第二张" },
      { id: "2:a", kind: "image", sourceUrl: "https://example.com/a.png", posterUrl: "https://example.com/a.png", filename: "重复图" },
      { id: "3:c", kind: "image", sourceUrl: "https://example.com/c.png", posterUrl: "https://example.com/c.png", filename: "折叠后图" },
    ];
    const { openPreview, image } = renderImage(() => fullGallery);
    fireEvent.mouseUp(image, { button: 0 });
    expect(openPreview).toHaveBeenCalledWith(fullGallery, 0);
  });

  it("ignores linked images and non-image container clicks", () => {
    const { openPreview, linkedImage, text, wrapper } = renderImage();
    fireEvent.mouseUp(linkedImage, { button: 0 });
    fireEvent.mouseUp(text, { button: 0 });
    fireEvent.mouseUp(wrapper, { button: 0 });
    expect(openPreview).not.toHaveBeenCalled();
  });

  it("ignores right, middle and macOS Ctrl+click releases", () => {
    const { openPreview, image } = renderImage();
    fireEvent.mouseUp(image, { button: 2 });
    fireEvent.mouseUp(image, { button: 1 });
    fireEvent.mouseUp(image, { button: 0, ctrlKey: true });
    expect(openPreview).not.toHaveBeenCalled();
  });

  it("ignores the release that ends a drag selection over the image", () => {
    const { openPreview, image, text } = renderImage();
    const range = document.createRange();
    range.selectNodeContents(text);
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(image, { button: 0 });
    expect(openPreview).not.toHaveBeenCalled();
  });
});
