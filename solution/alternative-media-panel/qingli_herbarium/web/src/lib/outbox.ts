import type { SpecimenFields } from "../types";

export const OUTBOX_KEY = "qingli.outbox.v1";

export interface DraftEntry {
  id: string;
  kind: "draft";
  specimenId: number;
  fields: SpecimenFields;
  ifMatch: string;
  createdAt: number;
}

export interface ApproveEntry {
  id: string;
  kind: "approve";
  specimenId: number;
  commandId: string;
  createdAt: number;
}

export type OutboxEntry = DraftEntry | ApproveEntry;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readOutbox(): OutboxEntry[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OutboxEntry =>
        !!item &&
        typeof item === "object" &&
        typeof (item as OutboxEntry).id === "string" &&
        ((item as OutboxEntry).kind === "draft" || (item as OutboxEntry).kind === "approve") &&
        typeof (item as OutboxEntry).specimenId === "number",
    );
  } catch {
    return [];
  }
}

export function writeOutbox(entries: OutboxEntry[]): void {
  storage()?.setItem(OUTBOX_KEY, JSON.stringify(entries));
}

/**
 * 入队规则：
 * - 同一标本的草稿只保留最新一份（旧的 ifMatch 已无意义），并放到该标本队尾；
 * - 同一标本正在排队的审批会在新草稿入队时被丢弃（内容已变，审批必须针对新内容重新触发）；
 * - 审批追加在队尾，保证重放顺序为“先暂存、后送审”。
 */
export function enqueueEntry(entry: OutboxEntry): OutboxEntry[] {
  let list = readOutbox().filter((item) => !(item.kind === entry.kind && item.specimenId === entry.specimenId));
  if (entry.kind === "draft") {
    list = list.filter((item) => !(item.kind === "approve" && item.specimenId === entry.specimenId));
  }
  list.push(entry);
  writeOutbox(list);
  return list;
}

export function removeEntry(id: string): OutboxEntry[] {
  const list = readOutbox().filter((item) => item.id !== id);
  writeOutbox(list);
  return list;
}

export function removeEntriesFor(specimenId: number, kind?: OutboxEntry["kind"]): OutboxEntry[] {
  const list = readOutbox().filter(
    (item) => !(item.specimenId === specimenId && (!kind || item.kind === kind)),
  );
  writeOutbox(list);
  return list;
}

export function newEntryId(): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
  return `ob-${random}`;
}

export function newCommandId(): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
  return `cmd-${random}`;
}
