import {
  AFFINITY_RANGE_FIELDS,
  AFFINITY_STAGE_FIELDS,
  type AffinityConfig,
  type AffinityStage,
  type CastDocument,
  type CastImage,
  type CastMember,
  type GalleryImage,
  type IntroPart,
  PARTNER_HABIT_CHIPS,
  PARTNER_SETTINGS_FIELDS,
  PARTNER_TIME_CHIPS,
  PLAY_GUIDE_FIELDS,
  type ToneExample,
  createDefaultAffinityConfig,
  createEmptyMember,
  createEmptyPersona,
  createEmptyStage,
  isAffinityPace,
  isFieldKey,
  newId,
  normalizeAffinityConfig,
  removeMember,
  sendableToneExamples,
  sortAffinityStages,
} from "@shared/cast";
import type { ImageKind } from "@shared/images";
import { LIMITS } from "@shared/limits";
import { samePath } from "@shared/path";
import { clipUtf16, formatCount, utf16Length } from "@shared/text";
import {
  limitPartnerSettingsValue,
  settingsUsage,
  toneExamplesLength,
  toneUsage,
} from "@shared/validate";

import { memberLabel } from "./labels";
import {
  AFFINITY_DEFAULT,
  type FocusTarget,
  MAIN_CHARACTER,
  type Path,
  type Selection,
} from "./types";

export const USER_PLACEHOLDER = "{{user}}";

export interface EditOutcome {
  doc: CastDocument;
  focus?: FocusTarget;
  ui?: { character?: string; subject?: string; stage?: number };
  undo?: string;
}

export interface EditRefusal {
  refused: string;
}

export type EditResult = EditOutcome | EditRefusal | null;

export function isRefusal(result: EditResult): result is EditRefusal {
  return !!result && "refused" in result;
}

type Affinity = NonNullable<CastDocument["affinity"]>;

interface CharacterSlot {
  base: Path;
  target: CastDocument | CastMember;
  rest: Path;
}

type CharacterPatch = Partial<
  Pick<CastMember, "name" | "profile" | "partnerSettings" | "toneExamples">
>;

export function characterSlot(doc: CastDocument, path: Path): CharacterSlot | null {
  if (path[0] === "cast") return { base: ["cast"], target: doc, rest: path.slice(1) };
  if (path[0] === "members" && typeof path[1] === "string") {
    const member = doc.members.find((candidate) => candidate.id === path[1]);
    return member ? { base: path.slice(0, 2), target: member, rest: path.slice(2) } : null;
  }
  return null;
}

function withCharacter(
  doc: CastDocument,
  slot: CharacterSlot,
  patch: CharacterPatch,
): CastDocument {
  const { target } = slot;
  if (target === doc) return { ...doc, ...patch };
  const at = doc.members.indexOf(target as CastMember);
  return { ...doc, members: doc.members.with(at, { ...(target as CastMember), ...patch }) };
}

function ownOverride(affinity: Affinity, subject: string): AffinityConfig | undefined {
  return Object.hasOwn(affinity.overrides, subject) ? affinity.overrides[subject] : undefined;
}

export function affinityConfig(doc: CastDocument, subject: unknown): AffinityConfig | null {
  if (!doc.affinity || typeof subject !== "string") return null;
  if (subject === AFFINITY_DEFAULT) return doc.affinity.default;
  return ownOverride(doc.affinity, subject) ?? null;
}

function withAffinityConfig(
  doc: CastDocument,
  affinity: Affinity,
  subject: string,
  config: AffinityConfig,
): CastDocument {
  return {
    ...doc,
    affinity:
      subject === AFFINITY_DEFAULT
        ? { ...affinity, default: config }
        : { ...affinity, overrides: { ...affinity.overrides, [subject]: config } },
  };
}

function withoutOverride(doc: CastDocument, affinity: Affinity, subject: string): CastDocument {
  const overrides = Object.fromEntries(
    Object.entries(affinity.overrides).filter(([key]) => key !== subject),
  );
  return { ...doc, affinity: { ...affinity, overrides } };
}

function index(segment: unknown, length: number): number | null {
  return typeof segment === "number" &&
    Number.isInteger(segment) &&
    segment >= 0 &&
    segment < length
    ? segment
    : null;
}

