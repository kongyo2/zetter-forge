import {
  AFFINITY_BASE_SUBJECT,
  type CastDocument,
  createDefaultAffinityConfig,
  createEmptyCast,
  createEmptyMember,
  createEmptyPersona,
} from "@shared/cast";
import { LIMITS } from "@shared/limits";
import { describe, expect, it } from "vitest";

import {
  type EditResult,
  USER_PLACEHOLDER,
  appendHabitChip,
  applyAdd,
  applyCheck,
  applyCommit,
  applyInput,
  applyInsert,
  applyMove,
  applyRemove,
  imageKindAt,
  importMember,
  insertTimeChip,
  introRoleValue,
  isImagePath,
  placeImage,
  readImage,
  removalNeedsConfirm,
  removeAffinity,
  removeMemberById,
  trimIntro,
} from "../src/renderer/src/app/edits";
import { AFFINITY_DEFAULT, MAIN_CHARACTER } from "../src/renderer/src/app/types";

function outcomeOf(result: EditResult) {
  if (!result || "refused" in result)
    throw new Error(`書き換えられませんでした: ${JSON.stringify(result)}`);
  return result;
}

function docOf(result: EditResult): CastDocument {
  return outcomeOf(result).doc;
}

function extrasOf(result: EditResult) {
  const { doc: _doc, ...extras } = outcomeOf(result);
  return extras;
}

const withAffinity = () => docOf(applyAdd(createEmptyCast(), ["affinity"]));

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

describe("書き換えは、元の文書に手を付けない", () => {
  function frozenCast() {
    const aoi = {
      ...createEmptyMember(),
      name: "葵",
      profile: "妹",
      toneExamples: [
        { situation: "朝", example: "おはよう" },
        { situation: "夜", example: "おやすみ" },
      ],
    };
    const saku = { ...createEmptyMember(), name: "朔", profile: "幼なじみ" };
    const persona = { ...createEmptyPersona(), name: "アキ" };
    const doc = deepFreeze({
      ...withAffinity(),
      name: "灯里",
      persona: "店主",
      members: [aoi, saku],
      toneExamples: [{ situation: "雨の日", example: "いらっしゃい" }],
      introScript: [
        { kind: "narration" as const, text: "雨。", speakerId: null },
        { kind: "speech" as const, text: "やあ", speakerId: aoi.id },
      ],
      recommendedPersonas: [persona],
      lorebooks: [
        { id: "b1", title: "一冊目", note: "" },
        { id: "b2", title: "二冊目", note: "" },
      ],
      tags: ["古書店", "雨"],
      gallery: [{ file: "images/g.jpg", width: 1, height: 1, bytes: 1, id: "g1", blurred: false }],
    });
    return { doc, aoi, saku, persona };
  }

  it("どの操作も、凍らせた文書のまま行える", () => {
    const { doc, aoi, saku, persona } = frozenCast();
    const image = { file: "pending:img-1", width: 400, height: 400, bytes: 1 };
    const stage = { stage: 0 };
    const edits: (() => unknown)[] = [
      () => applyInput(doc, ["cast", "persona"], "古書店の店主"),
      () => applyInput(doc, ["cast", "mode"], "chat"),
      () => applyInput(doc, ["members", aoi.id, "profile"], "妹。本が好き"),
      () => applyInput(doc, ["cast", "partnerSettings", "freeform"], "自由"),
      () => applyInput(doc, ["members", aoi.id, "toneExamples", 1, "example"], "またね"),
      () => applyInput(doc, ["intro", 1, "text"], "こんにちは"),
      () => applyInput(doc, ["intro", 1, "role"], "narration"),
      () => applyInput(doc, ["intro", "first", "text"], "雨が降る。"),
      () => applyInput(doc, ["playGuide", "world", "text"], "港町"),
      () => applyInput(doc, ["personas", persona.id, "note"], "18歳"),
      () => applyInput(doc, ["affinity", AFFINITY_DEFAULT, "minValue"], "5"),
      () => applyInput(doc, ["affinity", AFFINITY_DEFAULT, "stages", 1, "freeText"], "少し近い"),
      () => applyInput(doc, ["lorebooks", "b1", "note"], "メモ"),
      () => applyInput(doc, ["tags", 0], "本"),
      () => applyCheck(doc, ["cast", "public"], true),
      () => applyCheck(doc, ["playGuide", "world", "hidden"], true),
      () => applyCheck(doc, ["personas", persona.id, "useViewerName"], true),
      () => applyCheck(doc, ["gallery", "g1", "blurred"], true),
      () => applyCheck(doc, ["affinity", AFFINITY_DEFAULT, "showInChat"], false),
      () => applyCheck(doc, ["affinity", aoi.id, "disabled"], true),
      () =>
        applyInsert(doc, ["cast", "partnerSettings", "dailyRoutine"], "朝", { start: 0, end: 0 }),
      () => applyInsert(doc, ["intro", 0, "text"], USER_PLACEHOLDER, { start: 0, end: 0 }),
      () => applyAdd(doc, ["members"]),
      () => applyAdd(doc, ["cast", "toneExamples"]),
      () => applyAdd(doc, ["intro"]),
      () => applyAdd(doc, ["personas"]),
      () => applyAdd(doc, ["lorebooks"]),
      () => applyAdd(doc, ["tags"]),
      () => applyAdd(doc, ["affinity", aoi.id]),
      () => applyAdd(doc, ["affinity", AFFINITY_DEFAULT, "stages"]),
      () => applyRemove(doc, ["gallery", "g1"], stage),
      () => applyRemove(doc, ["members", aoi.id, "toneExamples", 0], stage),
      () => applyRemove(doc, ["intro", 0], stage),
      () => applyRemove(doc, ["personas", persona.id], stage),
      () => applyRemove(doc, ["lorebooks", "b1"], stage),
      () => applyRemove(doc, ["tags", 1], stage),
      () => applyRemove(doc, ["affinity", AFFINITY_DEFAULT, "stages", 0], stage),
      () => applyMove(doc, ["members", aoi.id, "toneExamples", 0], 1),
      () => applyMove(doc, ["intro", 1], -1),
      () => applyMove(doc, ["lorebooks", "b2"], -1),
      () => applyCommit(doc, ["affinity", AFFINITY_DEFAULT, "stages", 2, "startValue"], stage),
      () => placeImage(doc, ["gallery"], image),
      () => placeImage(doc, ["members", saku.id, "avatar"], image),
      () => placeImage(doc, ["cast", "cover"], image),
      () => removeMemberById(doc, aoi.id),
      () => removeAffinity(doc),
      () => trimIntro(doc),
      () => importMember(doc, null, doc, image).result,
      () => importMember(doc, saku.id, doc, null).result,
    ];
    for (const run of edits) {
      const result = run() as EditResult;
      expect(docOf(result)).not.toBe(doc);
    }
  });

  it("書き換えていない枝は、元の文書のものをそのまま使い回す", () => {
    const { doc, aoi, saku } = frozenCast();
    const persona = docOf(applyInput(doc, ["cast", "persona"], "古書店の店主"));
    expect(persona.members).toBe(doc.members);
    expect(persona.partnerSettings).toBe(doc.partnerSettings);
    expect(persona.playGuide).toBe(doc.playGuide);
    expect(persona.affinity).toBe(doc.affinity);
    expect(persona.introScript).toBe(doc.introScript);

    const profile = docOf(applyInput(doc, ["members", aoi.id, "profile"], "妹。本が好き"));
    expect(profile.members[0]).not.toBe(aoi);
    expect(profile.members[0]?.toneExamples).toBe(aoi.toneExamples);
    expect(profile.members[0]?.partnerSettings).toBe(aoi.partnerSettings);
    expect(profile.members[1]).toBe(saku);
    expect(profile.affinity).toBe(doc.affinity);

    const tone = docOf(
      applyInput(doc, ["members", aoi.id, "toneExamples", 1, "example"], "またね"),
    );
    expect(tone.members[0]?.toneExamples[0]).toBe(aoi.toneExamples[0]);
    expect(tone.members[1]).toBe(saku);
    expect(tone.toneExamples).toBe(doc.toneExamples);

    const stage = docOf(
      applyInput(doc, ["affinity", AFFINITY_DEFAULT, "stages", 1, "freeText"], "少し近い"),
    );
    expect(stage.affinity?.default.stages[0]).toBe(doc.affinity?.default.stages[0]);
    expect(stage.affinity?.overrides).toBe(doc.affinity?.overrides);
    expect(stage.members).toBe(doc.members);

    const added = docOf(applyAdd(doc, ["members"]));
    expect(added.members.slice(0, 2)).toEqual([aoi, saku]);
    expect(added.members[0]).toBe(aoi);

    const imported = docOf(importMember(doc, saku.id, doc, null).result);
    expect(imported.members[0]).toBe(aoi);
    expect(imported.members[1]).not.toBe(saku);
    expect(imported.introScript).toBe(doc.introScript);
  });

  it("オブジェクトがもともと持っている名前（constructor など）を場所に書かれても、何もしない", () => {
    const { doc } = frozenCast();
    expect(applyInput(doc, ["affinity", "constructor", "itemName"], "x")).toBeNull();
    expect(applyInput(doc, ["affinity", "__proto__", "itemName"], "x")).toBeNull();
    expect(applyCheck(doc, ["affinity", "toString", "showInChat"], true)).toBeNull();
    expect(applyCheck(doc, ["cast", "constructor"], true)).toBeNull();
    expect(applyCheck(doc, ["cast", "toString"], true)).toBeNull();
    expect(applyAdd(doc, ["affinity", "constructor", "stages"])).toBeNull();
    expect(applyRemove(doc, ["affinity", "constructor"], { stage: 0 })).toBeNull();
    expect(Object.hasOwn(Object.prototype, "itemName")).toBe(false);
  });
});

