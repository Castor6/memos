import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TagImagePicker } from "@/components/TagImagePicker";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { dragCrop, initialCrop, MAX_ZOOM, MIN_ZOOM, moveCrop } from "@/lib/tag-image-crop";

const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "icon.png", { type: "image/png" });
const url = "data:image/png;base64,iVBORw0KGgo=";
const sample = { width: 800, height: 400, close: vi.fn() };
const decode = vi.fn();
const ctx = { drawImage: vi.fn(), clearRect: vi.fn() };
const onChange = vi.fn();
const onSubmit = vi.fn();
const onDismiss = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("createImageBitmap", decode.mockResolvedValue(sample));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(url);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Picker({ initial }: { initial?: string }) {
  const [image, setImage] = useState(initial);
  const [cropping, setCropping] = useState(false);
  return (
    <Dialog open onOpenChange={onDismiss}>
      <DialogContent>
        <DialogTitle>设置图标</DialogTitle>
        <form onSubmit={onSubmit}>
          <TagImagePicker
            image={image}
            label="风景"
            onCroppingChange={setCropping}
            onChange={(value) => {
              onChange(value);
              setImage(value);
            }}
          />
          <button type="submit" disabled={cropping}>
            保存
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const upload = (file: File) => fireEvent.change(screen.getByLabelText("上传图标图片"), { target: { files: [file] } });
const cropPanel = async () => within(await screen.findByRole("dialog", { name: "裁剪图标" }));
const button = (name: string) => screen.getByRole("button", { name });

it("uses the same transform in the fixed crop area and PNG, resets zoom and retains the full original when cropping again", async () => {
  render(<Picker />);
  upload(png);
  const panel = await cropPanel();
  expect(panel.getByLabelText("裁剪预览")).toHaveProperty("width", 128);
  expect(panel.getByLabelText("裁剪预览")).toHaveProperty("height", 128);
  expect(ctx.drawImage).toHaveBeenCalledWith(sample, -32, 48, 960, 480);
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -64, 0, 256, 128);
  expect(panel.queryByRole("slider")).toBeNull();
  expect(panel.queryByRole("button", { name: /^(放大|缩小)$/ })).toBeNull();
  expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 128, 128);
  const area = panel.getByRole("group");
  fireEvent.wheel(area, { deltaY: -100 });
  expect(ctx.drawImage.mock.lastCall?.[4]).toBeGreaterThan(128);
  fireEvent.wheel(area, { deltaY: 1000 });
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -64, 0, 256, 128);
  fireEvent.keyDown(area, { key: "+" });
  expect(ctx.drawImage.mock.lastCall?.[4]).toBeGreaterThan(128);
  fireEvent.keyDown(area, { key: "-" });
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -64, 0, 256, 128);
  area.setPointerCapture = vi.fn();
  const pointer = { pointerId: 1, button: 0, clientX: 100, clientY: 100 };
  fireEvent.pointerDown(area, pointer);
  fireEvent.pointerMove(area, { ...pointer, clientX: 130, clientY: 115 });
  fireEvent.pointerUp(area, pointer);
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -48, 0, 256, 128);
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(button("确认裁剪"));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(url);
  expect(screen.getByAltText("当前图片图标")).toHaveAttribute("src", url);
  expect(button("保存")).toBeEnabled();
  expect(sample.close).toHaveBeenCalledOnce();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(onDismiss).not.toHaveBeenCalled();
  fireEvent.click(button("重新裁剪"));
  const reopened = await cropPanel();
  expect(decode).toHaveBeenLastCalledWith(png);
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -48, 0, 256, 128);
  fireEvent.wheel(reopened.getByRole("group"), { deltaY: -100 });
  fireEvent.click(button("重置"));
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -64, 0, 256, 128);
  fireEvent.click(button("取消"));
  expect(onChange).toHaveBeenCalledOnce();
  expect(onDismiss).not.toHaveBeenCalled();
});