function isList(path: Path, name: string): boolean {
  return path.length === 1 && path[0] === name;
}

function isItem(path: Path, name: string): boolean {
  return path.length === 2 && path[0] === name;
}

function isCharacterPath(path: Path): boolean {
  return path[0] === "cast" || path[0] === "members";
}

function isToneRow(path: Path): boolean {
  return isCharacterPath(path) && path[path.length - 2] === "toneExamples";
}

function parseNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function replaceSelection(
  value: string,
  selection: Selection,
  insertion: (start: number) => string,
): { value: string; caret: number } {
  const start = Math.min(Math.max(0, selection.start), value.length);
  const end = Math.min(Math.max(start, selection.end), value.length);
  const text = insertion(start);
  return {
    value: `${value.slice(0, start)}${text}${value.slice(end)}`,
    caret: start + text.length,
  };
}

function changed(doc: CastDocument | null): EditResult {
  return doc && { doc };
}

function focusOn(doc: CastDocument, path: Path, selection: Selection | null = null): EditOutcome {
  return { doc, focus: { path, selection } };
}

function replaceById<T extends { id: string }>(
  items: readonly T[],
  id: unknown,
  replace: (item: T) => T,
): T[] | null {
  const at = items.findIndex((candidate) => candidate.id === id);
  return at < 0 ? null : items.with(at, replace(items[at] as T));
}

function withoutId<T extends { id: string }>(items: readonly T[], id: unknown): T[] | null {
  const kept = items.filter((item) => item.id !== id);
  return kept.length === items.length ? null : kept;
}

function withoutAt<T>(items: readonly T[], at: unknown): T[] | null {
  const position = index(at, items.length);
  return position === null ? null : items.toSpliced(position, 1);
}

function moved<T>(items: readonly T[], from: number, to: number): T[] | null {
  const item = items[from];
  if (to < 0 || to >= items.length || from === to || item === undefined) return null;
  const next = items.toSpliced(from, 1);
  next.splice(to, 0, item);
  return next;
}

function introText(
  doc: CastDocument,
  at: unknown,
): { text: string; write(text: string): CastDocument } | null {
  const position = at === "first" ? 0 : index(at, doc.introScript.length);
  if (position === null) return null;
  const part = doc.introScript[position];
  if (!part) {
    const first: IntroPart = { kind: "speech", text: "", speakerId: null };
    return { text: "", write: (text) => ({ ...doc, introScript: [{ ...first, text }] }) };
  }
  return {
    text: part.text,
    write: (text) => ({ ...doc, introScript: doc.introScript.with(position, { ...part, text }) }),
  };
}

function copyOfCommon(affinity: Affinity): AffinityConfig {
  return normalizeAffinityConfig(structuredClone(affinity.default)) as AffinityConfig;
}

const COMMON_SUBJECT = { subject: AFFINITY_DEFAULT, stage: 0 };

const CAST_TEXT = new Set([
  "name",
  "persona",
  "tagline",
  "situation",
  "aboutText",
  "hook",
  "zetterUrl",
  "memo",
] as const);

type CastTextKey = typeof CAST_TEXT extends Set<infer K> ? K : never;

function isCastText(key: unknown): key is CastTextKey {
  return CAST_TEXT.has(key as CastTextKey);
}

export function applyInput(doc: CastDocument, path: Path, value: string): EditResult {
  const [head] = path;
  if (head === "cast") {
    const key = path[1];
    if (path.length === 2 && isCastText(key)) return { doc: { ...doc, [key]: value } };
    if (path.length === 2 && key === "mode" && (value === "story" || value === "chat"))
      return { doc: { ...doc, mode: value } };
  }
  if (isCharacterPath(path)) return inputCharacter(doc, path, value);
  if (head === "intro") return inputIntro(doc, path, value);
  if (head === "playGuide") {
    const [, key, field] = path;
    if (path.length !== 3 || !isFieldKey(PLAY_GUIDE_FIELDS, key) || field !== "text") return null;
    const playGuide = { ...doc.playGuide, [key]: { ...doc.playGuide[key], text: value } };
    return { doc: { ...doc, playGuide } };
  }
  if (head === "personas") {
    const [, id, field] = path;
    if (field !== "name" && field !== "tagline" && field !== "note") return null;
    const recommendedPersonas = replaceById(doc.recommendedPersonas, id, (persona) => ({
      ...persona,
      [field]: value,
    }));
    return changed(recommendedPersonas && { ...doc, recommendedPersonas });
  }
  if (head === "affinity") return inputAffinity(doc, path, value);
  if (head === "lorebooks") {
    const [, id, field] = path;
    if (field !== "title" && field !== "note") return null;
    const lorebooks = replaceById(doc.lorebooks, id, (book) => ({ ...book, [field]: value }));
    return changed(lorebooks && { ...doc, lorebooks });
  }
  if (isItem(path, "tags")) {
    const at = index(path[1], doc.tags.length);
    return changed(at === null ? null : { ...doc, tags: doc.tags.with(at, value) });
  }
  return null;
}

