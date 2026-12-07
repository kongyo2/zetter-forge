const JA_NUMBER = new Intl.NumberFormat("ja-JP");

export function utf16Length(value: string): number {
  return value.length;
}

export function codePointLength(value: string): number {
  let count = value.length;
  for (let index = 0; index + 1 < value.length; index += 1) {
    const lead = value.charCodeAt(index);
    if (lead < 0xd800 || lead > 0xdbff) continue;
    const trail = value.charCodeAt(index + 1);
    if (trail < 0xdc00 || trail > 0xdfff) continue;
    count -= 1;
    index += 1;
  }
  return count;
}

export function clipUtf16(value: string, max: number): string {
  if (value.length <= max) return value;
  const end = Math.max(0, max);
  const last = value.charCodeAt(end - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end);
}

export function formatCount(count: number): string {
  const value = Number(count || 0);
  if (!Number.isSafeInteger(value) || value < 0) return JA_NUMBER.format(value);
  const digits = String(value);
  let text = digits.slice(0, digits.length % 3 || 3);
  for (let index = text.length; index < digits.length; index += 3)
    text += `,${digits.slice(index, index + 3)}`;
  return text;
}

export function sumLengths(items: readonly { length: number }[]): number {
  return items.reduce((sum, item) => sum + item.length, 0);
}

export function numberText(value: number | null): string {
  return value === null ? "" : String(value);
}

export function quoted(text: string): string {
  const trimmed = text.trim();
  return trimmed ? `「${trimmed}」` : "";
}
