import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PreviewImageDialog from "@/components/PreviewImageDialog";

vi.mock("@/hooks/useMediaQuery", () => ({
  __esModule: true,
  default: () => false,
}));

describe("<PreviewImageDialog>", () => {
  it("provides a dialog description without accessibility warnings", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    render(
      <PreviewImageDialog
        open
        onOpenChange={vi.fn()}
        items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
      />,
    );

    await waitFor(() => {
      expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("Missing `Description`"));
    });
  });

  it("keeps hook order stable when preview items appear after an empty render", () => {
    const { rerender } = render(<PreviewImageDialog open onOpenChange={vi.fn()} items={[]} />);

    expect(() => {
      rerender(
        <PreviewImageDialog
          open
          onOpenChange={vi.fn()}
          items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
        />,
      );
    }).not.toThrow();

    expect(screen.getByAltText("Preview image 1 of 1")).toBeInTheDocument();
  });

  it("shows zoom controls for image previews", () => {
    render(
      <PreviewImageDialog
        open
        onOpenChange={vi.fn()}
        items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
      />,
    );

    expect(screen.getByRole("button", { name: /zoom in/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /zoom out/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reset zoom/i })).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("toggles image zoom with a single click and closes when clicking beside the image", () => {
    const onOpenChange = vi.fn();
    render(
      <PreviewImageDialog
        open
        onOpenChange={onOpenChange}
        items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
      />,
    );

    const image = screen.getByAltText("Preview image 1 of 1");
    const surface = image.parentElement!;
    image.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 300, width: 200, height: 200 }) as DOMRect;
    expect(image).toHaveStyle({ cursor: "zoom-in" });
    expect(surface.style.cursor).toBe("");
    expect(screen.getByTestId("preview-zoom-surface")).not.toHaveClass("cursor-zoom-in");

    fireEvent.click(surface, { clientX: 200, clientY: 200 });
    expect(image).toHaveStyle({ transform: "translate3d(0px, 0px, 0) scale(2)", cursor: "grab" });
    expect(screen.getByText("200%")).toBeInTheDocument();
    fireEvent.click(surface, { clientX: 200, clientY: 200 });
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.click(surface, { clientX: 20, clientY: 20 });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("does not zoom or close after dragging with the mouse", () => {
    const onOpenChange = vi.fn();
    render(
      <PreviewImageDialog
        open
        onOpenChange={onOpenChange}
        items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
      />,
    );

    const image = screen.getByAltText("Preview image 1 of 1");
    const surface = image.parentElement!;
    image.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 300, width: 200, height: 200 }) as DOMRect;
    surface.setPointerCapture = vi.fn();
    surface.hasPointerCapture = () => false;
    const mouse = (x: number) => ({ pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: 200 });
    fireEvent.pointerDown(surface, mouse(200));
    fireEvent.pointerMove(surface, mouse(260));
    fireEvent.pointerUp(surface, mouse(260));
    fireEvent.click(surface, { clientX: 260, clientY: 200 });
    fireEvent.pointerDown(surface, mouse(20));
    fireEvent.pointerMove(surface, mouse(80));
    fireEvent.pointerUp(surface, mouse(80));
    fireEvent.click(surface, { clientX: 80, clientY: 200 });

    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("fits the image inside the padded surface on a themed frosted backdrop", () => {
    render(
      <PreviewImageDialog
        open
        onOpenChange={vi.fn()}
        items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
      />,
    );

    const image = screen.getByAltText("Preview image 1 of 1");
    expect(image).toHaveClass("max-h-full", "max-w-full");
    expect(image.className).not.toMatch(/100vh/);
    const popup = screen.getByRole("dialog");
    expect(popup).toHaveClass("bg-background/80", "backdrop-blur-xl", "!p-0");
    expect(popup.className).not.toMatch(/bg-black/);
  });

  it("zooms image previews with the wheel", () => {
    render(
      <PreviewImageDialog
        open
        onOpenChange={vi.fn()}
        items={[{ id: "image-1", kind: "image", sourceUrl: "/image.jpg", posterUrl: "/image.jpg", filename: "image.jpg" }]}
      />,
    );

    fireEvent.wheel(screen.getByTestId("preview-zoom-surface"), { deltaY: -100 });

    expect(screen.getByText("120%")).toBeInTheDocument();
  });

  it("does not show zoom controls for video previews", () => {
    render(
      <PreviewImageDialog
        open
        onOpenChange={vi.fn()}
        items={[{ id: "video-1", kind: "video", sourceUrl: "/video.mp4", posterUrl: "/poster.jpg", filename: "video.mp4" }]}
      />,
    );

    expect(screen.queryByRole("button", { name: /zoom in/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /zoom out/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /reset zoom/i })).not.toBeInTheDocument();
  });

  it("keeps previous and next controls available for mobile image galleries", () => {
    render(
      <PreviewImageDialog
        open
        onOpenChange={vi.fn()}
        items={[
          { id: "image-1", kind: "image", sourceUrl: "/image-1.jpg", posterUrl: "/image-1.jpg", filename: "image-1.jpg" },
          { id: "image-2", kind: "image", sourceUrl: "/image-2.jpg", posterUrl: "/image-2.jpg", filename: "image-2.jpg" },
        ]}
      />,
    );

    const prevButton = screen.getByRole("button", { name: /previous item/i });
    const nextButton = screen.getByRole("button", { name: /next item/i });
    expect(prevButton).toBeInTheDocument();
    expect(nextButton).toBeInTheDocument();
    expect(prevButton).toHaveClass("disabled:pointer-events-auto");
  });

  it("keeps arrow keys working after focusing a button inside the dialog and does not close when clicking disabled boundary arrows", () => {
    const onOpenChange = vi.fn();
    render(
      <PreviewImageDialog
        open
        onOpenChange={onOpenChange}
        items={[
          { id: "image-1", kind: "image", sourceUrl: "/image-1.jpg", posterUrl: "/image-1.jpg", filename: "image-1.jpg" },
          { id: "image-2", kind: "image", sourceUrl: "/image-2.jpg", posterUrl: "/image-2.jpg", filename: "image-2.jpg" },
          { id: "image-3", kind: "image", sourceUrl: "/image-3.jpg", posterUrl: "/image-3.jpg", filename: "image-3.jpg" },
        ]}
      />,
    );

    const prevButton = screen.getByRole("button", { name: /previous item/i });
    const nextButton = screen.getByRole("button", { name: /next item/i });
    expect(prevButton).toBeDisabled();
    fireEvent.click(prevButton.parentElement!);
    expect(onOpenChange).not.toHaveBeenCalled();

    nextButton.focus();
    fireEvent.click(nextButton);
    expect(screen.getByAltText("Preview image 2 of 3")).toBeInTheDocument();

    // Base UI DialogPopup stops bubbling ArrowRight; capture-phase listener must still advance.
    fireEvent.keyDown(nextButton, { key: "ArrowRight" });
    expect(screen.getByAltText("Preview image 3 of 3")).toBeInTheDocument();
    expect(nextButton).toBeDisabled();

    fireEvent.click(nextButton.parentElement!);
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.keyDown(nextButton, { key: "ArrowLeft" });
    expect(screen.getByAltText("Preview image 2 of 3")).toBeInTheDocument();
  });
});