function inputCharacter(doc: CastDocument, path: Path, value: string): EditResult {
  const slot = characterSlot(doc, path);
  if (!slot) return null;
  const [key, ...rest] = slot.rest;
  const target = slot.target;
  if ("profile" in target && rest.length === 0 && (key === "name" || key === "profile"))
    return { doc: withCharacter(doc, slot, { [key]: value }) };
  if (
    key === "partnerSettings" &&
    rest.length === 1 &&
    isFieldKey(PARTNER_SETTINGS_FIELDS, rest[0])
  ) {
    const field = rest[0];
    const partnerSettings = {
      ...target.partnerSettings,
      [field]: limitPartnerSettingsValue(target.partnerSettings, field, value),
    };
    return { doc: withCharacter(doc, slot, { partnerSettings }) };
  }
  if (key === "toneExamples" && rest.length === 2) {
    const at = index(rest[0], target.toneExamples.length);
    const field = rest[1];
    if (at === null || (field !== "situation" && field !== "example")) return null;
    const tone = { ...(target.toneExamples[at] as ToneExample), [field]: value };
    return { doc: withCharacter(doc, slot, { toneExamples: target.toneExamples.with(at, tone) }) };
  }
  return null;
}

export function introRoleValue(part: Pick<IntroPart, "kind" | "speakerId">): string {
  return part.kind === "narration" ? "narration" : `speech:${part.speakerId ?? ""}`;
}

function introRole(doc: CastDocument, value: string): Pick<IntroPart, "kind" | "speakerId"> | null {
  if (value === "narration") return { kind: "narration", speakerId: null };
  if (!value.startsWith("speech:")) return null;
  const speaker = value.slice("speech:".length);
  if (speaker && !doc.members.some((member) => member.id === speaker)) return null;
  return { kind: "speech", speakerId: speaker || null };
}

function inputIntro(doc: CastDocument, path: Path, value: string): EditResult {
  const [, at, field] = path;
  if (field === "text") return changed(introText(doc, at)?.write(value) ?? null);
  if (field !== "role") return null;
  const position = index(at, doc.introScript.length);
  const role = position === null ? null : introRole(doc, value);
  if (position === null || !role) return null;
  const part = { ...(doc.introScript[position] as IntroPart), ...role };
  return { doc: { ...doc, introScript: doc.introScript.with(position, part) } };
}

function inputAffinity(doc: CastDocument, path: Path, value: string): EditResult {
  const [, subject, field, at, stageField] = path;
  const { affinity } = doc;
  const config = affinityConfig(doc, subject);
  if (!affinity || !config) return null;
  const put = (patch: Partial<AffinityConfig>): EditResult => ({
    doc: withAffinityConfig(doc, affinity, subject as string, { ...config, ...patch }),
  });
  if (path.length === 3) {
    if (field === "itemName") return put({ itemName: value });
    if (isFieldKey(AFFINITY_RANGE_FIELDS, field)) {
      const number = parseNumber(value);
      const [first, ...rest] = config.stages;
      return field === "minValue" && first
        ? put({ minValue: number, stages: [{ ...first, startValue: number }, ...rest] })
        : put({ [field]: number });
    }
    return field === "pace" && isAffinityPace(value) ? put({ pace: value }) : null;
  }
  if (field !== "stages" || path.length !== 5) return null;
  const position = index(at, config.stages.length);
  if (position === null) return null;
  const stage = config.stages[position] as AffinityStage;
  const putStage = (patch: Partial<AffinityStage>): EditResult =>
    put({ stages: config.stages.with(position, { ...stage, ...patch }) });
  if (stageField === "startValue")
    return position === 0 ? null : putStage({ startValue: parseNumber(value) });
  return isFieldKey(AFFINITY_STAGE_FIELDS, stageField) ? putStage({ [stageField]: value }) : null;
}

