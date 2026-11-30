vi.mock("@/contexts/InstanceContext", () => ({
  useInstance: () => ({ memoRelatedSetting: { enableDoubleClickEdit: true } }),
}));

import { fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMemoHandlers } from "@/components/MemoView/hooks/useMemoHandlers";

afterEach(() => window.getSelection()?.removeAllRanges());

function renderImage() {
  const openPreview = vi.fn();
  const { result } = renderHook(() => useMemoHandlers({ readonly: false, openEditor: vi.fn(), openPreview }));
  const { container } = render(
    <div onMouseUp={result.current.handleMemoContentClick}>
      <p>说明文字</p>
      <img src="https://example.com/a.png" alt="示意图" />
    </div>,
  );
  return { openPreview, image: container.querySelector("img")!, text: container.querySelector("p")! };
}

describe("memo content image click", () => {
  it("opens the preview on a plain primary click", () => {
    const { openPreview, image } = renderImage();
    fireEvent.mouseUp(image, { button: 0 });
    expect(openPreview).toHaveBeenCalledWith("https://example.com/a.png");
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
