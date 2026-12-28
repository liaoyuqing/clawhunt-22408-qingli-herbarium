import { beforeEach, describe, expect, it } from "vitest";
import { OUTBOX_KEY, enqueueEntry, readOutbox, removeEntriesFor, removeEntry, type OutboxEntry } from "./outbox";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => void data.delete(key),
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const fields = { family: "壳斗科", genus: "Qinglia", species: "nebulosa", collector: "沈知遥", locality: "青栎岭" };
const draft = (id: string, ifMatch: string): OutboxEntry => ({
  id,
  kind: "draft",
  specimenId: 7,
  fields,
  ifMatch,
  createdAt: 1,
});
const approve = (id: string, commandId: string): OutboxEntry => ({
  id,
  kind: "approve",
  specimenId: 7,
  commandId,
  createdAt: 2,
});

describe("outbox", () => {
  beforeEach(() => {
    (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
  });

  it("keeps only the latest queued draft per specimen", () => {
    enqueueEntry(draft("d1", '"a"'));
    const list = enqueueEntry(draft("d2", '"b"'));
    expect(list.map((entry) => entry.id)).toEqual(["d2"]);
    expect(readOutbox()).toHaveLength(1);
  });

  it("orders draft before approve and drops stale approve when a new draft arrives", () => {
    let list = enqueueEntry(draft("d1", '"a"'));
    list = enqueueEntry(approve("a1", "cmd-1"));
    expect(list.map((entry) => entry.kind)).toEqual(["draft", "approve"]);
    list = enqueueEntry(approve("a2", "cmd-2"));
    expect(list.map((entry) => entry.id)).toEqual(["d1", "a2"]);
    list = enqueueEntry(draft("d3", '"c"'));
    expect(list.map((entry) => entry.id)).toEqual(["d3"]);
  });

  it("drops a queued approve when a fresh draft arrives first", () => {
    enqueueEntry(approve("a1", "cmd-1"));
    const list = enqueueEntry(draft("d1", '"a"'));
    expect(list.map((entry) => entry.kind)).toEqual(["draft"]);
  });

  it("removes entries by id or specimen", () => {
    enqueueEntry(draft("d1", '"a"'));
    enqueueEntry(approve("a1", "cmd-1"));
    expect(removeEntry("d1").map((entry) => entry.id)).toEqual(["a1"]);
    expect(removeEntriesFor(7, "approve")).toEqual([]);
    expect(readOutbox()).toEqual([]);
    expect(globalThis.localStorage.getItem(OUTBOX_KEY)).toBe("[]");
  });

  it("reads empty list on corrupt storage", () => {
    globalThis.localStorage.setItem(OUTBOX_KEY, "{not-json");
    expect(readOutbox()).toEqual([]);
  });
});