function castSwitch(key: unknown, checked: boolean): Partial<CastDocument> | null {
  switch (key) {
    case "avatarBlurred":
      return { avatarBlurred: checked };
    case "coverBlurred":
      return { coverBlurred: checked };
    case "public":
      return { status: checked ? "public" : "private" };
    case "personaVisible":
      return { personaHidden: !checked };
    case "toneExamplesVisible":
      return { toneExamplesHidden: !checked };
    case "situationVisible":
      return { situationHidden: !checked };
    case "liveAllowed":
      return { liveAllowed: checked };
    case "authorVisible":
      return { authorHidden: !checked };
    case "showFavoriteCount":
      return { showFavoriteCount: checked };
    case "showTalkCount":
      return { showTalkCount: checked };
    default:
      return null;
  }
}

export function applyCheck(doc: CastDocument, path: Path, checked: boolean): EditResult {
  const [head, key, field] = path;
  if (isItem(path, "cast")) {
    const patch = castSwitch(key, checked);
    return changed(patch && { ...doc, ...patch });
  }
  if (
    head === "playGuide" &&
    path.length === 3 &&
    field === "hidden" &&
    isFieldKey(PLAY_GUIDE_FIELDS, key)
  ) {
    const playGuide = { ...doc.playGuide, [key]: { ...doc.playGuide[key], hidden: checked } };
    return { doc: { ...doc, playGuide } };
  }
  if (head === "personas" && field === "useViewerName") {
    const recommendedPersonas = replaceById(doc.recommendedPersonas, key, (persona) => ({
      ...persona,
      useViewerName: checked,
    }));
    return changed(recommendedPersonas && { ...doc, recommendedPersonas });
  }
  if (head === "gallery" && field === "blurred") {
    const gallery = replaceById(doc.gallery, key, (image) => ({ ...image, blurred: checked }));
    return changed(gallery && { ...doc, gallery });
  }
  if (head === "affinity" && path.length === 3) {
    const { affinity } = doc;
    if (!affinity || typeof key !== "string") return null;
    if (field === "showInChat") {
      const config = affinityConfig(doc, key);
      return changed(
        config && withAffinityConfig(doc, affinity, key, { ...config, showInChat: checked }),
      );
    }
    if (field === "disabled" && key !== AFFINITY_DEFAULT) {
      const config = ownOverride(affinity, key) ?? copyOfCommon(affinity);
      return { doc: withAffinityConfig(doc, affinity, key, { ...config, enabled: !checked }) };
    }
  }
  return null;
}

export function insertTimeChip(value: string, selection: Selection, label: string) {
  return replaceSelection(value, selection, (start) => {
    const atLineStart = start === 0 || value[start - 1] === "\n";
    return `${atLineStart ? "" : "\n"}【${label}】 `;
  });
}

export function appendHabitChip(value: string, phrase: string): string {
  const trimmed = value.trimEnd();
  const sentence = `${phrase.replace(/[。.!！?？]*$/u, "")}。`;
  if (trimmed.includes(sentence.replace(/。$/u, ""))) return value;
  const separator = trimmed ? (/[。.!！?？]$/u.test(trimmed) ? "\n" : "。\n") : "";
  return `${trimmed}${separator}${sentence}`;
}

