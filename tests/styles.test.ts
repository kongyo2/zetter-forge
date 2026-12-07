import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/renderer/src/styles.css", import.meta.url), "utf8");

function valuesOf(selector: string, property: string): string[] {
  const values: string[] = [];
  const source = css.replace(/\/\*[\s\S]*?\*\//gu, "");
  for (const [, selectors = "", body = ""] of source.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    if (!selectors.split(",").some((part) => part.trim() === selector)) continue;
    for (const declaration of body.split(";")) {
      const colon = declaration.indexOf(":");
      if (colon >= 0 && declaration.slice(0, colon).trim() === property)
        values.push(declaration.slice(colon + 1).trim());
    }
  }
  return values;
}

describe("ギャラリーの画像のカード（#19）", () => {
  it("外すボタンは絵の枠に重ねる（下の欄に並べると、狭いカードでははみ出して隠れる）", () => {
    expect(valuesOf(".gallery-frame", "position")).toEqual(["relative"]);
    expect(valuesOf(".gallery-remove", "position")).toEqual(["absolute"]);
  });

  it("下の欄は縦に積み、収まらない行は折り返す（切らない）", () => {
    expect(valuesOf(".gallery-item figcaption", "flex-direction")).toEqual(["column"]);
    expect(valuesOf(".gallery-tools", "flex-wrap")).toEqual(["wrap"]);
  });

  it("ぼかした絵のにじみは、絵の枠で切る", () => {
    expect(valuesOf(".gallery-frame", "overflow")).toEqual(["hidden"]);
  });
});

describe("打つたびに画面全体を測り直さないための CSS", () => {
  it("窓と編集画面の行の高さは、中身ではなく残りの高さで決める", () => {
    expect(valuesOf(".app", "grid-template-rows")).toEqual(["minmax(0, 1fr)"]);
    expect(valuesOf(".editor-body", "grid-template-rows")).toEqual(["minmax(0, 1fr)"]);
  });

  it("Zetter へ写す項目は、画面の外にあるあいだは並べない", () => {
    expect(valuesOf(".transfer-item", "content-visibility")).toEqual(["auto"]);
    expect(valuesOf(".transfer-item", "contain-intrinsic-size")).toEqual(["auto 84px"]);
  });
});

describe("編集画面が流れないための CSS", () => {
  it(".workspace は、フォーカスや scrollIntoView で流れない（#8）", () => {
    expect(valuesOf(".workspace", "overflow")).toEqual(["clip"]);
  });

  it(".editor-main は、中の absolute の要素の基準になる", () => {
    expect(valuesOf(".editor-main", "position")).toEqual(["relative"]);
  });
});