describe("文字の書き換え", () => {
  it("本人と登場人物の欄を、場所で書き分ける", () => {
    const member = createEmptyMember();
    const doc = { ...createEmptyCast(), members: [member] };
    expect(docOf(applyInput(doc, ["cast", "name"], "灯里")).name).toBe("灯里");
    expect(
      docOf(applyInput(doc, ["members", member.id, "profile"], "妹")).members[0]?.profile,
    ).toBe("妹");
    expect(
      docOf(applyInput(doc, ["members", member.id, "partnerSettings", "freeform"], "自由"))
        .members[0]?.partnerSettings.freeform,
    ).toBe("自由");
    expect(doc.name).toBe("");
    expect(applyInput(doc, ["cast", "format"], "x")).toBeNull();
    expect(applyInput(doc, ["members", "いない", "name"], "x")).toBeNull();
  });

  it("イントロの種類と話者は 1 つの値で選び、いない人は話者にしない", () => {
    const member = createEmptyMember();
    const doc = {
      ...createEmptyCast(),
      members: [member],
      introScript: [{ kind: "narration" as const, text: "雨", speakerId: null }],
    };
    expect(
      docOf(applyInput(doc, ["intro", 0, "role"], `speech:${member.id}`)).introScript[0],
    ).toMatchObject({
      kind: "speech",
      speakerId: member.id,
    });
    expect(applyInput(doc, ["intro", 0, "role"], "speech:いない")).toBeNull();
  });

  it("イントロの種類と話者を表す値（ナレーション・本体のセリフ・登場人物のセリフ）", () => {
    expect(introRoleValue({ kind: "narration", speakerId: null })).toBe("narration");
    expect(introRoleValue({ kind: "speech", speakerId: null })).toBe("speech:");
    expect(introRoleValue({ kind: "speech", speakerId: "m1" })).toBe("speech:m1");
  });

  it("ナレーションにすると話者を外す（Zetter も地の文には話者を持たせない）", () => {
    const member = createEmptyMember();
    const doc = {
      ...createEmptyCast(),
      members: [member],
      introScript: [{ kind: "speech" as const, text: "やあ", speakerId: member.id }],
    };
    expect(docOf(applyInput(doc, ["intro", 0, "role"], "narration")).introScript[0]).toEqual({
      kind: "narration",
      text: "やあ",
      speakerId: null,
    });
    expect(docOf(applyInput(doc, ["intro", 0, "role"], "speech:")).introScript[0]).toEqual({
      kind: "speech",
      text: "やあ",
      speakerId: null,
    });
    expect(applyInput(doc, ["intro", 0, "role"], "monologue")).toBeNull();
    expect(docOf(applyInput(doc, ["intro", 0, "text"], "こんにちは")).introScript[0]?.text).toBe(
      "こんにちは",
    );
    expect(applyInput(doc, ["intro", 1, "text"], "x")).toBeNull();
    expect(applyInput(doc, ["intro", 0, "kind"], "speech")).toBeNull();
  });

  it("雑談モードの最初のひとことは、なければ作る", () => {
    const doc = { ...createEmptyCast(), mode: "chat" as const };
    expect(docOf(applyInput(doc, ["intro", "first", "text"], "やあ")).introScript).toEqual([
      { kind: "speech", text: "やあ", speakerId: null },
    ]);
  });

  it("雑談モードの最初のひとことは、あれば 1 つ目のパートを書き換える", () => {
    const doc = {
      ...createEmptyCast(),
      mode: "chat" as const,
      introScript: [
        { kind: "speech" as const, text: "やあ", speakerId: null },
        { kind: "speech" as const, text: "またね", speakerId: null },
      ],
    };
    expect(
      docOf(applyInput(doc, ["intro", "first", "text"], "こんにちは")).introScript.map(
        (part) => part.text,
      ),
    ).toEqual(["こんにちは", "またね"]);
  });

  it("モード・ペルソナ・設定集・タグ・口調サンプルを書き換える", () => {
    const persona = createEmptyPersona();
    const doc = {
      ...createEmptyCast(),
      recommendedPersonas: [persona],
      lorebooks: [{ id: "b1", title: "", note: "" }],
      tags: ["古書店"],
      toneExamples: [{ situation: "", example: "" }],
    };
    expect(docOf(applyInput(doc, ["cast", "mode"], "chat")).mode).toBe("chat");
    expect(applyInput(doc, ["cast", "mode"], "group")).toBeNull();
    expect(docOf(applyInput(doc, ["cast", "memo"], "メモ")).memo).toBe("メモ");
    expect(
      docOf(applyInput(doc, ["personas", persona.id, "note"], "18歳")).recommendedPersonas[0]?.note,
    ).toBe("18歳");
    expect(applyInput(doc, ["personas", persona.id, "avatar"], "x")).toBeNull();
    expect(applyInput(doc, ["personas", "いない", "name"], "x")).toBeNull();
    expect(
      docOf(applyInput(doc, ["lorebooks", "b1", "title"], "世界地図")).lorebooks[0]?.title,
    ).toBe("世界地図");
    expect(applyInput(doc, ["lorebooks", "b1", "id"], "x")).toBeNull();
    expect(applyInput(doc, ["lorebooks", "いない", "note"], "x")).toBeNull();
    expect(docOf(applyInput(doc, ["tags", 0], "雨")).tags).toEqual(["雨"]);
    expect(applyInput(doc, ["tags", 1], "雨")).toBeNull();
    expect(
      docOf(applyInput(doc, ["cast", "toneExamples", 0, "example"], "おはよう")).toneExamples[0],
    ).toEqual({ situation: "", example: "おはよう" });
    expect(applyInput(doc, ["cast", "toneExamples", 0, "note"], "x")).toBeNull();
    expect(applyInput(doc, ["cast", "toneExamples", 1, "example"], "x")).toBeNull();
  });

  it("パートナー設定は、5 欄の合計に入りきらない分を切り詰めて書く（Zetter の入力欄と同じ）", () => {
    const doc = createEmptyCast();
    doc.partnerSettings.freeform = "あ".repeat(LIMITS.partnerSettingsTotal - 2);
    const next = docOf(applyInput(doc, ["cast", "partnerSettings", "dailyRoutine"], "朝昼晩"));
    expect(next.partnerSettings.dailyRoutine).toBe("朝昼");
    expect(applyInput(doc, ["cast", "partnerSettings", "unknown"], "x")).toBeNull();
  });

  it("好感度の最小値を変えると 1 段階目もついてくる。1 段階目の開始値は変えられない", () => {
    const doc = withAffinity();
    const moved = docOf(applyInput(doc, ["affinity", "default", "minValue"], "-10"));
    expect(moved.affinity?.default.stages[0]?.startValue).toBe(-10);
    expect(applyInput(doc, ["affinity", "default", "stages", 0, "startValue"], "5")).toBeNull();
    expect(
      docOf(applyInput(doc, ["affinity", "default", "maxValue"], "")).affinity?.default.maxValue,
    ).toBeNull();
  });

  it("好感度の項目名・数・変化の速さ・段階の文を書き換える", () => {
    const doc = withAffinity();
    const config = (result: EditResult) => docOf(result).affinity?.default;
    expect(config(applyInput(doc, ["affinity", "default", "itemName"], "信頼度"))?.itemName).toBe(
      "信頼度",
    );
    expect(config(applyInput(doc, ["affinity", "default", "pace"], "rapid"))?.pace).toBe("rapid");
    expect(applyInput(doc, ["affinity", "default", "pace"], "fast")).toBeNull();
    expect(
      config(applyInput(doc, ["affinity", "default", "initialValue"], "abc"))?.initialValue,
    ).toBeNull();
    expect(
      config(applyInput(doc, ["affinity", "default", "stages", 1, "startValue"], "12.5"))?.stages[1]
        ?.startValue,
    ).toBe(12.5);
    expect(
      config(applyInput(doc, ["affinity", "default", "stages", 1, "speechText"], "敬語"))?.stages[1]
        ?.speechText,
    ).toBe("敬語");
    expect(applyInput(doc, ["affinity", "default", "stages", 1, "unknown"], "x")).toBeNull();
    expect(applyInput(doc, ["affinity", "default", "stages", 9, "freeText"], "x")).toBeNull();
    expect(applyInput(doc, ["affinity", "default", "enabled"], "x")).toBeNull();
    expect(applyInput(doc, ["affinity", AFFINITY_BASE_SUBJECT, "itemName"], "x")).toBeNull();
    expect(applyInput(createEmptyCast(), ["affinity", "default", "itemName"], "x")).toBeNull();
  });

  it("遊び方シートの欄を書き換える（元の文書は変えない）", () => {
    const doc = createEmptyCast();
    const next = docOf(applyInput(doc, ["playGuide", "world", "text"], "海辺の町"));
    expect(next.playGuide.world).toEqual({ text: "海辺の町", hidden: false });
    expect(doc.playGuide.world.text).toBe("");
    expect(
      docOf(applyInput(doc, ["playGuide", "role", "text"], "あ".repeat(201))).playGuide.role.text,
    ).toHaveLength(201);
    expect(applyInput(doc, ["playGuide", "unknown", "text"], "x")).toBeNull();
    expect(applyInput(doc, ["playGuide", "world", "hidden"], "x")).toBeNull();
    expect(applyInput(doc, ["playGuide", "world"], "x")).toBeNull();
  });
});

