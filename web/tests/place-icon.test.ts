import { expect, it } from "vitest";
import { placeIconColor, placeIconText } from "@/lib/place-icon";

it("adapts white and black icons to the theme without recoloring midtones", () => {
  expect(placeIconColor("#ffffff")).toContain("var(--foreground)");
  expect(placeIconColor("#000000")).toContain("var(--foreground)");
  expect(placeIconColor("#15966E")).toBe("#15966E");
});

it("accepts a single letter, digit or emoji sequence including keycaps, flags and skin tones", () => {
  for (const char of ["茶", "𠮷", "A", "٣"]) expect(placeIconText(`char:${char}`)).toBe(char);
  for (const emoji of [
    "🍜",
    "☕️",
    "👍🏾",
    "👩🏽‍💻",
    "👨‍👩‍👧‍👦",
    "🇨🇳",
    "1️⃣",
    "🏳️‍🌈",
    "🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}",
  ]) {
    expect(placeIconText(`emoji:${emoji}`)).toBe(emoji);
  }
});

it("keeps library icons and invalid or oversized input out of text rendering", () => {
  for (const icon of [
    "mountain",
    "char:",
    "char:茶店",
    "char:🍜",
    "char:<",
    "char: ",
    "char:½",
    "emoji:",
    "emoji:1",
    "emoji:茶",
    "emoji:🍜🍜",
    "emoji:🇨",
    "emoji:🍵🏾",
    "emoji:🏽",
    "emoji:☕\u200d",
    "emoji:⛵\u200dA",
    "emoji:⛵\ufe0f\ufe0f",
    `emoji:${"👨\u200d".repeat(9)}👦`,
  ])
    expect(placeIconText(icon)).toBeUndefined();
});
