import type { CastDocument } from "@shared/cast";

export function perDocument<T>(compute: (doc: CastDocument) => T): (doc: CastDocument) => T {
  const cache = new WeakMap<CastDocument, T>();
  return (doc) => {
    const cached = cache.get(doc);
    if (cached !== undefined) return cached;
    const value = compute(doc);
    cache.set(doc, value);
    return value;
  };
}

export function perArguments<A extends readonly unknown[], R>(
  compute: (...args: A) => R,
): (...args: A) => R {
  let last: { args: A; result: R } | null = null;
  return (...args) => {
    const known = last;
    if (known && args.every((arg, index) => arg === known.args[index])) return known.result;
    const result = compute(...args);
    last = { args, result };
    return result;
  };
}

function isTree(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  return value.constructor === Object;
}

function shareItems(previous: readonly unknown[], next: readonly unknown[]): readonly unknown[] {
  let merged: unknown[] | null = null;
  let same = previous.length === next.length;
  for (let index = 0; index < next.length; index += 1) {
    const before = previous[index];
    const after = next[index];
    if (before === after) continue;
    const item = isTree(after) && isTree(before) ? share(before, after) : after;
    if (item !== after) (merged ??= [...next])[index] = item;
    if (item !== before) same = false;
  }
  return same ? previous : (merged ?? next);
}

function shareEntries(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  let merged: Record<string, unknown> | null = null;
  let same = true;
  let count = 0;
  for (const key in next) {
    count += 1;
    const before = previous[key];
    const after = next[key];
    if (before === after) {
      if (after === undefined && !Object.hasOwn(previous, key)) same = false;
      continue;
    }
    const value = isTree(after) && isTree(before) ? share(before, after) : after;
    if (value !== after) (merged ??= { ...next })[key] = value;
    if (value !== before) same = false;
  }
  if (same) for (const _ in previous) count -= 1;
  return same && count === 0 ? previous : (merged ?? next);
}

export function share<T>(previous: unknown, next: T): T {
  if (previous === next || !isTree(previous) || !isTree(next)) return next;
  if (Array.isArray(next))
    return (Array.isArray(previous) ? shareItems(previous, next) : next) as T;
  if (Array.isArray(previous) || !isPlainObject(previous) || !isPlainObject(next)) return next;
  return shareEntries(previous, next) as T;
}