describe("オン・オフ", () => {
  it("「公開する・出す」の向きを、保存する値（隠す）に読み替える", () => {
    const doc = createEmptyCast();
    expect(docOf(applyCheck(doc, ["cast", "personaVisible"], true)).personaHidden).toBe(false);
    expect(docOf(applyCheck(doc, ["cast", "public"], true)).status).toBe("public");
  });

  it.each([
    ["avatarBlurred", true, { avatarBlurred: true }],
    ["coverBlurred", true, { coverBlurred: true }],
    ["toneExamplesVisible", true, { toneExamplesHidden: false }],
    ["situationVisible", true, { situationHidden: false }],
    ["liveAllowed", true, { liveAllowed: true }],
    ["authorVisible", false, { authorHidden: true }],
    ["showFavoriteCount", false, { showFavoriteCount: false }],
    ["showTalkCount", false, { showTalkCount: false }],
    ["public", false, { status: "private" }],
  ] as const)("%s を %s にする", (key, checked, expected) => {
    expect(docOf(applyCheck(createEmptyCast(), ["cast", key], checked))).toMatchObject(expected);
  });

  it("ペルソナの「遊ぶ人の名前を使う」・ギャラリーのぼかし・チャットへの好感度の表示を切り替える", () => {
    const persona = createEmptyPersona();
    const image = {
      id: "g1",
      file: "images/gallery-01.jpg",
      width: 1,
      height: 1,
      bytes: 1,
      blurred: false,
    };
    const doc = { ...withAffinity(), recommendedPersonas: [persona], gallery: [image] };
    expect(
      docOf(applyCheck(doc, ["personas", persona.id, "useViewerName"], true)).recommendedPersonas[0]
        ?.useViewerName,
    ).toBe(true);
    expect(applyCheck(doc, ["personas", "いない", "useViewerName"], true)).toBeNull();
    expect(docOf(applyCheck(doc, ["gallery", "g1", "blurred"], true)).gallery[0]?.blurred).toBe(
      true,
    );
    expect(applyCheck(doc, ["gallery", "いない", "blurred"], true)).toBeNull();
    expect(
      docOf(applyCheck(doc, ["affinity", "default", "showInChat"], false)).affinity?.default
        .showInChat,
    ).toBe(false);
    expect(applyCheck(doc, ["affinity", AFFINITY_BASE_SUBJECT, "showInChat"], false)).toBeNull();
    expect(applyCheck(doc, ["affinity", "default", "disabled"], true)).toBeNull();
    expect(applyCheck(doc, ["cast", "unknown"], true)).toBeNull();
    expect(applyCheck(createEmptyCast(), ["affinity", "default", "showInChat"], true)).toBeNull();
  });

  it("遊び方シートの「隠しておく」を欄ごとに切り替える", () => {
    const doc = createEmptyCast();
    const next = docOf(applyCheck(doc, ["playGuide", "summary", "hidden"], true));
    expect(next.playGuide.summary).toEqual({ text: "", hidden: true });
    expect(docOf(applyCheck(next, ["playGuide", "gimmick", "hidden"], false)).playGuide).toEqual({
      ...next.playGuide,
      gimmick: { text: "", hidden: false },
    });
    expect(applyCheck(doc, ["playGuide", "unknown", "hidden"], true)).toBeNull();
    expect(applyCheck(doc, ["playGuide", "summary", "text"], true)).toBeNull();
  });

  it("「このキャラは好感度を使わない」は、個別設定がなければ共通設定を写して作る", () => {
    const doc = withAffinity();
    const next = docOf(applyCheck(doc, ["affinity", AFFINITY_BASE_SUBJECT, "disabled"], true));
    expect(next.affinity?.overrides[AFFINITY_BASE_SUBJECT]).toMatchObject({
      enabled: false,
      itemName: "好感度",
    });
  });

  it("「このキャラは好感度を使わない」を外すと、個別設定は残したまま使う設定に戻る", () => {
    const off = docOf(
      applyCheck(withAffinity(), ["affinity", AFFINITY_BASE_SUBJECT, "disabled"], true),
    );
    off.affinity!.overrides[AFFINITY_BASE_SUBJECT]!.itemName = "信頼度";
    const on = docOf(applyCheck(off, ["affinity", AFFINITY_BASE_SUBJECT, "disabled"], false));
    expect(on.affinity?.overrides[AFFINITY_BASE_SUBJECT]).toMatchObject({
      enabled: true,
      itemName: "信頼度",
    });
  });
});

