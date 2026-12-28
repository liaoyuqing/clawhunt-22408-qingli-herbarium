import { describe, expect, it } from "vitest";
import { pickPlateWidth } from "./responsive";

describe("pickPlateWidth", () => {
  it("picks the smallest bucket that covers container width x dpr", () => {
    expect(pickPlateWidth(288, 1)).toBe(320);
    expect(pickPlateWidth(320, 1)).toBe(320);
    expect(pickPlateWidth(160, 2)).toBe(320);
    expect(pickPlateWidth(358, 1)).toBe(640);
    expect(pickPlateWidth(321, 1)).toBe(640);
    expect(pickPlateWidth(640, 1)).toBe(640);
    expect(pickPlateWidth(358, 2)).toBe(1280);
    expect(pickPlateWidth(641, 1)).toBe(1280);
    expect(pickPlateWidth(900, 2)).toBe(1280);
    expect(pickPlateWidth(0, 3)).toBe(320);
  });

  it("caps at 1280 and tolerates invalid dpr", () => {
    expect(pickPlateWidth(1200, 1)).toBe(1280);
    expect(pickPlateWidth(2400, 1)).toBe(1280);
    expect(pickPlateWidth(200, 0)).toBe(320);
  });
});
