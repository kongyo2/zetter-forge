import { createEmptyCast, createEmptyMember } from "@shared/cast";
import { describe, expect, it } from "vitest";

import { sameJson, usedPendingImages } from "../src/renderer/src/app/session";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function sameWhenWritten(left: unknown, right: unknown): boolean {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, sorted((value as Record<string, unknown>)[key])]),
      );
    }
    return value;
  };
  return JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
}

describe("sameJson（保存したときに同じファイルになるか）", () => {
  it("キーの並びが違っても、中身が同じなら同じ", () => {
    expect(sameJson({ name: "灯里", tags: ["a", "b"] }, { tags: ["a", "b"], name: "灯里" })).toBe(
      true,
    );
    expect(sameJson({ name: "灯里" }, { name: "灯" })).toBe(false);
    expect(sameJson({ tags: ["a", "b"] }, { tags: ["b", "a"] })).toBe(false);
    expect(sameJson({ tags: ["a"] }, { tags: ["a", "b"] })).toBe(false);
  });

  it("同じ参照の枝は、中を見ないで同じとみなせる", () => {
    const member = createEmptyMember();
    const doc = { ...createEmptyCast(), members: [member] };
    expect(sameJson(doc, { ...doc })).toBe(true);
    expect(sameJson(doc, { ...doc, members: [member] })).toBe(true);
    expect(sameJson(doc, { ...doc, members: [{ ...member, name: "葵" }] })).toBe(false);
  });

  it("JSON に書かれない値（undefined など）は、ないものとして比べる", () => {
    const pairs: [unknown, unknown][] = [
      [{ a: 1, b: undefined }, { a: 1 }],
      [{ a: 1 }, { a: 1, b: undefined }],
      [
        { a: 1, b: undefined },
        { a: 1, c: undefined },
      ],
      [{ a: [1, undefined] }, { a: [1, null] }],
      [{ a: Number.NaN }, { a: null }],
      [{ a: Number.POSITIVE_INFINITY }, { a: null }],
      [{ a: -0 }, { a: 0 }],
      [{ a: () => 1 }, {}],
      [{ a: 1, b: null }, { a: 1 }],
      [{ a: [] }, { a: {} }],
      [{ a: [1] }, { a: { 0: 1 } }],
      [{ a: null }, { a: {} }],
      [{ a: "1" }, { a: 1 }],
      [{ a: { b: { c: [1, { d: 2 }] } } }, { a: { b: { c: [1, { d: 2 }] } } }],
      [{ a: { b: { c: [1, { d: 2 }] } } }, { a: { b: { c: [1, { d: 3 }] } } }],
    ];
    for (const [left, right] of pairs) {
      expect(sameJson(left, right)).toBe(sameWhenWritten(left, right));
      expect(sameJson(right, left)).toBe(sameWhenWritten(right, left));
    }
  });
});

describe("usedPendingImages", () => {
  it("いま使っている保存前の画像だけを選ぶ（文書は書き換えない）", () => {
    const member = {
      ...createEmptyMember(),
      avatar: { file: "pending:m", width: 400, height: 400, bytes: 1 },
    };
    const doc = deepFreeze({
      ...createEmptyCast(),
      avatar: { file: "pending:a", width: 400, height: 400, bytes: 1 },
      cover: { file: "images/cover.jpg", width: 900, height: 1200, bytes: 1 },
      members: [member],
      gallery: [{ file: "pending:g", width: 1, height: 1, bytes: 1, id: "g", blurred: false }],
    });
    const pending = { "pending:a": "A", "pending:m": "M", "pending:g": "G", "pending:old": "X" };
    expect(usedPendingImages(doc, pending)).toEqual({
      "pending:a": "A",
      "pending:m": "M",
      "pending:g": "G",
    });
  });
});