describe("札と {{user}}", () => {
  it("時間帯の札は、行の途中なら改行してから入れる（行の頭ならそのまま）", () => {
    expect(insertTimeChip("起きる", { start: 3, end: 3 }, "朝")).toEqual({
      value: "起きる\n【朝】 ",
      caret: 8,
    });
    expect(insertTimeChip("起きる", { start: 0, end: 0 }, "朝")).toEqual({
      value: "【朝】 起きる",
      caret: 4,
    });
    expect(insertTimeChip("\n起きる", { start: 0, end: 0 }, "朝").value).toBe("【朝】 \n起きる");
    expect(insertTimeChip("a\nb", { start: 2, end: 2 }, "夜").value).toBe("a\n【夜】 b");
  });

  it("時間帯の札は、選んでいる範囲を置き換え、範囲の外の位置は端に寄せる", () => {
    expect(insertTimeChip("朝ごはん", { start: 0, end: 2 }, "昼")).toEqual({
      value: "【昼】 はん",
      caret: 4,
    });
    expect(insertTimeChip("夜", { start: 9, end: 9 }, "深夜")).toEqual({
      value: "夜\n【深夜】 ",
      caret: 7,
    });
    expect(insertTimeChip("夜", { start: -1, end: -1 }, "朝").value).toBe("【朝】 夜");
  });

  it("癖の札は末尾に一文を足し、同じ文があれば足さない", () => {
    expect(appendHabitChip("", "返事が早い")).toBe("返事が早い。");
    expect(appendHabitChip("気まぐれ", "返事が早い")).toBe("気まぐれ。\n返事が早い。");
    expect(appendHabitChip("返事が早い。", "返事が早い")).toBe("返事が早い。");
  });

  it("癖の札は、文の終わりの記号があれば句点を足さずに改行し、末尾の空白は落とす", () => {
    expect(appendHabitChip("気まぐれ！  \n", "一言で返す")).toBe("気まぐれ！\n一言で返す。");
    expect(appendHabitChip("早い?", "絵文字を使う")).toBe("早い?\n絵文字を使う。");
    expect(appendHabitChip("返事が早いほう", "返事が早い")).toBe("返事が早いほう");
  });

  it("札が 5 欄の合計に入りきらないときは、途中で切らずに入れない", () => {
    const doc = createEmptyCast();
    doc.partnerSettings.freeform = "あ".repeat(LIMITS.partnerSettingsTotal - 3);
    const result = applyInsert(doc, ["cast", "partnerSettings", "dailyRoutine"], "朝", {
      start: 0,
      end: 0,
    });
    expect(result).toMatchObject({ refused: expect.stringContaining("5つの欄の合計") });
    const fits = applyInsert(doc, ["cast", "partnerSettings", "dailyRoutine"], "朝", {
      start: 0,
      end: 0,
    });
    expect(fits && "refused" in fits).toBe(true);
    doc.partnerSettings.freeform = "";
    expect(
      docOf(
        applyInsert(doc, ["cast", "partnerSettings", "dailyRoutine"], "朝", { start: 0, end: 0 }),
      ).partnerSettings.dailyRoutine,
    ).toBe("【朝】 ");
  });

  it("札を入れたら、その欄の入れた位置へカーソルを移す（癖の札は末尾）", () => {
    const member = createEmptyMember();
    member.partnerSettings.messageHabits = "気まぐれ";
    const doc = { ...createEmptyCast(), members: [member] };
    const base = ["members", member.id, "partnerSettings"] as const;
    const habit = applyInsert(doc, [...base, "messageHabits"], "返事が早い", { start: 0, end: 0 });
    expect(docOf(habit).members[0]?.partnerSettings.messageHabits).toBe("気まぐれ。\n返事が早い。");
    expect(extrasOf(habit)).toEqual({
      focus: { path: [...base, "messageHabits"], selection: { start: 12, end: 12 } },
    });
    const time = applyInsert(doc, [...base, "dailyRoutine"], "夜", { start: 0, end: 0 });
    expect(extrasOf(time)).toEqual({
      focus: { path: [...base, "dailyRoutine"], selection: { start: 4, end: 4 } },
    });
    expect(applyInsert(doc, [...base, "freeform"], "返事が早い", { start: 0, end: 0 })).toBeNull();
    expect(applyInsert(doc, [...base, "messageHabits"], "朝", { start: 0, end: 0 })).toBeNull();
  });

  it("決まった札のほかは入れない", () => {
    const doc = createEmptyCast();
    expect(
      applyInsert(doc, ["cast", "partnerSettings", "dailyRoutine"], "<script>", {
        start: 0,
        end: 0,
      }),
    ).toBeNull();
    expect(applyInsert(doc, ["cast", "name"], "{{user}}", { start: 0, end: 0 })).toBeNull();
  });

  it("{{user}} はカーソルの位置に入れ（選んだ範囲は置き換え）、入れたあとへカーソルを移す", () => {
    const doc = {
      ...createEmptyCast(),
      introScript: [{ kind: "speech" as const, text: "いらっしゃい、。", speakerId: null }],
    };
    const result = applyInsert(doc, ["intro", 0, "text"], USER_PLACEHOLDER, { start: 7, end: 7 });
    expect(docOf(result).introScript[0]?.text).toBe("いらっしゃい、{{user}}。");
    expect(extrasOf(result)).toEqual({
      focus: { path: ["intro", 0, "text"], selection: { start: 15, end: 15 } },
    });
    expect(
      docOf(applyInsert(doc, ["intro", 0, "text"], USER_PLACEHOLDER, { start: 0, end: 6 }))
        .introScript[0]?.text,
    ).toBe("{{user}}、。");
    expect(
      applyInsert(doc, ["intro", 1, "text"], USER_PLACEHOLDER, { start: 0, end: 0 }),
    ).toBeNull();
    expect(
      applyInsert(doc, ["intro", 0, "role"], USER_PLACEHOLDER, { start: 0, end: 0 }),
    ).toBeNull();
  });

  it("{{user}} が 1 パートの上限に入りきらないときは、後ろを切らずに入れない", () => {
    const part = (text: string) => ({ kind: "speech" as const, text, speakerId: null });
    const fits = { ...createEmptyCast(), introScript: [part("あ".repeat(LIMITS.introPart - 8))] };
    expect(
      docOf(applyInsert(fits, ["intro", 0, "text"], USER_PLACEHOLDER, { start: 0, end: 0 }))
        .introScript[0]?.text,
    ).toHaveLength(LIMITS.introPart);
    const full = { ...createEmptyCast(), introScript: [part("あ".repeat(LIMITS.introPart - 7))] };
    expect(applyInsert(full, ["intro", 0, "text"], USER_PLACEHOLDER, { start: 0, end: 0 })).toEqual(
      {
        refused: "イントロのパートは4,000字までなので、{{user}} が入りません。",
      },
    );
  });

  it("雑談モードの最初のひとことに {{user}} を入れるとき、パートがなければ作る", () => {
    const doc = { ...createEmptyCast(), mode: "chat" as const };
    expect(
      docOf(applyInsert(doc, ["intro", "first", "text"], USER_PLACEHOLDER, { start: 0, end: 0 }))
        .introScript,
    ).toEqual([{ kind: "speech", text: "{{user}}", speakerId: null }]);
  });
});

