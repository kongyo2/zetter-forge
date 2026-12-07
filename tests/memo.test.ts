import {
  AFFINITY_BASE_SUBJECT,
  createDefaultAffinityConfig,
  createEmptyMember,
  createEmptyPersona,
  createEmptyPlayGuide,
} from "@shared/cast";
import { describe, expect, it } from "vitest";

import type { AppEvent } from "../src/renderer/src/app/events";
import { perArguments, share } from "../src/renderer/src/app/memo";
import { createRootPresenter, presentRoot } from "../src/renderer/src/app/presenters/root";
import type { EditorVM, RootVM } from "../src/renderer/src/app/viewModels";
import { type World, castNamed, opened, started } from "./helpers/world";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

describe("share（中身が同じ枝は、前の参照を使い回す）", () => {
  it("全部同じなら、前の値そのものを返す", () => {
    const previous = { title: "灯里", tabs: [{ id: "a", count: null }], path: ["cast", 0] };
    const next = { title: "灯里", tabs: [{ id: "a", count: null }], path: ["cast", 0] };
    expect(share(previous, next)).toBe(previous);
  });

  it("違う枝だけを新しくし、同じ枝は前の参照のままにする", () => {
    const previous = { name: { value: "灯", counter: { text: "1/10" } }, memo: { value: "メモ" } };
    const next = { name: { value: "灯里", counter: { text: "2/10" } }, memo: { value: "メモ" } };
    const shared = share(previous, next);
    expect(shared).toEqual(next);
    expect(shared).not.toBe(previous);
    expect(shared.memo).toBe(previous.memo);
    expect(shared.name).toBe(next.name);
  });

  it("配列は、長さが違っても、同じ位置の同じ中身を使い回す", () => {
    const previous = [{ id: 1 }, { id: 2 }];
    const next = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const shared = share(previous, next);
    expect(shared).toEqual(next);
    expect(shared[0]).toBe(previous[0]);
    expect(shared[1]).toBe(previous[1]);
    expect(share(next, [{ id: 1 }])).toEqual([{ id: 1 }]);
  });

  it("キーが増えた・減った・undefined になったものは、同じとみなさない", () => {
    expect(share({ a: 1 }, { a: 1, b: 2 })).toEqual({ a: 1, b: 2 });
    expect(share({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
    const missing = { a: 1 };
    const present: { a: number; b?: number } = { a: 1, b: undefined };
    expect(share(missing, present)).toBe(present);
    expect(share({ a: 1, c: undefined }, present)).toBe(present);
    expect(share([1, 2], { 0: 1, 1: 2 })).toEqual({ 0: 1, 1: 2 });
  });

  it("渡した値は書き換えない（凍らせた値でも使える）", () => {
    const previous = deepFreeze({ rows: [{ id: 1, tags: ["a"] }], note: "前" });
    const next = deepFreeze({ rows: [{ id: 1, tags: ["a"] }], note: "次" });
    const shared = share(previous, next);
    expect(shared).toEqual(next);
    expect(shared.rows).toBe(previous.rows);
  });

  it("配列と素のオブジェクトのほかは、同じ参照のときだけ同じとみなす", () => {
    const when = new Date(0);
    expect(share({ when: new Date(0) }, { when }).when).toBe(when);
    expect(share({ when }, { when })).toEqual({ when });
    expect(share(null, { a: 1 })).toEqual({ a: 1 });
    expect(share({ a: 1 }, null)).toBeNull();
    expect(share("a", "a")).toBe("a");
  });
});

describe("perArguments（引数が前と同じなら、前の結果を返す）", () => {
  it("引数がどれか変わったときだけ計算し直す", () => {
    let calls = 0;
    const sum = perArguments((left: number, right: number) => {
      calls += 1;
      return { total: left + right };
    });
    const first = sum(1, 2);
    expect(sum(1, 2)).toBe(first);
    expect(calls).toBe(1);
    expect(sum(1, 3)).toEqual({ total: 4 });
    expect(sum(1, 2)).toEqual({ total: 3 });
    expect(calls).toBe(3);
  });
});

function richCast() {
  const aoi = {
    ...createEmptyMember(),
    name: "葵",
    profile: "妹。",
    toneExamples: [{ situation: "朝", example: "おはよう" }],
    avatar: { file: "images/member-02-a.jpg", width: 400, height: 400, bytes: 2048 },
  };
  const saku = { ...createEmptyMember(), name: "朔", profile: "幼なじみ。" };
  return castNamed("灯里", {
    tagline: "雨の日だけ開く古書店",
    situation: "{{user}} が店に来た。",
    members: [aoi, saku],
    toneExamples: [
      { situation: "雨の日", example: "……いらっしゃい" },
      { situation: "晴れの日", example: "" },
    ],
    introScript: [
      { kind: "narration", text: "雨。", speakerId: null },
      { kind: "speech", text: "いらっしゃい。", speakerId: aoi.id },
    ],
    recommendedPersonas: [{ ...createEmptyPersona(), name: "アキ", tagline: "同級生" }],
    affinity: {
      default: createDefaultAffinityConfig(),
      overrides: {
        [AFFINITY_BASE_SUBJECT]: { ...createDefaultAffinityConfig(), enabled: false },
        [aoi.id]: { ...createDefaultAffinityConfig(), itemName: "信頼" },
      },
    },
    lorebooks: [{ id: "book", title: "古書店の町", note: "メモ" }],
    tags: ["古書店", ""],
    gallery: [
      {
        file: "images/gallery-01-a.jpg",
        width: 10,
        height: 20,
        bytes: 100,
        id: "g1",
        blurred: true,
      },
    ],
    cover: { file: "images/cover-a.jpg", width: 900, height: 1200, bytes: 4096 },
    hook: "……で、話って何？",
    playGuide: { ...createEmptyPlayGuide(), world: { text: "雨の降る港町", hidden: false } },
  });
}

function editorOf(vm: RootVM): EditorVM {
  if (vm.workspace.kind !== "editor") throw new Error("編集画面を開いていません");
  return vm.workspace.editor;
}

function characterSheet(vm: RootVM) {
  const { panel } = editorOf(vm);
  if (panel.tab !== "character") throw new Error("キャラクターのタブを開いていません");
  return panel.vm.sheet;
}

async function answerCopies(world: World): Promise<void> {
  while (world.pending().includes("copyText")) world.take("copyText").resolve(undefined);
  while (world.pending().includes("writeCopyLog")) world.take("writeCopyLog").resolve(undefined);
  await world.flush();
}

describe("画面のモデルの使い回し", () => {
  it("1 文字打っても、一覧と、書き換えていない欄のモデルは前と同じ参照のまま", async () => {
    const world = await started([{ name: "灯里" }, { name: "葵" }]);
    await opened(world, "cast-0", richCast());
    const present = createRootPresenter();
    const before = present(world.mediator.getState());
    expect(present(world.mediator.getState())).toBe(before);

    world.dispatch({ type: "input", path: ["cast", "memo"], value: "あとで直す" });
    const afterMemo = present(world.mediator.getState());
    expect(afterMemo).toEqual(presentRoot(world.mediator.getState()));
    expect(editorOf(afterMemo).panel).toBe(editorOf(before).panel);
    expect(editorOf(afterMemo).checks).toBe(editorOf(before).checks);

    world.dispatch({ type: "input", path: ["cast", "persona"], value: "古書店の店主。" });
    const after = present(world.mediator.getState());
    expect(after).toEqual(presentRoot(world.mediator.getState()));
    expect(after.sidebar).toBe(afterMemo.sidebar);
    expect(characterSheet(after).profile).not.toBe(characterSheet(before).profile);
    expect(characterSheet(after).name).toBe(characterSheet(before).name);
    expect(characterSheet(after).partner).toBe(characterSheet(before).partner);
    expect(characterSheet(after).tones).toBe(characterSheet(before).tones);
  });

  it("使い回しても、いちから作り直したときと中身は変わらない（いろいろな操作を続けても）", async () => {
    const world = await started([{ name: "灯里", tagline: "雨の日だけ開く" }, { name: "葵" }]);
    await opened(world, "cast-0", richCast());
    const present = createRootPresenter();
    const members = () => world.session().doc.members;
    const aoi = members()[0]?.id as string;
    const steps: (() => AppEvent | AppEvent[])[] = [
      () => ({ type: "input", path: ["cast", "name"], value: "灯里さん" }),
      () => ({ type: "input", path: ["cast", "persona"], value: "店主。".repeat(40) }),
      () => ({
        type: "input",
        path: ["cast", "partnerSettings", "dailyRoutine"],
        value: "朝は7時。",
      }),
      () => ({ type: "input", path: ["cast", "toneExamples", 1, "example"], value: "まぶしい" }),
      () => ({ type: "add", path: ["cast", "toneExamples"] }),
      () => ({ type: "move", path: ["cast", "toneExamples", 0], offset: 1 }),
      () => ({ type: "editor/character", id: aoi }),
      () => ({ type: "input", path: ["members", aoi, "profile"], value: "妹。読書が好き。" }),
      () => ({ type: "input", path: ["members", aoi, "name"], value: "" }),
      () => ({ type: "input", path: ["members", aoi, "name"], value: "葵" }),
      () => ({ type: "add", path: ["members"] }),
      () => ({ type: "editor/tab", tab: "experience" }),
      () => ({ type: "input", path: ["cast", "situation"], value: "夜の古書店。" }),
      () => ({ type: "input", path: ["intro", 0, "text"], value: "雨が強くなる。" }),
      () => ({ type: "input", path: ["intro", 1, "role"], value: "speech:" }),
      () => ({ type: "add", path: ["intro"] }),
      () => ({ type: "input", path: ["playGuide", "summary", "text"], value: "あらすじ" }),
      () => ({ type: "check", path: ["playGuide", "summary", "hidden"], checked: true }),
      () => ({ type: "add", path: ["personas"] }),
      () => ({ type: "editor/tab", tab: "affinity" }),
      () => ({ type: "editor/subject", key: aoi }),
      () => ({ type: "input", path: ["affinity", aoi, "itemName"], value: "なつき度" }),
      () => ({ type: "editor/stage", index: 1 }),
      () => ({
        type: "input",
        path: ["affinity", aoi, "stages", 1, "speechText"],
        value: "くだけて話す",
      }),
      () => ({ type: "input", path: ["affinity", aoi, "stages", 2, "startValue"], value: "10" }),
      () => ({ type: "commit", path: ["affinity", aoi, "stages", 2, "startValue"] }),
      () => ({ type: "input", path: ["affinity", "default", "minValue"], value: "5" }),
      () => ({
        type: "check",
        path: ["affinity", AFFINITY_BASE_SUBJECT, "disabled"],
        checked: false,
      }),
      () => ({ type: "editor/tab", tab: "lorebook" }),
      () => ({ type: "input", path: ["lorebooks", "book", "title"], value: "港町の本" }),
      () => ({ type: "editor/tab", tab: "publish" }),
      () => ({ type: "input", path: ["tags", 1], value: "雨" }),
      () => ({ type: "check", path: ["gallery", "g1", "blurred"], checked: false }),
      () => ({ type: "check", path: ["cast", "public"], checked: true }),
      () => ({ type: "editor/tab", tab: "transfer" }),
      () => ({ type: "copy", path: ["cast", "name"] }),
      () => ({ type: "transfer/next" }),
      () => ({ type: "mark", path: ["cast", "public"], done: true }),
      () => ({ type: "editor/tab", tab: "character" }),
      () => ({ type: "input", path: ["cast", "name"], value: "灯里" }),
      () => ({ type: "editor/tab", tab: "transfer" }),
      () => ({ type: "input", path: ["cast", "mode"], value: "chat" }),
      () => ({ type: "editor/tab", tab: "experience" }),
      () => ({ type: "input", path: ["intro", "first", "text"], value: "やあ。" }),
      () => ({ type: "input", path: ["cast", "mode"], value: "story" }),
      () => ({ type: "remove", path: ["tags", 0] }),
      () => [
        { type: "remove", path: ["members", aoi] },
        { type: "dialog/choose", choice: "remove" },
      ],
      () => ({ type: "library/query", value: "葵" }),
      () => ({ type: "clock", now: world.now + 3_600_000 }),
      () => ({ type: "editor/checks", open: true }),
      () => ({ type: "editor/tab", tab: "memo" }),
      () => ({ type: "input", path: ["cast", "memo"], value: "見直す" }),
    ];
    let changes = 0;
    let previous = present(world.mediator.getState());
    await steps.reduce(async (earlier, step) => {
      await earlier;
      for (const event of [step()].flat()) world.dispatch(event);
      await answerCopies(world);
      const state = world.mediator.getState();
      const vm = present(state);
      expect(vm).toEqual(presentRoot(structuredClone(state)));
      if (vm !== previous) changes += 1;
      previous = vm;
    }, Promise.resolve());
    expect(changes).toBeGreaterThan(steps.length - 6);
    expect(world.session().doc.members.map((member) => member.name)).toEqual(["朔", ""]);
  });
});
