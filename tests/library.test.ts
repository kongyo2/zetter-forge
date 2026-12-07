import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  type CastDocument,
  createEmptyCast,
  createEmptyMember,
  createEmptyPlayGuide,
} from "@shared/cast";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CAST_MISSING,
  castFilePath,
  castImagePath,
  deleteCast,
  listCasts,
  loadCast,
  readCastImage,
  sanitizeFolderName,
  saveCast,
  writeCopyLog,
} from "../src/main/library";

const JPEG_A = `data:image/jpeg;base64,${Buffer.from("fake-jpeg-a").toString("base64")}`;
const JPEG_B = `data:image/jpeg;base64,${Buffer.from("fake-jpeg-b").toString("base64")}`;

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "zetter-forge-"));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

function readsOf(part: string): () => number {
  const read = vi.spyOn(fs, "readFile");
  return () => read.mock.calls.filter(([file]) => String(file).includes(part)).length;
}

function castWithImages(): CastDocument {
  const doc = createEmptyCast();
  doc.name = "灯里";
  doc.persona = "古書店の店主。";
  doc.avatar = { file: "pending:a", width: 400, height: 400, bytes: 0 };
  const member = { ...createEmptyMember(), name: "葵" };
  member.avatar = { file: "pending:m", width: 400, height: 400, bytes: 0 };
  doc.members = [member];
  doc.gallery = [{ file: "pending:g", width: 10, height: 20, bytes: 0, id: "g1", blurred: true }];
  return doc;
}

async function filesIn(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir)).sort();
  } catch {
    return [];
  }
}