describe("足す・消す・並べ替える", () => {
  it("上限まで足したら、それ以上は足さない", () => {
    let doc = createEmptyCast();
    for (let index = 0; index < LIMITS.tags; index += 1) doc = docOf(applyAdd(doc, ["tags"]));
    expect(applyAdd(doc, ["tags"])).toBeNull();
  });

  it("足した欄へフォーカスを移す", () => {
    const result = applyAdd(createEmptyCast(), ["cast", "toneExamples"]);
    expect(result && !("refused" in result) && result.focus?.path).toEqual([
      "cast",
      "toneExamples",
      0,
      "situation",
    ]);
  });

  it("登場人物はストーリーモードで 9 人まで足し、足した人の名前の欄へ移る", () => {
    let doc = createEmptyCast();
    for (let index = 0; index < LIMITS.members; index += 1) {
      const result = applyAdd(doc, ["members"]);
      doc = docOf(result);
      const added = doc.members.at(-1)!;
      expect(extrasOf(result)).toEqual({
        focus: { path: ["members", added.id, "name"], selection: null },
        ui: { character: added.id },
      });
    }
    expect(doc.members).toHaveLength(9);
    expect(applyAdd(doc, ["members"])).toBeNull();
    expect(applyAdd({ ...createEmptyCast(), mode: "chat" }, ["members"])).toBeNull();
  });

  it("口調サンプルは 1 人 10 件まで（登場人物も同じ）", () => {
    const member = createEmptyMember();
    let doc = { ...createEmptyCast(), members: [member] };
    for (let index = 0; index < LIMITS.toneItemsPerCharacter; index += 1)
      doc = docOf(applyAdd(doc, ["members", member.id, "toneExamples"]));
    expect(doc.members[0]?.toneExamples).toHaveLength(10);
    expect(applyAdd(doc, ["members", member.id, "toneExamples"])).toBeNull();
    expect(applyAdd(doc, ["members", "いない", "toneExamples"])).toBeNull();
  });

  it("ペルソナは 5 件・設定集は 10 冊まで足し、足したものの最初の欄へ移る", () => {
    let doc = createEmptyCast();
    for (let index = 0; index < LIMITS.personas; index += 1) {
      const result = applyAdd(doc, ["personas"]);
      doc = docOf(result);
      expect(extrasOf(result).focus?.path).toEqual([
        "personas",
        doc.recommendedPersonas.at(-1)!.id,
        "name",
      ]);
    }
    expect(applyAdd(doc, ["personas"])).toBeNull();
    for (let index = 0; index < LIMITS.lorebooks; index += 1) {
      const result = applyAdd(doc, ["lorebooks"]);
      doc = docOf(result);
      expect(extrasOf(result).focus?.path).toEqual([
        "lorebooks",
        doc.lorebooks.at(-1)!.id,
        "title",
      ]);
    }
    expect(doc.lorebooks.at(-1)).toEqual({ id: expect.any(String), title: "", note: "" });
    expect(applyAdd(doc, ["lorebooks"])).toBeNull();
  });

  it("イントロのパートはナレーションで足す（Zetter のストーリーモードと同じ。12 パートまで）", () => {
    let doc = createEmptyCast();
    for (let index = 0; index < LIMITS.introParts; index += 1) {
      const result = applyAdd(doc, ["intro"]);
      doc = docOf(result);
      expect(extrasOf(result).focus?.path).toEqual(["intro", index, "text"]);
    }
    expect(doc.introScript.at(-1)).toEqual({ kind: "narration", text: "", speakerId: null });
    expect(applyAdd(doc, ["intro"])).toBeNull();
  });

  it("好感度を設定すると、ひな形が入って共通設定の 1 段階目を開く。二度目は何もしない", () => {
    const result = applyAdd(createEmptyCast(), ["affinity"]);
    expect(docOf(result).affinity).toEqual({
      default: createDefaultAffinityConfig(),
      overrides: {},
    });
    expect(extrasOf(result)).toEqual({ ui: { subject: AFFINITY_DEFAULT, stage: 0 } });
    expect(applyAdd(docOf(result), ["affinity"])).toBeNull();
  });

  it("好感度の個別設定は共通設定を写して作り（別のもの）、すでにあれば作らない", () => {
    const doc = withAffinity();
    doc.affinity!.default.itemName = "信頼度";
    const result = applyAdd(doc, ["affinity", AFFINITY_BASE_SUBJECT]);
    const next = docOf(result);
    expect(next.affinity?.overrides[AFFINITY_BASE_SUBJECT]).toEqual(next.affinity?.default);
    expect(next.affinity?.overrides[AFFINITY_BASE_SUBJECT]).not.toBe(next.affinity?.default);
    expect(extrasOf(result)).toEqual({ ui: { stage: 0 } });
    expect(applyAdd(next, ["affinity", AFFINITY_BASE_SUBJECT])).toBeNull();
    expect(applyAdd(next, ["affinity", AFFINITY_DEFAULT])).toBeNull();
    expect(applyAdd(createEmptyCast(), ["affinity", AFFINITY_BASE_SUBJECT])).toBeNull();
  });

  it("段階は最後の段階の次の値で足し、足した段階を開く（10 段階まで）", () => {
    let doc = withAffinity();
    const result = applyAdd(doc, ["affinity", "default", "stages"]);
    doc = docOf(result);
    expect(doc.affinity?.default.stages.map((stage) => stage.startValue)).toEqual([
      0, 25, 50, 75, 76,
    ]);
    expect(extrasOf(result)).toEqual({
      focus: { path: ["affinity", "default", "stages", 4, "startValue"], selection: null },
      ui: { stage: 4 },
    });
    doc.affinity!.default.stages[4]!.startValue = null;
    doc.affinity!.default.minValue = 10;
    doc = docOf(applyAdd(doc, ["affinity", "default", "stages"]));
    expect(doc.affinity?.default.stages.at(-1)?.startValue).toBe(15);
    while (doc.affinity!.default.stages.length < LIMITS.affinityStages)
      doc = docOf(applyAdd(doc, ["affinity", "default", "stages"]));
    expect(applyAdd(doc, ["affinity", "default", "stages"])).toBeNull();
    expect(applyAdd(doc, ["affinity", AFFINITY_BASE_SUBJECT, "stages"])).toBeNull();
  });

  it("消したものは知らせの文言を付けて返す（元に戻すため）", () => {
    const doc = { ...createEmptyCast(), tags: ["a", "b"] };
    const result = applyRemove(doc, ["tags", 0], { stage: 0 });
    expect(result).toMatchObject({ undo: "タグを外しました。" });
    expect(docOf(result).tags).toEqual(["b"]);
  });

  it("外したものごとの知らせの文言", () => {
    const member = {
      ...createEmptyMember(),
      toneExamples: [{ situation: "朝", example: "おはよう" }],
      avatar: { file: "images/member-02.jpg", width: 400, height: 400, bytes: 1 },
    };
    const persona = createEmptyPersona();
    const doc = {
      ...withAffinity(),
      members: [member],
      recommendedPersonas: [persona],
      lorebooks: [{ id: "b1", title: "世界地図", note: "" }],
      introScript: [{ kind: "narration" as const, text: "雨", speakerId: null }],
      toneExamples: [{ situation: "雨の日", example: "いらっしゃい" }],
      gallery: [
        { id: "g1", file: "images/gallery-01.jpg", width: 1, height: 1, bytes: 1, blurred: false },
      ],
    };
    doc.affinity!.overrides[AFFINITY_BASE_SUBJECT] = createDefaultAffinityConfig();
    const removed = (path: (string | number)[]) =>
      (applyRemove(doc, path, { stage: 0 }) as { undo?: string } | null)?.undo;
    expect(removed(["gallery", "g1"])).toBe("ギャラリー画像を外しました。");
    expect(removed(["members", member.id, "avatar"])).toBe("画像を外しました。");
    expect(removed(["cast", "toneExamples", 0])).toBe("口調サンプルを削除しました。");
    expect(removed(["members", member.id, "toneExamples", 0])).toBe("口調サンプルを削除しました。");
    expect(removed(["intro", 0])).toBe("イントロのパートを削除しました。");
    expect(removed(["personas", persona.id])).toBe("ペルソナを削除しました。");
    expect(removed(["lorebooks", "b1"])).toBe("設定集を外しました。");
    expect(removed(["affinity", AFFINITY_BASE_SUBJECT])).toBe(
      "個別設定をやめて、共通設定に戻しました。",
    );
    expect(applyRemove(doc, ["gallery", "いない"], { stage: 0 })).toBeNull();
    expect(applyRemove(doc, ["cast", "cover"], { stage: 0 })).toBeNull();
    expect(applyRemove(doc, ["cast", "toneExamples", 3], { stage: 0 })).toBeNull();
    expect(applyRemove(doc, ["affinity", member.id], { stage: 0 })).toBeNull();
    expect(applyRemove(doc, ["affinity", AFFINITY_DEFAULT], { stage: 0 })).toBeNull();
  });

  it("段階を消すと開いている段階がついていく。1 段階目を消すと次の段階が最小値から始まり、最後の 1 段階は消せない", () => {
    const doc = withAffinity();
    const first = applyRemove(doc, ["affinity", "default", "stages", 0], { stage: 2 });
    expect(docOf(first).affinity?.default.stages.map((stage) => stage.startValue)).toEqual([
      0, 50, 75,
    ]);
    expect(extrasOf(first)).toEqual({ ui: { stage: 1 }, undo: "段階を削除しました。" });
    expect(
      extrasOf(applyRemove(doc, ["affinity", "default", "stages", 3], { stage: 1 })).ui,
    ).toEqual({
      stage: 1,
    });
    expect(
      extrasOf(applyRemove(doc, ["affinity", "default", "stages", 3], { stage: 3 })).ui,
    ).toEqual({
      stage: 2,
    });
    const single = withAffinity();
    single.affinity!.default.stages = [single.affinity!.default.stages[0]!];
    expect(applyRemove(single, ["affinity", "default", "stages", 0], { stage: 0 })).toBeNull();
  });

  it("確かめてから消すもの: 登場人物（名前か「N人目」）・好感度設定・雑談モードの見えていないパート", () => {
    const aoi = { ...createEmptyMember(), name: " 葵 " };
    const unnamed = createEmptyMember();
    const doc = { ...createEmptyCast(), members: [aoi, unnamed] };
    expect(removalNeedsConfirm(doc, ["members", aoi.id])).toBe("葵");
    expect(removalNeedsConfirm(doc, ["members", unnamed.id])).toBe("3人目");
    expect(removalNeedsConfirm(doc, ["members", "いない"])).toBeNull();
    expect(removalNeedsConfirm(doc, ["affinity"])).toBeNull();
    expect(removalNeedsConfirm(docOf(applyAdd(doc, ["affinity"])), ["affinity"])).toBe(
      "好感度設定",
    );
    const part = { kind: "speech" as const, text: "やあ", speakerId: null };
    expect(removalNeedsConfirm({ ...doc, introScript: [part] }, ["intro", "rest"])).toBeNull();
    expect(removalNeedsConfirm({ ...doc, introScript: [part, part] }, ["intro", "rest"])).toBe(
      "イントロ",
    );
    expect(removalNeedsConfirm(doc, ["tags", 0])).toBeNull();
  });

  it("確かめたあとに、登場人物・好感度設定・見えていないパートを消す", () => {
    const member = { ...createEmptyMember(), name: "葵" };
    const doc = {
      ...withAffinity(),
      members: [member],
      introScript: [
        { kind: "speech" as const, text: "やあ", speakerId: member.id },
        { kind: "speech" as const, text: "またね", speakerId: null },
      ],
    };
    doc.affinity!.overrides[member.id] = createDefaultAffinityConfig();
    const removed = removeMemberById(doc, member.id);
    expect(removed.doc.members).toEqual([]);
    expect(removed.doc.introScript[0]?.speakerId).toBeNull();
    expect(removed.doc.affinity?.overrides).toEqual({});
    expect(removed.ui).toEqual({ character: MAIN_CHARACTER });
    expect(doc.members).toHaveLength(1);
    expect(removeAffinity(doc)).toEqual({
      doc: { ...doc, affinity: null },
      ui: { subject: AFFINITY_DEFAULT, stage: 0 },
    });
    expect(trimIntro(doc).doc.introScript.map((part) => part.text)).toEqual(["やあ"]);
    expect(doc.introScript).toHaveLength(2);
  });

  it("並べ替えは範囲の中だけ", () => {
    const doc = {
      ...createEmptyCast(),
      introScript: [
        { kind: "narration" as const, text: "1", speakerId: null },
        { kind: "narration" as const, text: "2", speakerId: null },
      ],
    };
    expect(docOf(applyMove(doc, ["intro", 0], 1)).introScript.map((part) => part.text)).toEqual([
      "2",
      "1",
    ]);
    expect(applyMove(doc, ["intro", 0], -1)).toBeNull();
  });

  it("口調サンプルと設定集も並べ替え、口調サンプルは動かした行へ移る", () => {
    const member = {
      ...createEmptyMember(),
      toneExamples: [
        { situation: "朝", example: "1" },
        { situation: "夜", example: "2" },
      ],
    };
    const doc = {
      ...createEmptyCast(),
      members: [member],
      lorebooks: [
        { id: "a", title: "A", note: "" },
        { id: "b", title: "B", note: "" },
      ],
    };
    const moved = applyMove(doc, ["members", member.id, "toneExamples", 1], -1);
    expect(docOf(moved).members[0]?.toneExamples.map((tone) => tone.situation)).toEqual([
      "夜",
      "朝",
    ]);
    expect(extrasOf(moved).focus?.path).toEqual([
      "members",
      member.id,
      "toneExamples",
      0,
      "situation",
    ]);
    expect(applyMove(doc, ["members", member.id, "toneExamples", 1], 1)).toBeNull();
    expect(docOf(applyMove(doc, ["lorebooks", "a"], 1)).lorebooks.map((book) => book.id)).toEqual([
      "b",
      "a",
    ]);
    expect(applyMove(doc, ["lorebooks", "b"], 1)).toBeNull();
    expect(applyMove(doc, ["tags", 0], 1)).toBeNull();
  });

  it("好感度の開始値を確定したら並べ直し、開いている段階はついていく", () => {
    const doc = withAffinity();
    const edited = docOf(applyInput(doc, ["affinity", "default", "stages", 3, "startValue"], "10"));
    const result = applyCommit(edited, ["affinity", "default", "stages", 3, "startValue"], {
      stage: 3,
    });
    expect(docOf(result).affinity?.default.stages.map((stage) => stage.startValue)).toEqual([
      0, 10, 25, 50,
    ]);
    expect(result && !("refused" in result) && result.ui?.stage).toBe(1);
  });

  it("並べ直しで開いている段階が動いたら、次に入る同じ段階の欄へフォーカスを移す（Zetter の focusRestore と同じ）", () => {
    const start = ["affinity", "default", "stages", 3, "startValue"];
    const edited = docOf(applyInput(withAffinity(), start, "10"));
    const toward = ["affinity", "default", "stages", 3, "speechText"];
    expect(extrasOf(applyCommit(edited, start, { stage: 3 }, toward))).toEqual({
      ui: { stage: 1 },
      focus: { path: ["affinity", "default", "stages", 1, "speechText"], selection: null },
    });
  });

  it("段階が動かないときと、次に入るのが同じ段階の欄でないときは、フォーカスを動かさない", () => {
    const start = ["affinity", "default", "stages", 3, "startValue"];
    const inStage = ["affinity", "default", "stages", 3, "callText"];
    expect(extrasOf(applyCommit(withAffinity(), start, { stage: 3 }, inStage))).toEqual({
      ui: { stage: 3 },
    });
    const edited = docOf(applyInput(withAffinity(), start, "10"));
    const elsewhere = [
      null,
      ["affinity", "default", "itemName"],
      ["affinity", "default", "stages", 2, "callText"],
      ["affinity", AFFINITY_BASE_SUBJECT, "stages", 3, "callText"],
      ["affinity", "default", "stages", 3, "unknown"],
      ["cast", "name"],
    ];
    for (const toward of elsewhere) {
      expect(extrasOf(applyCommit(edited, start, { stage: 3 }, toward))).toEqual({
        ui: { stage: 1 },
      });
    }
    expect(extrasOf(applyCommit(edited, start, { stage: 3 }))).toEqual({ ui: { stage: 1 } });
  });

  it("開始値でない欄の確定では並べ直さない", () => {
    const doc = withAffinity();
    expect(
      applyCommit(doc, ["affinity", "default", "stages", 1, "freeText"], { stage: 0 }),
    ).toBeNull();
    expect(applyCommit(doc, ["cast", "name"], { stage: 0 })).toBeNull();
    expect(
      applyCommit(doc, ["affinity", "default", "stages", 9, "startValue"], { stage: 0 }),
    ).toBeNull();
  });
});

