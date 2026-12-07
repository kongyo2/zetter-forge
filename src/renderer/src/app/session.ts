import { type CastDocument, type CastImage, imageSlots, isPendingImage } from "@shared/cast";

function isOmitted(value: unknown): boolean {
  return value === undefined || typeof value === "function" || typeof value === "symbol";
}

function jsonValue(value: unknown): unknown {
  if (isOmitted(value)) return null;
  return typeof value === "number" && !Number.isFinite(value) ? null : value;
}

function sameEntries(left: object, right: object): boolean {
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  let written = 0;
  for (const key of Object.keys(a)) {
    if (isOmitted(a[key])) continue;
    written += 1;
    if (!Object.hasOwn(b, key) || isOmitted(b[key]) || !sameJson(a[key], b[key])) return false;
  }
  return written === Object.keys(b).filter((key) => !isOmitted(b[key])).length;
}

export function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  const a = jsonValue(left);
  const b = jsonValue(right);
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (!Array.isArray(a) || !Array.isArray(b))
    return !Array.isArray(a) && !Array.isArray(b) && sameEntries(a, b);
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) if (!sameJson(a[index], b[index])) return false;
  return true;
}

export function mapImages(doc: CastDocument, map: (image: CastImage) => CastImage): void {
  for (const slot of imageSlots(doc)) {
    const image = slot.get();
    if (image) slot.set(map(image));
  }
}

export function usedPendingImages(
  doc: CastDocument,
  pendingImages: Readonly<Record<string, string>>,
): Record<string, string> {
  const used: Record<string, string> = {};
  for (const slot of imageSlots(doc)) {
    const file = slot.get()?.file;
    const data = file === undefined ? undefined : pendingImages[file];
    if (file !== undefined && data) used[file] = data;
  }
  return used;
}

export function savedImageFile(
  folder: string | null,
  image: CastImage | null | undefined,
): { folder: string; file: string } | null {
  return folder && image && !isPendingImage(image) ? { folder, file: image.file } : null;
}

export function dropSavedImages(doc: CastDocument): number {
  const saved = imageSlots(doc).filter((slot) => {
    const image = slot.get();
    return !!image && !isPendingImage(image);
  });
  doc.gallery = doc.gallery.filter((image) => isPendingImage(image));
  for (const slot of saved) if (slot.kind !== "gallery") slot.set(null);
  return saved.length;
}