export function applyInsert(
  doc: CastDocument,
  path: Path,
  text: string,
  selection: Selection,
): EditResult {
  const [head] = path;
  if (head === "intro" && text === USER_PLACEHOLDER)
    return insertIntroPlaceholder(doc, path, selection);
  const slot = characterSlot(doc, path);
  if (!slot || slot.rest[0] !== "partnerSettings") return null;
  const field = slot.rest[1];
  const settings = slot.target.partnerSettings;
  let next: string;
  let caret: number;
  if (field === "dailyRoutine" && (PARTNER_TIME_CHIPS as readonly string[]).includes(text)) {
    ({ value: next, caret } = insertTimeChip(settings.dailyRoutine, selection, text));
  } else if (
    field === "messageHabits" &&
    (PARTNER_HABIT_CHIPS as readonly string[]).includes(text)
  ) {
    next = appendHabitChip(settings.messageHabits, text);
    caret = next.length;
  } else return null;
  if (limitPartnerSettingsValue(settings, field, next) !== next)
    return {
      refused: `パートナー設定は5つの欄の合計で${formatCount(LIMITS.partnerSettingsTotal)}字までなので、これ以上入りません。`,
    };
  const partnerSettings = { ...settings, [field]: next };
  return focusOn(
    withCharacter(doc, slot, { partnerSettings }),
    [...slot.base, "partnerSettings", field],
    { start: caret, end: caret },
  );
}

function insertIntroPlaceholder(doc: CastDocument, path: Path, selection: Selection): EditResult {
  const [, at, field] = path;
  if (field !== "text") return null;
  const slot = introText(doc, at);
  if (!slot) return null;
  const { value: next, caret } = replaceSelection(slot.text, selection, () => USER_PLACEHOLDER);
  if (utf16Length(next) > LIMITS.introPart)
    return {
      refused: `イントロのパートは${formatCount(LIMITS.introPart)}字までなので、${USER_PLACEHOLDER} が入りません。`,
    };
  return focusOn(slot.write(next), path, { start: caret, end: caret });
}

export function applyAdd(doc: CastDocument, path: Path): EditResult {
  const [head, key, field] = path;
  if (isList(path, "members")) {
    if (doc.mode !== "story" || 1 + doc.members.length >= LIMITS.charactersTotal) return null;
    const member = createEmptyMember();
    return {
      ...focusOn({ ...doc, members: [...doc.members, member] }, ["members", member.id, "name"]),
      ui: { character: member.id },
    };
  }
  if (isCharacterPath(path) && path[path.length - 1] === "toneExamples") {
    const slot = characterSlot(doc, path);
    if (!slot || slot.rest.length !== 1) return null;
    const list = slot.target.toneExamples;
    if (list.length >= LIMITS.toneItemsPerCharacter) return null;
    const toneExamples = [...list, { situation: "", example: "" }];
    return focusOn(withCharacter(doc, slot, { toneExamples }), [
      ...slot.base,
      "toneExamples",
      list.length,
      "situation",
    ]);
  }
  if (isList(path, "intro")) {
    if (doc.introScript.length >= LIMITS.introParts) return null;
    const part: IntroPart = { kind: "narration", text: "", speakerId: null };
    const introScript = [...doc.introScript, part];
    return focusOn({ ...doc, introScript }, ["intro", doc.introScript.length, "text"]);
  }
  if (isList(path, "personas")) {
    if (doc.recommendedPersonas.length >= LIMITS.personas) return null;
    const persona = createEmptyPersona();
    const recommendedPersonas = [...doc.recommendedPersonas, persona];
    return focusOn({ ...doc, recommendedPersonas }, ["personas", persona.id, "name"]);
  }
  if (isList(path, "lorebooks")) {
    if (doc.lorebooks.length >= LIMITS.lorebooks) return null;
    const id = newId();
    const lorebooks = [...doc.lorebooks, { id, title: "", note: "" }];
    return focusOn({ ...doc, lorebooks }, ["lorebooks", id, "title"]);
  }
  if (isList(path, "tags")) {
    if (doc.tags.length >= LIMITS.tags) return null;
    return focusOn({ ...doc, tags: [...doc.tags, ""] }, ["tags", doc.tags.length]);
  }
  if (head === "affinity") {
    const { affinity } = doc;
    if (path.length === 1) {
      if (affinity) return null;
      return {
        doc: { ...doc, affinity: { default: createDefaultAffinityConfig(), overrides: {} } },
        ui: COMMON_SUBJECT,
      };
    }
    if (path.length === 2 && typeof key === "string" && key !== AFFINITY_DEFAULT) {
      if (!affinity || ownOverride(affinity, key)) return null;
      return {
        doc: withAffinityConfig(doc, affinity, key, copyOfCommon(affinity)),
        ui: { stage: 0 },
      };
    }
    if (path.length === 3 && field === "stages") {
      const config = affinityConfig(doc, key);
      if (!affinity || !config || config.stages.length >= LIMITS.affinityStages) return null;
      const last = config.stages.at(-1)?.startValue;
      const start = Number.isSafeInteger(last)
        ? (last as number) + 1
        : (config.minValue ?? 0) + config.stages.length;
      const stages = [...config.stages, createEmptyStage(start)];
      const opened = stages.length - 1;
      const subject = key as string;
      return {
        ...focusOn(withAffinityConfig(doc, affinity, subject, { ...config, stages }), [
          "affinity",
          subject,
          "stages",
          opened,
          "startValue",
        ]),
        ui: { stage: opened },
      };
    }
  }
  return null;
}

