// Saved references and transient PNG crops are the only image sources a tag may render.
export const tagImagePrefix = "data:image/png;base64,";

// Match the 96 KiB server limit after Base64 encoding.
const maxDataUrlLength = tagImagePrefix.length + (96 * 1024 * 4) / 3;

export function tagImageId(value: string): string | undefined {
  return /^image:([0-9a-f]{32})$/.exec(value)?.[1];
}

export function isTagImage(value?: string): boolean {
  return (
    !!value &&
    (!!tagImageId(value) || (value.length <= maxDataUrlLength && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value)))
  );
}