describe("saveCast", () => {
  it("新しいキャストのフォルダを作り、保存前の画像をハッシュ入りの名前で書き出す", async () => {
    const saved = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A, "pending:m": JPEG_B, "pending:g": JPEG_A },
      now: new Date("2026-10-21T00:00:00.000Z"),
    });
    expect(saved.folder).toMatch(/^灯里-[0-9a-f]{8}$/u);
    const images = await filesIn(path.join(root, saved.folder, "images"));
    expect(images).toHaveLength(3);
    expect(images.find((name) => name.startsWith("avatar-"))).toMatch(
      /^avatar-[0-9a-f]{12}\.jpg$/u,
    );
    expect(images.some((name) => name.startsWith("member-02-"))).toBe(true);
    expect(images.some((name) => name.startsWith("gallery-01-"))).toBe(true);
    expect(saved.doc.avatar?.file).toMatch(/^images\/avatar-/u);
    expect(saved.doc.avatar?.bytes).toBe(Buffer.from("fake-jpeg-a").length);
    expect(saved.doc.gallery[0]).toMatchObject({ id: "g1", blurred: true, width: 10, height: 20 });
    expect(saved.replacedImages["pending:a"]?.file).toBe(saved.doc.avatar?.file);
    expect(saved.doc.updatedAt).toBe("2026-10-21T00:00:00.000Z");
    const onDisk = JSON.parse(
      await fs.readFile(path.join(root, saved.folder, "cast.json"), "utf8"),
    );
    expect(onDisk).toEqual(saved.doc);
  });

  it("dataURL が届かなかった画像は参照ごと外す", async () => {
    const saved = await saveCast(root, { folder: null, doc: castWithImages(), pendingImages: {} });
    expect(saved.doc.avatar).toBeNull();
    expect(saved.doc.members[0]?.avatar).toBeNull();
    expect(saved.doc.gallery).toEqual([]);
  });

  it("保存のたびに前の版を history に残し、どこからも参照されない画像を消す", async () => {
    const first = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A, "pending:m": JPEG_A, "pending:g": JPEG_A },
    });
    const dir = path.join(root, first.folder);
    const second = await saveCast(root, {
      folder: first.folder,
      doc: { ...first.doc, avatar: { file: "pending:new", width: 400, height: 400, bytes: 0 } },
      pendingImages: { "pending:new": JPEG_B },
    });
    expect(await filesIn(path.join(dir, "history"))).toHaveLength(1);
    expect(
      (await filesIn(path.join(dir, "images"))).filter((name) => name.startsWith("avatar-")),
    ).toHaveLength(2);
    await fs.rm(path.join(dir, "history"), { recursive: true });
    await saveCast(root, {
      folder: second.folder,
      doc: { ...second.doc, memo: "更新" },
      pendingImages: {},
    });
    expect(
      (await filesIn(path.join(dir, "images"))).filter((name) => name.startsWith("avatar-")),
    ).toHaveLength(1);
  });

  it("画像を替えていない保存では、前の版を読み直さない", async () => {
    let current = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A, "pending:m": JPEG_A, "pending:g": JPEG_A },
      now: new Date("2026-10-01T00:00:00.000Z"),
    });
    current = await saveCast(root, {
      folder: current.folder,
      doc: { ...current.doc, memo: "1" },
      pendingImages: {},
      now: new Date("2026-10-01T00:01:00.000Z"),
    });
    const historyReads = readsOf(`${path.sep}history${path.sep}`);
    const saved = await saveCast(root, {
      folder: current.folder,
      doc: { ...current.doc, memo: "2" },
      pendingImages: {},
      now: new Date("2026-10-01T00:02:00.000Z"),
    });
    expect(historyReads()).toBe(0);
    const dir = path.join(root, saved.folder);
    expect(await filesIn(path.join(dir, "history"))).toHaveLength(2);
    expect(await filesIn(path.join(dir, "images"))).toHaveLength(3);
  });

  it("前の版が使っている画像は残し、その版が history から消えたら画像も消す", async () => {
    const start = Date.parse("2026-10-01T00:00:00.000Z");
    const at = (minutes: number) => new Date(start + minutes * 60_000);
    let current = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A, "pending:m": JPEG_A, "pending:g": JPEG_A },
      now: at(0),
    });
    const dir = path.join(root, current.folder);
    const oldAvatar = path.basename(current.doc.avatar?.file ?? "");
    current = await saveCast(root, {
      folder: current.folder,
      doc: { ...current.doc, avatar: { file: "pending:new", width: 400, height: 400, bytes: 0 } },
      pendingImages: { "pending:new": JPEG_B },
      now: at(1),
    });
    const newAvatar = path.basename(current.doc.avatar?.file ?? "");
    expect(newAvatar).not.toBe(oldAvatar);
    const later = Array.from({ length: 29 }, (_, index) => index + 2);
    await later.reduce(async (earlier, minutes) => {
      await earlier;
      current = await saveCast(root, {
        folder: current.folder,
        doc: { ...current.doc, memo: `rev-${minutes}` },
        pendingImages: {},
        now: at(minutes),
      });
    }, Promise.resolve());
    expect(await filesIn(path.join(dir, "history"))).toHaveLength(30);
    expect(await filesIn(path.join(dir, "images"))).toContain(oldAvatar);
    current = await saveCast(root, {
      folder: current.folder,
      doc: { ...current.doc, memo: "rev-31" },
      pendingImages: {},
      now: at(31),
    });
    const images = await filesIn(path.join(dir, "images"));
    expect(await filesIn(path.join(dir, "history"))).toHaveLength(30);
    expect(images).not.toContain(oldAvatar);
    expect(images).toContain(newAvatar);
    expect(images).toHaveLength(3);
  });

  it("前の版を何度確かめても、変わっていない版は 1 度しか読まない（書き換えられた版は読み直す）", async () => {
    const start = Date.parse("2026-10-01T00:00:00.000Z");
    const at = (minutes: number) => new Date(start + minutes * 60_000);
    let current = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A, "pending:m": JPEG_A, "pending:g": JPEG_A },
      now: at(0),
    });
    const dir = path.join(root, current.folder);
    const oldAvatar = path.basename(current.doc.avatar?.file ?? "");
    const save = async (minutes: number, patch: Partial<CastDocument>, images = {}) => {
      current = await saveCast(root, {
        folder: current.folder,
        doc: { ...current.doc, ...patch },
        pendingImages: images,
        now: at(minutes),
      });
    };
    await save(
      1,
      { avatar: { file: "pending:new", width: 400, height: 400, bytes: 0 } },
      { "pending:new": JPEG_B },
    );
    const [firstSnapshot] = await filesIn(path.join(dir, "history"));
    const snapshot = path.join(dir, "history", firstSnapshot ?? "");
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(snapshot, past, past);
    await save(2, { memo: "2" });
    const snapshotReads = readsOf(firstSnapshot ?? "");
    await save(3, { memo: "3" });
    await save(4, { memo: "4" });
    expect(snapshotReads()).toBe(0);
    expect(await filesIn(path.join(dir, "images"))).toContain(oldAvatar);

    const rewritten = JSON.parse(await fs.readFile(snapshot, "utf8")) as CastDocument;
    await fs.writeFile(snapshot, JSON.stringify({ ...rewritten, avatar: null }), "utf8");
    await save(5, { memo: "5" });
    expect(await filesIn(path.join(dir, "images"))).not.toContain(oldAvatar);
  });

  it("知らないキーを保存しても読み込んでも残す", async () => {
    const doc = { ...createEmptyCast(), name: "未来", futureField: { nested: [1, 2] } };
    const saved = await saveCast(root, { folder: null, doc, pendingImages: {} });
    const loaded = await loadCast(root, saved.folder);
    expect((loaded.doc as unknown as Record<string, unknown>).futureField).toEqual({
      nested: [1, 2],
    });
  });

  it("遊び方シートのない前の版のファイルは、開いても書き換えず、保存してもほかの中身はそのまま", async () => {
    const { playGuide: _, ...older } = { ...createEmptyCast(), name: "灯里", persona: "店主。" };
    const folder = "灯里-older";
    const file = path.join(root, folder, "cast.json");
    const text = `${JSON.stringify(older, null, 2)}\n`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text, "utf8");

    const loaded = await loadCast(root, folder);
    expect(loaded.doc.playGuide).toEqual(createEmptyPlayGuide());
    expect(loaded.notices).toEqual([]);
    expect(await fs.readFile(file, "utf8")).toBe(text);

    const saved = await saveCast(root, { folder, doc: loaded.doc, pendingImages: {} });
    const {
      playGuide,
      updatedAt: _updatedAt,
      ...rest
    } = JSON.parse(await fs.readFile(file, "utf8"));
    const { updatedAt: _olderUpdatedAt, ...olderRest } = older;
    expect(rest).toEqual(olderRest);
    expect(playGuide).toEqual(createEmptyPlayGuide());
    expect(saved.doc.formatVersion).toBe(older.formatVersion);
    const history = await filesIn(path.join(root, folder, "history"));
    expect(history).toHaveLength(1);
    expect(
      await fs.readFile(path.join(root, folder, "history", history[0] as string), "utf8"),
    ).toBe(text);
  });

  it("ライブ配信の許可のない前の版のファイルは、オフとして読み、保存すると liveAllowed が加わるだけ", async () => {
    const { liveAllowed: _, ...older } = { ...createEmptyCast(), name: "灯里", persona: "店主。" };
    const folder = "灯里-0.4";
    const file = path.join(root, folder, "cast.json");
    const text = `${JSON.stringify(older, null, 2)}\n`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text, "utf8");

    const loaded = await loadCast(root, folder);
    expect(loaded.doc.liveAllowed).toBe(false);
    expect(await fs.readFile(file, "utf8")).toBe(text);

    await saveCast(root, { folder, doc: loaded.doc, pendingImages: {} });
    const {
      liveAllowed,
      updatedAt: _updatedAt,
      ...rest
    } = JSON.parse(await fs.readFile(file, "utf8"));
    const { updatedAt: _olderUpdatedAt, ...olderRest } = older;
    expect(rest).toEqual(olderRest);
    expect(liveAllowed).toBe(false);
  });

  it("新しい版で保存されたファイルには知らせを付ける", async () => {
    const saved = await saveCast(root, {
      folder: null,
      doc: { ...createEmptyCast(), formatVersion: 99 },
      pendingImages: {},
    });
    expect((await loadCast(root, saved.folder)).notices).toHaveLength(1);
  });

  it("見つからないフォルダへの保存は、フォルダがないことが分かるエラー", async () => {
    const saving = saveCast(root, { folder: "ない", doc: createEmptyCast(), pendingImages: {} });
    await expect(saving).rejects.toThrow("キャストのフォルダが見つかりません");
    await expect(saving).rejects.toMatchObject({ code: CAST_MISSING });
    expect(await filesIn(root)).toEqual([]);
  });
});

