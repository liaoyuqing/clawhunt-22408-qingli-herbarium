import { describe, expect, it } from "vitest";
import { pageCount, pageRangeLabel } from "./format";

describe("页码分页", () => {
  it("computes page count with a floor of one", () => {
    expect(pageCount(480, 24)).toBe(20);
    expect(pageCount(61, 24)).toBe(3);
    expect(pageCount(0, 24)).toBe(1);
    expect(pageCount(24, 24)).toBe(1);
    expect(pageCount(25, 24)).toBe(2);
  });

  it("renders the range label", () => {
    expect(pageRangeLabel(0, 480, 24)).toBe("第 1 / 20 页 · 共 480 条");
    expect(pageRangeLabel(19, 480, 24)).toBe("第 20 / 20 页 · 共 480 条");
  });
});
