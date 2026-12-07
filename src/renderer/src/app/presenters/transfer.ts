import { formatCount, utf16Length } from "@shared/text";

import { isZetterUrl } from "../machine";
import { share } from "../memo";
import {
  type TransferItem,
  isCopyable,
  nextTransferItem,
  transferGroups,
  transferStatus,
} from "../transfer";
import type { TransferItemVM, TransferTabVM } from "../viewModels";
import { type Context, flashOf, imageSrc, itemCopyVM } from "./common";

const STATUS_LABELS = {
  skip: "",
  todo: "まだ",
  done: "済み",
  changed: "書き換えあり",
} as const;

const PREVIEW_LENGTH = 140;

function preview(item: TransferItem): string {
  if (item.kind === "image") return item.image ? item.image.file.replace(/^images\//u, "") : "";
  const flat = item.value.replace(/\s+/gu, " ").trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH)}…` : flat;
}

type Fixed = Omit<TransferItemVM, "status" | "statusLabel" | "copy" | "thumbnail" | "flash">;

function fixedParts(item: TransferItem): Fixed {
  return {
    key: item.key,
    path: item.path,
    label: item.label,
    kind: item.kind,
    preview: preview(item),
    length: item.kind === "text" && !item.skip ? `${formatCount(utf16Length(item.value))}字` : null,
    skipLabel:
      item.skip === "empty" ? "空（何もしない）" : item.skip === "default" ? "既定のまま" : null,
    notes: item.notes,
    canShowFile: item.kind === "image" && isCopyable(item),
  };
}

const shownItems = new WeakMap<TransferItem, TransferItemVM>();

function itemVM(ctx: Context, item: TransferItem): TransferItemVM {
  const shown = shownItems.get(item);
  const status = transferStatus(item, ctx.session.copyLog);
  const copy = share(shown?.copy, isCopyable(item) ? itemCopyVM(ctx, item) : null);
  const thumbnail = item.kind === "image" ? imageSrc(ctx.session, item.image) : null;
  const flash = flashOf(ctx, item.key);
  if (
    shown &&
    shown.status === status &&
    shown.copy === copy &&
    shown.thumbnail === thumbnail &&
    shown.flash === flash
  )
    return shown;
  const fixed: Fixed = shown ?? fixedParts(item);
  const vm = { ...fixed, status, statusLabel: STATUS_LABELS[status], copy, thumbnail, flash };
  shownItems.set(item, vm);
  return vm;
}

export function presentTransfer(ctx: Context): TransferTabVM {
  const groups = transferGroups(ctx.doc).map((group) => {
    const sections: TransferTabVM["groups"][number]["sections"] = [];
    for (const item of group.items) {
      let section = sections.at(-1);
      if (!section || section.title !== item.section) {
        section = { title: item.section, items: [] };
        sections.push(section);
      }
      section.items.push(itemVM(ctx, item));
    }
    return { title: group.title, tab: group.tab, sections };
  });
  const statuses = groups.flatMap((group) =>
    group.sections.flatMap((section) => section.items.map((item) => item.status)),
  );
  const total = statuses.filter((status) => status !== "skip").length;
  const done = statuses.filter((status) => status === "done").length;
  const changed = statuses.filter((status) => status === "changed").length;
  const next = nextTransferItem(ctx.doc, ctx.session.copyLog);
  return {
    progress: {
      done,
      total,
      changed,
      text:
        changed > 0
          ? `${total}項目のうち${done}項目が済み、${changed}項目はコピーしたあとに書き換えています。`
          : `${total}項目のうち${done}項目が済んでいます。`,
    },
    next: next ? { label: next.label } : null,
    openLabel: isZetterUrl(ctx.doc.zetterUrl.trim())
      ? "Zetter のこのキャストのページを開く"
      : "Zetter を開く",
    groups,
    shortcut: "Ctrl+Shift+C",
  };
}