describe("コピーした記録", () => {
  it("書いた記録を読み込みで返し、壊れた記録は空として読む", async () => {
    const saved = await saveCast(root, { folder: null, doc: castWithImages(), pendingImages: {} });
    expect((await loadCast(root, saved.folder)).copyLog).toEqual({});
    const log = { "cast/name": { hash: "0123abcd", at: "2026-10-21T00:00:00.000Z" } };
    await writeCopyLog(root, saved.folder, log);
    expect((await loadCast(root, saved.folder)).copyLog).toEqual(log);
    await fs.writeFile(path.join(root, saved.folder, "copied.json"), "{ broken");
    expect((await loadCast(root, saved.folder)).copyLog).toEqual({});
  });

  it("続けて書いても、最後に書いた記録が残る", async () => {
    const saved = await saveCast(root, { folder: null, doc: castWithImages(), pendingImages: {} });
    const writes = Array.from({ length: 8 }, (_, index) =>
      writeCopyLog(root, saved.folder, {
        [`cast/${index}`]: { hash: String(index), at: "2026-10-21T00:00:00.000Z" },
      }),
    );
    await Promise.all(writes);
    expect(Object.keys((await loadCast(root, saved.folder)).copyLog)).toEqual(["cast/7"]);
    const names = await filesIn(path.join(root, saved.folder));
    expect(names.filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("ないキャストには書かない", async () => {
    await expect(writeCopyLog(root, "ない", {})).rejects.toMatchObject({ code: CAST_MISSING });
    expect(await filesIn(root)).toEqual([]);
  });
});

describe("画像のファイルの場所", () => {
  it("キャストの images の中のファイルだけ返す", async () => {
    const saved = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A },
    });
    const file = saved.doc.avatar?.file as string;
    expect(await castImagePath(root, saved.folder, file)).toBe(path.join(root, saved.folder, file));
    await expect(castImagePath(root, saved.folder, "cast.json")).rejects.toThrow();
    await expect(castImagePath(root, saved.folder, "images/../cast.json")).rejects.toThrow();
    await expect(castImagePath(root, saved.folder, "images/none.jpg")).rejects.toThrow(
      "見つかりません",
    );
  });
});