describe("image pointer gestures", () => {
  const setup = () => {
    const view = render(<PreviewImageDialog open onOpenChange={vi.fn()} items={[
      { id: "one", kind: "image", sourceUrl: "/one.png", posterUrl: "/one.png", filename: "one" },
      { id: "two", kind: "image", sourceUrl: "/two.png", posterUrl: "/two.png", filename: "two" },
    ]} />);
    const image = screen.getByAltText("Preview image 1 of 2");
    const surface = image.parentElement!;
    for (const el of [image, surface]) {
      Object.defineProperty(el, "clientWidth", { configurable: true, value: 300 });
      Object.defineProperty(el, "clientHeight", { configurable: true, value: 300 });
    }
    surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 300 } as DOMRect);
    surface.setPointerCapture = vi.fn();
    surface.hasPointerCapture = () => false;
    const pointer = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: "touch", clientX: x, clientY: y });
    return { ...view, image, surface, pointer };
  };
  it("pinches around the midpoint and continues with one-finger panning without jumping", () => {
    const { image, surface, pointer } = setup();
    fireEvent.pointerDown(surface, pointer(1, 100, 150));
    fireEvent.pointerDown(surface, pointer(2, 200, 150));
    fireEvent.pointerMove(surface, pointer(1, 50, 150));
    fireEvent.pointerMove(surface, pointer(2, 250, 150));
    expect(screen.getByText("200%")).toBeInTheDocument();
    fireEvent.pointerUp(surface, pointer(2, 250, 150));
    fireEvent.pointerMove(surface, pointer(1, 100, 150));
    expect(image).toHaveStyle({ transform: "translate3d(50px, 0px, 0) scale(2)" });
    fireEvent.pointerMove(surface, pointer(1, 1000, 150));
    expect(image).toHaveStyle({ transform: "translate3d(150px, 0px, 0) scale(2)" });
  });
  it("supports double tap, caps pinch zoom, and resets when switching images", () => {
    const { surface, pointer } = setup();
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(surface, pointer(1, 150, 150));
      fireEvent.pointerUp(surface, pointer(1, 150, 150));
    }
    expect(screen.getByText("200%")).toBeInTheDocument();
    fireEvent.pointerDown(surface, pointer(1, 100, 150));
    fireEvent.pointerDown(surface, pointer(2, 200, 150));
    fireEvent.pointerMove(surface, pointer(2, 1200, 150));
    expect(screen.getByText("400%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next item" }));
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(screen.getByAltText("Preview image 2 of 2")).toHaveStyle({ transform: "translate3d(0px, 0px, 0) scale(1)" });
  });
  it("ends a cancelled gesture so later moves do not drag the image", () => {
    const { image, surface, pointer } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.pointerDown(surface, pointer(1, 150, 150));
    fireEvent.pointerCancel(surface, pointer(1, 150, 150));
    fireEvent.pointerMove(surface, pointer(1, 190, 150));
    expect(image).toHaveStyle({ transform: "translate3d(0px, 0px, 0) scale(1.2)" });
  });

  it("switches images with horizontal touch swipes at 100% zoom and stops at the ends", () => {
    const { surface, pointer } = setup();
    // Swipe right on first image: stops at the beginning instead of looping.
    fireEvent.pointerDown(surface, pointer(1, 120, 150));
    fireEvent.pointerMove(surface, pointer(1, 220, 150));
    fireEvent.pointerUp(surface, pointer(1, 220, 150));
    expect(screen.getByAltText("Preview image 1 of 2")).toBeInTheDocument();

    // Swipe left to advance to image 2.
    fireEvent.pointerDown(surface, pointer(1, 220, 150));
    fireEvent.pointerMove(surface, pointer(1, 130, 152));
    fireEvent.pointerUp(surface, pointer(1, 130, 152));
    expect(screen.getByAltText("Preview image 2 of 2")).toBeInTheDocument();

    // Swipe left on last image: stops at the end instead of looping.
    fireEvent.pointerDown(surface, pointer(1, 220, 150));
    fireEvent.pointerMove(surface, pointer(1, 120, 150));
    fireEvent.pointerUp(surface, pointer(1, 120, 150));
    expect(screen.getByAltText("Preview image 2 of 2")).toBeInTheDocument();

    // Swipe right to return to image 1.
    fireEvent.pointerDown(surface, pointer(1, 100, 150));
    fireEvent.pointerMove(surface, pointer(1, 190, 148));
    fireEvent.pointerUp(surface, pointer(1, 190, 148));
    expect(screen.getByAltText("Preview image 1 of 2")).toBeInTheDocument();
  });

  it("pans instead of swiping to another image when zoomed in", () => {
    const { surface, pointer } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.pointerDown(surface, pointer(1, 220, 150));
    fireEvent.pointerMove(surface, pointer(1, 120, 150));
    fireEvent.pointerUp(surface, pointer(1, 120, 150));
    expect(screen.getByAltText("Preview image 1 of 2")).toBeInTheDocument();
  });

  it("ignores mostly vertical or short touch drags", () => {
    const { surface, pointer } = setup();
    fireEvent.pointerDown(surface, pointer(1, 150, 100));
    fireEvent.pointerMove(surface, pointer(1, 120, 220));
    fireEvent.pointerUp(surface, pointer(1, 120, 220));
    expect(screen.getByAltText("Preview image 1 of 2")).toBeInTheDocument();
  });
});
