import { describe, expect, it } from "vitest";
import { defaultChoices, mergeConflictFields } from "./merge";
import type { SpecimenFields } from "../types";

const local: SpecimenFields = {
  family: "壳斗科",
  genus: "Qinglia",
  species: "本地改的种加词",
  collector: "本地采集人",
  locality: "本地采集地",
};

const latest: SpecimenFields = {
  family: "壳斗科",
  genus: "Qinglia",
  species: "服务器种加词",
  collector: "服务器采集人",
  locality: "服务器采集地",
};

describe("mergeConflictFields", () => {
  it("keeps local values by default", () => {
    const choices = defaultChoices(["species", "collector"]);
    expect(mergeConflictFields(local, latest, ["species", "collector"], choices)).toEqual(local);
  });

  it("adopts latest only for chosen fields and keeps non-conflicting local edits", () => {
    const merged = mergeConflictFields(local, latest, ["species", "collector"], { species: "latest", collector: "mine" });
    expect(merged.species).toBe("服务器种加词");
    expect(merged.collector).toBe("本地采集人");
    expect(merged.locality).toBe("本地采集地");
  });

  it("handles empty conflict list", () => {
    expect(mergeConflictFields(local, latest, [], {})).toEqual(local);
  });
});