describe("画像を読む（ほかのキャストへ取り込むため）", () => {
  it("キャストの images の中の JPEG・PNG・WebP を、dataURL にして返す", async () => {
    const saved = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: {
        "pending:a": JPEG_A,
        "pending:b": JPEG_B,
      },
    });
    const file = saved.doc.avatar?.file as string;
    expect(await readCastImage(root, saved.folder, file)).toBe(JPEG_A);
    const images = path.join(root, saved.folder, "images");
    await fs.writeFile(path.join(images, "extra.PNG"), Buffer.from("png"));
    expect(await readCastImage(root, saved.folder, "images/extra.PNG")).toBe(
      `data:image/png;base64,${Buffer.from("png").toString("base64")}`,
    );
  });

  it("images の外・ほかの形式・5MB を超えるものは読まない", async () => {
    const saved = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: {
        "pending:a": JPEG_A,
        "pending:b": JPEG_B,
      },
    });
    const images = path.join(root, saved.folder, "images");
    await expect(readCastImage(root, saved.folder, "cast.json")).rejects.toThrow();
    await fs.writeFile(path.join(images, "note.gif"), Buffer.from("gif"));
    await expect(readCastImage(root, saved.folder, "images/note.gif")).rejects.toThrow(
      "JPEG・PNG・WebP の画像ではないので読めません。",
    );
    await fs.writeFile(path.join(images, "huge.jpg"), Buffer.alloc(5 * 1024 * 1024 + 1));
    await expect(readCastImage(root, saved.folder, "images/huge.jpg")).rejects.toThrow(
      "画像が5MBより大きいので読めません。",
    );
  });
});