function removed(doc: CastDocument | null, undo: string): EditResult {
  return doc && { doc, undo };
}

export function applyRemove(doc: CastDocument, path: Path, ui: { stage: number }): EditResult {
  const [head, key, field, at] = path;
  if (isItem(path, "gallery")) {
    const gallery = withoutId(doc.gallery, key);
    return removed(gallery && { ...doc, gallery }, "ギャラリー画像を外しました。");
  }
  if (isImagePath(path)) {
    return removed(readImage(doc, path) ? writeImage(doc, path, null) : null, "画像を外しました。");
  }
  if (isToneRow(path)) {
    const slot = characterSlot(doc, path);
    const toneExamples =
      slot && slot.rest.length === 2 ? withoutAt(slot.target.toneExamples, slot.rest[1]) : null;
    return removed(
      slot && toneExamples && withCharacter(doc, slot, { toneExamples }),
      "口調サンプルを削除しました。",
    );
  }
  if (isItem(path, "intro") && typeof key === "number") {
    const introScript = withoutAt(doc.introScript, key);
    return removed(introScript && { ...doc, introScript }, "イントロのパートを削除しました。");
  }
  if (isItem(path, "personas")) {
    const recommendedPersonas = withoutId(doc.recommendedPersonas, key);
    return removed(
      recommendedPersonas && { ...doc, recommendedPersonas },
      "ペルソナを削除しました。",
    );
  }
  if (isItem(path, "lorebooks")) {
    const lorebooks = withoutId(doc.lorebooks, key);
    return removed(lorebooks && { ...doc, lorebooks }, "設定集を外しました。");
  }
  if (isItem(path, "tags")) {
    const tags = withoutAt(doc.tags, key);
    return removed(tags && { ...doc, tags }, "タグを外しました。");
  }
  if (isItem(path, "affinity") && typeof key === "string" && key !== AFFINITY_DEFAULT) {
    const { affinity } = doc;
    return removed(
      affinity && ownOverride(affinity, key) ? withoutOverride(doc, affinity, key) : null,
      "個別設定をやめて、共通設定に戻しました。",
    );
  }
  if (head === "affinity" && field === "stages" && path.length === 4) {
    const { affinity } = doc;
    const config = affinityConfig(doc, key);
    const position = config ? index(at, config.stages.length) : null;
    if (!affinity || !config || position === null || config.stages.length <= 1) return null;
    const stages = config.stages.toSpliced(position, 1);
    const first = stages[0];
    if (position === 0 && first) stages[0] = { ...first, startValue: config.minValue };
    const stage = ui.stage > position ? ui.stage - 1 : Math.min(ui.stage, stages.length - 1);
    return {
      doc: withAffinityConfig(doc, affinity, key as string, { ...config, stages }),
      ui: { stage },
      undo: "段階を削除しました。",
    };
  }
  return null;
}

export function removalNeedsConfirm(doc: CastDocument, path: Path): string | null {
  const [head, key] = path;
  if (isItem(path, "members")) {
    const position = doc.members.findIndex((member) => member.id === key);
    if (position < 0) return null;
    return memberLabel(doc.members[position], position);
  }
  if (isList(path, "affinity")) return doc.affinity ? "好感度設定" : null;
  if (head === "intro" && key === "rest") return doc.introScript.length > 1 ? "イントロ" : null;
  return null;
}

export function removeMemberById(doc: CastDocument, id: string): EditOutcome {
  return { doc: removeMember(doc, id), ui: { character: MAIN_CHARACTER } };
}

