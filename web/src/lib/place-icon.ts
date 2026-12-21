// Keep the accepted sequences in sync with validPlaceTagIcon in the API.
const emojiUnit = /(?:(?![0-9#*\p{Regional_Indicator}\p{Emoji_Modifier}])\p{Emoji}\uFE0F?|\p{Emoji_Modifier_Base}\p{Emoji_Modifier})/u;
const emojiSequence = new RegExp("^" + emojiUnit.source + "(?:\\u200d" + emojiUnit.source + ")*$", "u");
const keycapOrFlag =
  /^(?:[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|🏴\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})$/u;

export function placeIconText(icon: string): string | undefined {
  if (icon.startsWith("char:")) {
    const char = icon.slice(5);
    return /^[\p{L}\p{Nd}]$/u.test(char) ? char : undefined;
  }
  if (!icon.startsWith("emoji:") || icon.length > 64 || new TextEncoder().encode(icon).length > 64) return;
  const emoji = icon.slice(6);
  return emojiSequence.test(emoji) || keycapOrFlag.test(emoji) ? emoji : undefined;
}

// Relative luminance of an sRGB tag color in #RRGGBB format.
export function placeTagLuminance(color: string) {
  const channel = (start: number) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function placeIconColor(color: string) {
  const luminance = placeTagLuminance(color);
  // Keep saturated midtones intact, but adapt extremes to the active theme.
  return luminance > 0.3 || luminance < 0.1 ? `color-mix(in srgb, ${color} 45%, var(--foreground))` : color;
}
