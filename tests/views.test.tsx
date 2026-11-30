import {
  AFFINITY_BASE_SUBJECT,
  createDefaultAffinityConfig,
  createEmptyMember,
  createEmptyPersona,
  createEmptyPlayGuide,
} from "@shared/cast";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ViewTab } from "../src/renderer/src/app/types";
import { Root } from "../src/renderer/src/views/Root";
import { type World, castNamed, loadedCast, mcpInfo, opened, started } from "./helpers/world";

const TABS: ViewTab[] = [
  "character",
  "experience",
  "affinity",
  "lorebook",
  "publish",
  "memo",
  "transfer",
];

function richCast() {
  const aoi = {
    ...createEmptyMember(),
    name: "葵",
    profile: "妹。",
    avatar: { file: "images/member-02-a.jpg", width: 400, height: 400, bytes: 2048 },
  };
  const nameless = { ...createEmptyMember(), toneExamples: [{ situation: "朝", example: "" }] };
  const config = createDefaultAffinityConfig();
  return castNamed("灯里", {
    tagline: "雨の日だけ開く古書店",
    situation: "{{user}} が店に来た。",
    members: [aoi, nameless],
    toneExamples: [{ situation: "雨の日", example: "……いらっしゃい" }],
    introScript: [
      { kind: "narration", text: "雨。", speakerId: null },
      { kind: "speech", text: "いらっしゃい。", speakerId: aoi.id },
      { kind: "speech", text: "", speakerId: null },
    ],
    recommendedPersonas: [
      { ...createEmptyPersona(), name: "アキ", tagline: "同級生" },
      { ...createEmptyPersona(), useViewerName: true },
    ],
    affinity: {
      default: config,
      overrides: {
        [AFFINITY_BASE_SUBJECT]: { ...createDefaultAffinityConfig(), enabled: false },
        [aoi.id]: { ...createDefaultAffinityConfig(), itemName: "" },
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
    zetterUrl: "https://z-etter.com/cast/1",
    playGuide: {
      ...createEmptyPlayGuide(),
      world: { text: "雨の降る港町", hidden: false },
      gimmick: { text: "合言葉がある", hidden: true },
    },
  });
}

function occurrences(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}

function publishPreview(world: World) {
  const { workspace } = world.vm();
  if (workspace.kind !== "editor" || workspace.editor.panel.tab !== "publish")
    throw new Error("見た目・公開のタブを開いていません");
  return workspace.editor.panel.vm.preview;
}

describe("画面の部品", () => {
  it("最初の画面と一覧を描ける", async () => {
    const world = await started([{ name: "灯里", tagline: "雨の日だけ開く" }]);
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("キャストを、手元で育てる。");
    expect(html).toContain("雨の日だけ開く");
  });

  it("どのタブも、いろいろな中身で描ける（ストーリー・雑談）", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    for (const mode of ["story", "chat"] as const) {
      world.dispatch({ type: "input", path: ["cast", "mode"], value: mode });
      for (const tab of TABS) {
        world.dispatch({ type: "editor/tab", tab });
        const html = renderToString(<Root mediator={world.mediator} />);
        expect(html).toContain('role="tabpanel"');
      }
    }
  });

  it("体験設定に、イントロの合計と遊び方シート（書いた欄の数・隠しておく）を描く", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    world.dispatch({ type: "editor/tab", tab: "experience" });
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("合計 9/12,000字");
    expect(html).toContain("遊び方シート");
    expect(html).toContain("2項目");
    expect(html).toContain("最初にできること（1行に1つ）");
    expect(html).toMatch(/maxlength="600"/iu);
    expect(html.match(/隠しておく/gu)).toHaveLength(7);
    world.dispatch({ type: "input", path: ["cast", "mode"], value: "chat" });
    const chat = renderToString(<Root mediator={world.mediator} />);
    expect(chat).toContain("遊び方シート");
    expect(chat).not.toContain("/12,000字");
  });

  it("登場人物・好感度の個別設定・開いた段階・確かめのダイアログ・知らせも描ける", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    const aoi = world.session().doc.members[0]?.id as string;
    world.dispatch({ type: "editor/character", id: aoi });
    expect(renderToString(<Root mediator={world.mediator} />)).toContain("葵を削除");
    world.dispatch({ type: "editor/tab", tab: "affinity" });
    for (const key of ["default", AFFINITY_BASE_SUBJECT, aoi]) {
      world.dispatch({ type: "editor/subject", key });
      world.dispatch({ type: "editor/stage", index: 1 });
      expect(renderToString(<Root mediator={world.mediator} />)).toContain("好感度の設定対象");
    }
    world.dispatch({ type: "remove", path: ["tags", 0] });
    world.dispatch({ type: "remove", path: ["members", aoi] });
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("<dialog");
    expect(html).toContain("元に戻す");
  });

  it("保存したキャストにだけ削除のボタンを描き、確かめのダイアログも描ける", async () => {
    const world = await started([{ name: "灯里" }]);
    const button = "このキャストを、フォルダごとゴミ箱に移します";
    world.dispatch({ type: "library/new" });
    expect(renderToString(<Root mediator={world.mediator} />)).not.toContain(button);
    await opened(world, "cast-0", castNamed("灯里"));
    expect(renderToString(<Root mediator={world.mediator} />)).toContain(button);
    world.dispatch({ type: "editor/delete" });
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("「灯里」を削除しますか？");
    expect(html).toContain("ゴミ箱に移す");
  });

  it("設定のダイアログと、一覧の下の MCP サーバーの様子を描ける", async () => {
    const running = mcpInfo(
      { enabled: true },
      { state: "running", url: "http://127.0.0.1:23110/mcp" },
    );
    const world = await started([], running);
    expect(renderToString(<Root mediator={world.mediator} />)).toContain(
      "MCP サーバー: ポート 23110 で待ち受け中",
    );
    world.dispatch({ type: "settings/open" });
    world.take("getMcp").resolve(running);
    await world.flush();
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("<dialog");
    expect(html).toContain("MCP サーバーを使う");
    expect(html).toContain('value="23110"');
    expect(html).toContain('value="http://127.0.0.1:23110/mcp"');
    expect(html).toContain("この設定にする");
  });

  it("登場人物に取り込むボタンとダイアログ、人数の注意を描ける", async () => {
    const world = await started([{ name: "灯", tagline: "霧の喫茶室" }, { name: "桃" }]);
    await opened(world, "cast-1", castNamed("桃"));
    const initial = renderToString(<Root mediator={world.mediator} />);
    expect(initial).toContain("保存したキャストから追加");
    expect(initial).not.toContain("実験的");

    for (let count = 0; count < 3; count += 1) world.dispatch({ type: "add", path: ["members"] });
    const crowded = renderToString(<Root mediator={world.mediator} />);
    expect(crowded).toContain("保存したキャストから取り込む");
    expect(crowded).toContain(
      "登場人物が3人以上いるキャストは、Zetter では実験的です。口調や一人称がまれに不安定になります。",
    );
    expect(crowded).not.toContain("登場人物は本人を含めて10人までです。");
    for (let count = 3; count < 9; count += 1) world.dispatch({ type: "add", path: ["members"] });
    expect(renderToString(<Root mediator={world.mediator} />)).toContain(
      "登場人物は本人を含めて10人までです。",
    );

    world.dispatch({
      type: "member/import-open",
      target: world.session().doc.members[0]?.id ?? null,
    });
    const dialog = renderToString(<Root mediator={world.mediator} />);
    expect(dialog).toContain("<dialog");
    expect(dialog).toContain("「2人目」に写します");
    expect(dialog).toContain("霧の喫茶室");
    world.dispatch({ type: "member/import-pick", folder: "cast-0" });
    expect(renderToString(<Root mediator={world.mediator} />)).toContain("読み込み中…");
  });

  it("見た目・公開に、完成のときの選び方のメモと、ライブ配信の許可を描く", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", castNamed("灯里"));
    world.dispatch({ type: "editor/tab", tab: "publish" });
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("「公開して完成」と「非公開のまま完成」のどちらを選ぶかのメモです。");
    expect(html).toContain("ライブ配信を許可");
    expect(html).toContain("設定の公開範囲・ライブ配信・ページに出す情報");
  });

  it("取り込める保存したキャストがなければ、そう書く", async () => {
    const world = await started([{ name: "桃" }]);
    await opened(world, "cast-0", castNamed("桃"));
    world.dispatch({ type: "member/import-open", target: null });
    expect(renderToString(<Root mediator={world.mediator} />)).toContain(
      "ほかに保存したキャストがありません。",
    );
  });

  it("見出しを出さない欄は、空でも書いてあっても、入力欄を同じ入れ物に描く（1 文字目で作り直さない #19）", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    for (const mode of ["story", "chat"] as const) {
      world.dispatch({ type: "input", path: ["cast", "mode"], value: mode });
      for (const tab of ["experience", "publish"] as const) {
        world.dispatch({ type: "editor/tab", tab });
        const html = renderToString(<Root mediator={world.mediator} />);
        const hiddenLabels = occurrences(html, /class="field-label visually-hidden"/gu);
        expect(hiddenLabels).toBeGreaterThan(0);
        expect(occurrences(html, /<div class="field-row"><(?:input|textarea) /gu)).toBe(
          hiddenLabels,
        );
      }
    }
    const publish = renderToString(<Root mediator={world.mediator} />);
    expect(publish).toMatch(
      /<div class="field-row"><input[^>]*value="古書店"[^>]*\/><button[^>]*class="copy-button/u,
    );
    expect(publish).toMatch(/<div class="field-row"><input[^>]*value=""[^>]*\/><\/div>/u);
  });

  it("ギャラリーの画像は、絵の枠の中に外すボタンを描く（下の欄に並べて隠さない #19）", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    world.dispatch({ type: "editor/tab", tab: "publish" });
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toMatch(
      /<div class="gallery-frame">(?:<img[^>]*>)?<button[^>]*class="gallery-remove"[^>]*aria-label="ギャラリー画像1を外す"/u,
    );
    const caption = /<figcaption>(.*?)<\/figcaption>/su.exec(html)?.[1] ?? "";
    expect(caption).toContain("1. 10×20");
    expect(caption).toContain("ぼかす");
    expect(caption).toContain("ギャラリー画像1をフォルダで見る");
    expect(caption).toContain("場所をコピー");
    expect(caption).not.toContain("を外す");
  });

  it("体験設定の欄を、Zetter のいまの呼び名（タイトル）で描く", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    world.dispatch({ type: "editor/tab", tab: "experience" });
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toMatch(/<label[^>]*>タイトル<\/label>/u);
    expect(html).toContain('placeholder="一覧の見出しに出る、この物語の名前"');
    expect(html).toContain("キャラの名前とは別です。");
    expect(html).not.toMatch(/<label[^>]*>キャッチコピー<\/label>/u);
    expect(html).toMatch(/<label[^>]*>いまの状況<\/label>/u);
    expect(html).toContain("「プロット設定」");
  });

  it("一覧カードの見え方は、タイトルを見出しにして、一言セリフ（なければ名前）を添える", async () => {
    const world = await started([{ name: "灯里" }]);
    await opened(world, "cast-0", richCast());
    world.dispatch({ type: "editor/tab", tab: "publish" });
    expect(renderToString(<Root mediator={world.mediator} />)).toContain(
      '<div class="preview-text"><strong>雨の日だけ開く古書店</strong><span>……で、話って何？</span></div>',
    );
    world.dispatch({ type: "input", path: ["cast", "hook"], value: "" });
    expect(publishPreview(world)).toMatchObject({ title: "雨の日だけ開く古書店", sub: "灯里" });
    world.dispatch({ type: "input", path: ["cast", "mode"], value: "chat" });
    expect(publishPreview(world)).toMatchObject({ title: "灯里", sub: null });
    world.dispatch({ type: "input", path: ["cast", "name"], value: "" });
    expect(publishPreview(world)).toMatchObject({ title: "名前未設定", sub: null });
  });

  it("一覧カードの見え方の絵は、カバーがなければアイコンを使う（ぼかしも、使う絵の設定に合わせる）", async () => {
    const avatar = { file: "images/avatar-a.jpg", width: 400, height: 400, bytes: 1 };
    const cover = { file: "images/cover-a.jpg", width: 900, height: 1200, bytes: 1 };
    const imageUrls = {
      [avatar.file]: "forge-image://avatar",
      [cover.file]: "forge-image://cover",
    };
    const world = await started([{ name: "灯里" }, { name: "葵" }]);
    const open = async (folder: string, patch: Parameters<typeof castNamed>[1]) => {
      world.dispatch({ type: "library/open", folder });
      world
        .take("loadCast")
        .resolve({ ...loadedCast(folder, castNamed("灯里", patch)), imageUrls });
      await world.flush();
      world.dispatch({ type: "editor/tab", tab: "publish" });
    };
    await open("cast-0", { avatar, avatarBlurred: true });
    expect(publishPreview(world)).toMatchObject({ src: "forge-image://avatar", blurred: true });
    await open("cast-1", { avatar, avatarBlurred: true, cover });
    expect(publishPreview(world)).toMatchObject({ src: "forge-image://cover", blurred: false });
  });

  it("切り抜きのダイアログを描ける", async () => {
    const world = await started();
    world.dispatch({ type: "library/new" });
    world.dispatch({
      type: "pick",
      path: ["gallery"],
      files: [
        { name: "a.png", type: "image/png", size: 1 },
        { name: "b.png", type: "image/png", size: 1 },
      ],
    });
    expect(renderToString(<Root mediator={world.mediator} />)).toContain("読み込み中…");
    world.take("read").resolve("data:image/png;base64,AAAA");
    await world.flush();
    const html = renderToString(<Root mediator={world.mediator} />);
    expect(html).toContain("1 / 2枚目");
    expect(html).toContain("この範囲にする");
  });
});