export interface MemberImport {
  result: EditResult;
  cuts: string[];
}

export function importMember(
  doc: CastDocument,
  target: string | null,
  source: CastDocument,
  avatar: CastImage | null,
): MemberImport {
  if (doc.mode !== "story") return { result: null, cuts: [] };
  if (target === null && 1 + doc.members.length >= LIMITS.charactersTotal) {
    const refused = `登場人物は本人を含めて${LIMITS.charactersTotal}人までです。`;
    return { result: { refused }, cuts: [] };
  }
  const at = target === null ? doc.members.length : doc.members.findIndex((m) => m.id === target);
  const current = target === null ? createEmptyMember() : doc.members[at];
  if (!current) return { result: null, cuts: [] };
  const cuts: string[] = [];

  const profile = source.persona.trim() || source.tagline.trim();
  const settingsLeft = Math.max(
    0,
    LIMITS.settingsTotal - (settingsUsage(doc).total - utf16Length(current.profile)),
  );
  if (utf16Length(profile) > settingsLeft) {
    cuts.push(
      `キャラクター設定は本人と登場人物全員で合わせて${formatCount(LIMITS.settingsTotal)}字までです。残っていた${formatCount(settingsLeft)}字ぶんだけ取り込みました（元は${formatCount(utf16Length(profile))}字）。ほかの人の設定を削れば、その分をここに回せます。`,
    );
  }

  const tones = sendableToneExamples(source.toneExamples);
  const allowed = tones.slice(0, LIMITS.toneItemsPerCharacter);
  const toneLeft = Math.max(
    0,
    LIMITS.toneTotal - (toneUsage(doc).total - toneExamplesLength(current.toneExamples)),
  );
  const kept: ToneExample[] = [];
  let used = 0;
  for (const tone of allowed) {
    const length = toneExamplesLength([tone]);
    if (used + length > toneLeft) break;
    kept.push(tone);
    used += length;
  }
  if (kept.length < tones.length) {
    const reason =
      kept.length < allowed.length
        ? `全員の合計で${formatCount(LIMITS.toneTotal)}字までのため`
        : `1人${LIMITS.toneItemsPerCharacter}件までのため`;
    cuts.push(`口調サンプルは${tones.length}件中${kept.length}件だけ取り込みました（${reason}）。`);
  }

  const member: CastMember = {
    ...current,
    name: clipUtf16(source.name.trim(), LIMITS.memberName),
    profile: clipUtf16(profile, settingsLeft),
    toneExamples: kept,
    avatar: avatar ?? current.avatar,
  };
  const members = doc.members.toSpliced(at, 1, member);
  return { result: { doc: { ...doc, members }, ui: { character: member.id } }, cuts };
}

export function removeAffinity(doc: CastDocument): EditOutcome {
  return { doc: { ...doc, affinity: null }, ui: COMMON_SUBJECT };
}

export function trimIntro(doc: CastDocument): EditOutcome {
  return { doc: { ...doc, introScript: doc.introScript.slice(0, 1) } };
}

export function applyMove(doc: CastDocument, path: Path, offset: -1 | 1): EditResult {
  const [, key] = path;
  if (isToneRow(path)) {
    const slot = characterSlot(doc, path);
    const position = slot ? index(slot.rest[1], slot.target.toneExamples.length) : null;
    if (!slot || position === null) return null;
    const toneExamples = moved(slot.target.toneExamples, position, position + offset);
    if (!toneExamples) return null;
    return focusOn(withCharacter(doc, slot, { toneExamples }), [
      ...slot.base,
      "toneExamples",
      position + offset,
      "situation",
    ]);
  }
  if (isItem(path, "intro")) {
    const position = index(key, doc.introScript.length);
    const introScript =
      position === null ? null : moved(doc.introScript, position, position + offset);
    if (position === null || !introScript) return null;
    return focusOn({ ...doc, introScript }, ["intro", position + offset, "text"]);
  }
  if (isItem(path, "lorebooks")) {
    const position = doc.lorebooks.findIndex((book) => book.id === key);
    const lorebooks = position < 0 ? null : moved(doc.lorebooks, position, position + offset);
    return changed(lorebooks && { ...doc, lorebooks });
  }
  return null;
}