it("supports pasting, dropping, and dismissing a replacement without closing the outer dialog", async () => {
  render(<Picker initial={url} />);
  fireEvent.paste(button("更换图片"), { clipboardData: { files: [png] } });
  const panel = await cropPanel();
  fireEvent.keyDown(panel.getByRole("group"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "裁剪图标" })).toBeNull());
  expect(onDismiss).not.toHaveBeenCalled();
  expect(screen.getByAltText("当前图片图标")).toHaveAttribute("src", url);
  const webp = new File(["RIFF....WEBP"], "test.webp", { type: "image/webp" });
  fireEvent.drop(button("更换图片"), { dataTransfer: { files: [webp] } });
  await cropPanel();
  expect(decode).toHaveBeenLastCalledWith(webp);
  fireEvent.click(button("取消"));
  expect(onChange).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("opens a previously saved PNG and supports a pinch followed by one-finger dragging", async () => {
  render(<Picker initial={url} />);
  fireEvent.click(button("重新裁剪"));
  const panel = await cropPanel();
  expect(decode).toHaveBeenCalledWith(expect.objectContaining({ type: "image/png" }));
  const area = panel.getByRole("group");
  area.setPointerCapture = vi.fn();
  const finger = (pointerId: number, clientX: number) => ({ pointerType: "touch", pointerId, button: 0, clientX, clientY: 0 });
  fireEvent.pointerDown(area, finger(1, -20));
  fireEvent.pointerDown(area, finger(2, 20));
  fireEvent.pointerMove(area, finger(2, 60));
  expect(ctx.drawImage.mock.lastCall?.[4]).toBe(256);
  fireEvent.pointerCancel(area, finger(1, -20));
  fireEvent.pointerMove(area, finger(2, 70));
  fireEvent.pointerUp(area, finger(2, 70));
  expect(ctx.drawImage).toHaveBeenLastCalledWith(sample, -176, -64, 512, 256);
  fireEvent.click(button("取消"));
  expect(onChange).not.toHaveBeenCalled();
});

it("rejects invalid uploads and stale decodes without replacing the saved image", async () => {
  const view = render(<Picker initial={url} />);
  upload(new File(["<svg/>"], "icon.svg", { type: "image/svg+xml" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("请选择 PNG");
  upload(new File(["<svg/>"], "icon.png", { type: "image/png" }));
  await screen.findByText("请选择有效的 PNG、JPG 或 WebP 图片");
  expect(button("保存")).toBeEnabled();
  expect(decode).not.toHaveBeenCalled();
  expect(screen.getByAltText("当前图片图标")).toHaveAttribute("src", url);
  let resolve!: (value: typeof sample) => void;
  decode.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  upload(new File([new Uint8Array([255, 216, 255])], "icon.jpg", { type: "image/jpeg" }));
  await waitFor(() => expect(decode).toHaveBeenCalledOnce());
  expect(button("保存")).toBeDisabled();
  view.unmount();
  resolve(sample);
  await waitFor(() => expect(sample.close).toHaveBeenCalledOnce());
  expect(onChange).not.toHaveBeenCalled();
});

it("zooms at the pinch anchor and clamps both axes when zooming back out", () => {
  const crop = initialCrop();
  const zoomed = dragCrop(sample, crop, { x: 20, y: 0 }, { x: 60, y: 0 }, { x: -20, y: 0 });
  expect(zoomed).toEqual({ x: 20, y: 0, zoom: 2 });
  const pinched = dragCrop(sample, zoomed, { x: 60, y: 0 }, { x: -10, y: 0 }, { x: -20, y: 0 });
  expect(pinched.zoom).toBe(MIN_ZOOM);
  expect(moveCrop(sample, crop, 1e5).zoom).toBe(MAX_ZOOM);
  const edge = dragCrop(sample, zoomed, { x: 0, y: 0 }, { x: 999, y: -999 });
  expect(edge).toEqual({ x: 360, y: -120, zoom: 2 });
  const minimum = moveCrop(sample, edge, 0, { x: 120, y: -120 });
  expect(minimum.zoom).toBe(MIN_ZOOM);
  expect(minimum.x).toBe(120);
  expect(minimum.y).toBeCloseTo(0);
});

it.each([
  [800, 400, 120, 0],
  [400, 800, 0, 120],
  [400, 400, 0, 0],
  [4000, 100, 4680, 0],
])("keeps the %i × %i image covering the entire frame at minimum zoom", (width, height, maxX, maxY) => {
  const image = { width, height };
  const crop = initialCrop();
  expect(crop).toEqual({ x: 0, y: 0, zoom: 1 });
  for (const sign of [-1, 1]) {
    const offset = sign * 10000;
    const edge = dragCrop(image, crop, { x: 0, y: 0 }, { x: offset, y: offset });
    expect(edge.x).toBeCloseTo(sign * maxX);
    expect(edge.y).toBeCloseTo(sign * maxY);
    const minimum = moveCrop(image, edge, 0.01);
    expect(minimum.zoom).toBe(1);
    expect(minimum.x).toBeCloseTo(edge.x);
    expect(minimum.y).toBeCloseTo(edge.y);
  }
});