describe("画像", () => {
  it("ギャラリーは上限まで足し、それ以上は断る", () => {
    let doc = createEmptyCast();
    const image = { file: "pending:x", width: 1, height: 1, bytes: 1 };
    for (let index = 0; index < LIMITS.gallery; index += 1)
      doc = docOf(placeImage(doc, ["gallery"], image));
    expect(placeImage(doc, ["gallery"], image)).toMatchObject({ refused: expect.any(String) });
  });

  it("画像を外すと「元に戻す」の文言を返す", () => {
    const doc = {
      ...createEmptyCast(),
      cover: { file: "images/c.jpg", width: 1, height: 1, bytes: 1 },
    };
    const result = applyRemove(doc, ["cast", "cover"], { stage: 0 });
    expect(docOf(result).cover).toBeNull();
    expect(result).toMatchObject({ undo: "画像を外しました。" });
  });

  it("切り抜いた画像を、本人・登場人物・ペルソナの枠に入れ、ギャラリーには末尾に足す", () => {
    const member = createEmptyMember();
    const persona = createEmptyPersona();
    const doc = { ...createEmptyCast(), members: [member], recommendedPersonas: [persona] };
    const image = { file: "pending:a", width: 400, height: 400, bytes: 1 };
    const slots = [
      ["cast", "avatar"],
      ["cast", "cover"],
      ["cast", "background"],
      ["members", member.id, "avatar"],
      ["personas", persona.id, "avatar"],
    ];
    for (const path of slots) {
      expect(isImagePath(path)).toBe(true);
      expect(readImage(docOf(placeImage(doc, path, image)), path)).toEqual(image);
    }
    expect(placeImage(doc, ["members", "いない", "avatar"], image)).toBeNull();
    expect(placeImage(doc, ["cast", "name"], image)).toBeNull();
    const gallery = docOf(placeImage(doc, ["gallery"], image)).gallery;
    expect(gallery).toEqual([{ ...image, id: expect.any(String), blurred: false }]);
    expect(readImage({ ...doc, gallery }, ["gallery", gallery[0]!.id])).toEqual(gallery[0]);
  });

  it("画像の枠の種類（切り抜きの比率と大きさを決める）", () => {
    expect(imageKindAt(["cast", "avatar"])).toBe("avatar");
    expect(imageKindAt(["cast", "cover"])).toBe("cover");
    expect(imageKindAt(["cast", "background"])).toBe("background");
    expect(imageKindAt(["members", "m1", "avatar"])).toBe("member");
    expect(imageKindAt(["personas", "p1", "avatar"])).toBe("persona");
    expect(imageKindAt(["gallery"])).toBe("gallery");
    expect(imageKindAt(["cast", "name"])).toBeNull();
    expect(isImagePath(["gallery", "g1"])).toBe(true);
    expect(isImagePath(["gallery"])).toBe(false);
    expect(isImagePath(["cast", "avatar", "file"])).toBe(false);
    expect(isImagePath(["members", "m1", "name"])).toBe(false);
    expect(readImage(createEmptyCast(), ["cast", "name"])).toBeNull();
  });
});