function followedStageField(path: Path, toward: Path | null, openStage: number): string | null {
  if (!toward || toward.length !== 5 || toward[3] !== openStage) return null;
  if (!samePath(toward.slice(0, 3), path.slice(0, 3))) return null;
  const field = toward[4];
  return field === "startValue" || isFieldKey(AFFINITY_STAGE_FIELDS, field) ? field : null;
}

export function applyCommit(
  doc: CastDocument,
  path: Path,
  ui: { stage: number },
  toward: Path | null = null,
): EditResult {
  const [head, subject, field, at, stageField] = path;
  if (head !== "affinity" || field !== "stages" || stageField !== "startValue") return null;
  const { affinity } = doc;
  const config = affinityConfig(doc, subject);
  if (!affinity || !config || index(at, config.stages.length) === null) return null;
  const open = config.stages[ui.stage];
  const sorted = { ...config, stages: [...config.stages] };
  sortAffinityStages(sorted);
  const stage = open ? sorted.stages.indexOf(open) : ui.stage;
  const outcome: EditOutcome = {
    doc: withAffinityConfig(doc, affinity, subject as string, sorted),
    ui: { stage },
  };
  const followed = stage === ui.stage ? null : followedStageField(path, toward, ui.stage);
  return followed === null
    ? outcome
    : { ...outcome, focus: { path: [...path.slice(0, 3), stage, followed], selection: null } };
}

const CAST_IMAGES = ["avatar", "cover", "background"] as const;

function isCastImageKey(key: unknown): key is (typeof CAST_IMAGES)[number] {
  return CAST_IMAGES.some((name) => name === key);
}

function avatarOwner(
  doc: CastDocument,
  head: "members" | "personas",
  id: unknown,
): { avatar: CastImage | null } | undefined {
  const owners: readonly { id: string; avatar: CastImage | null }[] =
    head === "members" ? doc.members : doc.recommendedPersonas;
  return owners.find((owner) => owner.id === id);
}

export function isImagePath(path: Path): boolean {
  const [head, key, field] = path;
  if (head === "cast") return path.length === 2 && isCastImageKey(key);
  if (head === "members" || head === "personas") return path.length === 3 && field === "avatar";
  return isItem(path, "gallery");
}

export function readImage(doc: CastDocument, path: Path): CastImage | null {
  const [head, key, field] = path;
  if (isItem(path, "cast") && isCastImageKey(key)) return doc[key];
  if ((head === "members" || head === "personas") && field === "avatar")
    return avatarOwner(doc, head, key)?.avatar ?? null;
  if (isItem(path, "gallery")) return doc.gallery.find((image) => image.id === key) ?? null;
  return null;
}

function writeImage(doc: CastDocument, path: Path, image: CastImage | null): CastDocument | null {
  const [head, key, field] = path;
  if (isItem(path, "cast")) return isCastImageKey(key) ? { ...doc, [key]: image } : null;
  if (head === "members" && field === "avatar") {
    const members = replaceById(doc.members, key, (member) => ({ ...member, avatar: image }));
    return members && { ...doc, members };
  }
  if (head === "personas" && field === "avatar") {
    const recommendedPersonas = replaceById(doc.recommendedPersonas, key, (persona) => ({
      ...persona,
      avatar: image,
    }));
    return recommendedPersonas && { ...doc, recommendedPersonas };
  }
  return null;
}

export function placeImage(doc: CastDocument, path: Path, image: CastImage): EditResult {
  if (isList(path, "gallery")) {
    if (doc.gallery.length >= LIMITS.gallery)
      return { refused: `ギャラリー画像は${LIMITS.gallery}枚まで登録できます。` };
    const item: GalleryImage = { ...image, id: newId(), blurred: false };
    return { doc: { ...doc, gallery: [...doc.gallery, item] } };
  }
  return changed(writeImage(doc, path, image));
}

export function imageKindAt(path: Path): ImageKind | null {
  const [head, key] = path;
  if (head === "cast" && isCastImageKey(key)) return key;
  if (head === "members" && path.length === 3) return "member";
  if (head === "personas" && path.length === 3) return "persona";
  if (isList(path, "gallery")) return "gallery";
  return null;
}