describe("listCasts", () => {
  it("新しい順に並べ、壊れた cast.json は errors に入れる", async () => {
    const older = await saveCast(root, {
      folder: null,
      doc: { ...createEmptyCast(), name: "古い" },
      pendingImages: {},
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    const newer = await saveCast(root, {
      folder: null,
      doc: { ...createEmptyCast(), name: "新しい" },
      pendingImages: {},
      now: new Date("2026-06-01T00:00:00.000Z"),
    });
    await fs.mkdir(path.join(root, "壊れた"));
    await fs.writeFile(path.join(root, "壊れた", "cast.json"), "{ broken");
    await fs.mkdir(path.join(root, "関係ないフォルダ"));
    const listing = await listCasts(root);
    expect(listing.casts.map((cast) => cast.folder)).toEqual([newer.folder, older.folder]);
    expect(listing.errors).toEqual([
      { folder: "壊れた", message: "cast.json が JSON として読めません。" },
    ]);
  });

  async function savedNamed(name: string) {
    const saved = await saveCast(root, {
      folder: null,
      doc: { ...createEmptyCast(), name },
      pendingImages: {},
    });
    return { saved, file: path.join(root, saved.folder, "cast.json") };
  }
  const names = async () => (await listCasts(root)).casts.map((cast) => cast.doc.name);
  const rewrite = async (file: string, from: string, to: string, at: Date) => {
    await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace(from, to), "utf8");
    await fs.utimes(file, at, at);
  };

  it("前に読んでから変わっていない cast.json は、読み直さない", async () => {
    const { file } = await savedNamed("灯里");
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(file, past, past);
    const castReads = readsOf("cast.json");
    expect(await names()).toEqual(["灯里"]);
    expect(await names()).toEqual(["灯里"]);
    expect(await names()).toEqual(["灯里"]);
    expect(castReads()).toBe(1);
  });

  it("書き換わった cast.json は読み直す（大きさが同じでも、更新時刻が違えば読み直す）", async () => {
    const { file } = await savedNamed("灯里");
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(file, past, past);
    expect(await names()).toEqual(["灯里"]);
    await rewrite(file, "灯里", "葵衣", new Date(past.getTime() + 5_000));
    expect(await names()).toEqual(["葵衣"]);
    await rewrite(file, "葵衣", "葵", new Date(past.getTime() + 5_000));
    expect(await names()).toEqual(["葵"]);
  });

  it("書いたばかりの cast.json は覚えない（同じ時刻のうちに書き換えられても、古い中身を出さない）", async () => {
    const { file } = await savedNamed("灯里");
    const now = new Date();
    await fs.utimes(file, now, now);
    expect(await names()).toEqual(["灯里"]);
    await rewrite(file, "灯里", "葵衣", now);
    expect(await names()).toEqual(["葵衣"]);
  });

  it("消えたフォルダは一覧から外し、増えたフォルダと直った cast.json は一覧に足す", async () => {
    const first = await savedNamed("灯里");
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(first.file, past, past);
    expect(await names()).toEqual(["灯里"]);
    const broken = path.join(root, "壊れた", "cast.json");
    await fs.mkdir(path.dirname(broken));
    await fs.writeFile(broken, "{ broken");
    await fs.utimes(broken, past, past);
    expect((await listCasts(root)).errors).toHaveLength(1);
    expect((await listCasts(root)).errors).toHaveLength(1);
    await fs.copyFile(first.file, broken);
    await fs.rm(path.dirname(first.file), { recursive: true });
    const listing = await listCasts(root);
    expect(listing.errors).toEqual([]);
    expect(listing.casts.map((cast) => cast.folder)).toEqual(["壊れた"]);
  });
});

describe("deleteCast", () => {
  it("キャストのフォルダを、画像や前の版も入ったまま丸ごとゴミ箱へ渡す", async () => {
    const first = await saveCast(root, {
      folder: null,
      doc: castWithImages(),
      pendingImages: { "pending:a": JPEG_A },
    });
    await saveCast(root, { folder: first.folder, doc: first.doc, pendingImages: {} });
    const trashed: string[][] = [];
    await deleteCast(root, first.folder, async (dir) => {
      trashed.push([dir, ...(await filesIn(dir))]);
    });
    expect(trashed).toEqual([[path.join(root, first.folder), "cast.json", "history", "images"]]);
  });

  it("cast.json のないフォルダや、保存先そのもの・保存先の外は渡さない", async () => {
    await fs.writeFile(path.join(root, "cast.json"), "{}");
    await fs.mkdir(path.join(root, "関係ないフォルダ"));
    const trashed: string[] = [];
    const trash = async (dir: string) => void trashed.push(dir);
    await Promise.all([
      ...["関係ないフォルダ", "ない"].map((folder) =>
        expect(deleteCast(root, folder, trash)).rejects.toMatchObject({ code: CAST_MISSING }),
      ),
      ...["", ".", "..", "a/b"].map((folder) =>
        expect(deleteCast(root, folder, trash)).rejects.toThrow("フォルダ名が正しくありません"),
      ),
    ]);
    expect(trashed).toEqual([]);
  });
});

describe("パス", () => {
  it("キャストのフォルダの外は指せない", () => {
    expect(() => castFilePath(root, "a", "../b/cast.json")).toThrow();
    expect(() => castFilePath(root, "..", "cast.json")).toThrow();
    expect(() => castFilePath(root, "a/b", "cast.json")).toThrow();
    expect(castFilePath(root, "a", "images/x.jpg")).toBe(path.join(root, "a", "images", "x.jpg"));
  });

  it("Windows で使えない文字と予約名を避ける", () => {
    expect(sanitizeFolderName('a<b>:c"d/e\\f|g?h*i')).toBe("abcdefghi");
    expect(sanitizeFolderName("CON")).toBe("CON_");
    expect(sanitizeFolderName("名前. ")).toBe("名前");
    expect(Array.from(sanitizeFolderName("🌙".repeat(50)))).toHaveLength(40);
  });
});