describe("保存したキャストから登場人物に取り込む", () => {
  const avatar = { file: "pending:img-1", width: 400, height: 400, bytes: 3 };
  const source = (patch: Partial<CastDocument> = {}): CastDocument => ({
    ...createEmptyCast(),
    name: "  灯  ",
    tagline: "霧の夜にだけ灯る喫茶室",
    persona: "\n岬の喫茶室の店主。\n",
    toneExamples: [
      { situation: " 客が来たとき ", example: " いらっしゃいませ " },
      { situation: "書きかけ", example: "" },
      { situation: "", example: "  " },
    ],
    partnerSettings: {
      dailyRoutine: "夕方に店を開ける。",
      messageHabits: "",
      proactiveMessages: "",
      distanceWhenApart: "",
      freeform: "",
    },
    ...patch,
  });
  const story = (patch: Partial<CastDocument> = {}): CastDocument => ({
    ...createEmptyCast(),
    name: "桃",
    persona: "花屋",
    ...patch,
  });

  it("名前・性格・設定・送られる口調サンプル・アイコンを写した登場人物を足し、その人を開く", () => {
    const { result, cuts } = importMember(story(), null, source(), avatar);
    const doc = docOf(result);
    const [member] = doc.members;
    expect(member).toMatchObject({
      name: "灯",
      profile: "岬の喫茶室の店主。",
      toneExamples: [{ situation: "客が来たとき", example: "いらっしゃいませ" }],
      avatar,
    });
    expect(member?.partnerSettings.dailyRoutine).toBe("");
    expect(extrasOf(result)).toEqual({ ui: { character: member?.id } });
    expect(cuts).toEqual([]);
  });

  it("選んだ登場人物の名前・性格・設定・口調サンプルは置き換え、パートナー設定は残す", () => {
    const member = {
      ...createEmptyMember(),
      name: "古い名前",
      profile: "古い設定",
      toneExamples: [{ situation: "古い", example: "例" }],
      partnerSettings: { ...createEmptyMember().partnerSettings, freeform: "残る" },
    };
    const doc = docOf(importMember(story({ members: [member] }), member.id, source(), null).result);
    expect(doc.members).toHaveLength(1);
    expect(doc.members[0]).toMatchObject({
      id: member.id,
      name: "灯",
      profile: "岬の喫茶室の店主。",
      toneExamples: [{ situation: "客が来たとき", example: "いらっしゃいませ" }],
      partnerSettings: { freeform: "残る" },
    });
  });

  it("取り込み元にアイコンがなければ、いまのアイコンを残す", () => {
    const kept = { file: "images/member-02.jpg", width: 400, height: 400, bytes: 9 };
    const member = { ...createEmptyMember(), avatar: kept };
    const doc = docOf(importMember(story({ members: [member] }), member.id, source(), null).result);
    expect(doc.members[0]?.avatar).toEqual(kept);
  });

  it("性格・設定が空なら、タイトルを写す", () => {
    const doc = docOf(importMember(story(), null, source({ persona: "  " }), null).result);
    expect(doc.members[0]?.profile).toBe("霧の夜にだけ灯る喫茶室");
  });

  it("名前は10文字で切り、絵文字の途中では切らない", () => {
    const long = docOf(
      importMember(story(), null, source({ name: "一二三四五六七八九十十一" }), null).result,
    );
    expect(long.members[0]?.name).toBe("一二三四五六七八九十");
    const emoji = docOf(
      importMember(story(), null, source({ name: "一二三四五六七八九🌙" }), null).result,
    );
    expect(emoji.members[0]?.name).toBe("一二三四五六七八九");
  });

  it("性格・設定は全員の合計の残りまで写し、切ったことを字数つきで知らせる", () => {
    const member = { ...createEmptyMember(), profile: "古い" };
    const doc = story({ persona: "あ".repeat(19000), members: [member] });
    const { result, cuts } = importMember(
      doc,
      member.id,
      source({ persona: "い".repeat(1500) }),
      null,
    );
    expect(docOf(result).members[0]?.profile).toBe("い".repeat(1000));
    expect(cuts).toEqual([
      "キャラクター設定は本人と登場人物全員で合わせて20,000字までです。残っていた1,000字ぶんだけ取り込みました（元は1,500字）。ほかの人の設定を削れば、その分をここに回せます。",
    ]);
  });

  it("口調サンプルは1人10件まで、全員の合計の残りに収まる件まで、上から順に写して知らせる", () => {
    const tone = (index: number) => ({
      situation: `場面${String(index).padStart(2, "0")}`,
      example: "え".repeat(595),
    });
    const twelve = Array.from({ length: 12 }, (_, index) => tone(index));
    const byItems = importMember(story(), null, source({ toneExamples: twelve }), null);
    expect(docOf(byItems.result).members[0]?.toneExamples).toEqual(twelve.slice(0, 10));
    expect(byItems.cuts).toEqual([
      "口調サンプルは12件中10件だけ取り込みました（1人10件までのため）。",
    ]);

    const own = {
      ...createEmptyMember(),
      toneExamples: [{ situation: "古", example: "い".repeat(99) }],
    };
    const crowded = story({
      toneExamples: [{ situation: "朝", example: "お".repeat(5999) }],
      members: [own],
    });
    const byTotal = importMember(crowded, own.id, source({ toneExamples: twelve }), null);
    expect(docOf(byTotal.result).members[0]?.toneExamples).toEqual(twelve.slice(0, 6));
    expect(byTotal.cuts).toEqual([
      "口調サンプルは12件中6件だけ取り込みました（全員の合計で10,000字までのため）。",
    ]);
  });

  it("10人いるときは足さず、雑談モードと、いない登場人物には取り込まない", () => {
    const full = story({
      members: Array.from({ length: LIMITS.members }, () => createEmptyMember()),
    });
    expect(importMember(full, null, source(), null).result).toEqual({
      refused: "登場人物は本人を含めて10人までです。",
    });
    expect(importMember(story({ mode: "chat" }), null, source(), null).result).toBeNull();
    expect(importMember(story(), "いない", source(), null).result).toBeNull();
  });
});
