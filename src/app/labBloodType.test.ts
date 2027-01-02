import { describe, expect, it } from "vitest";
import {
  BLOOD_GROUP_VALUES,
  RH_FACTOR_VALUES,
  validateBloodTypeResult,
} from "./labBloodType";

describe("blood group and Rh factor", () => {
  it("offers exactly the four ABO group values", () => {
    expect(BLOOD_GROUP_VALUES).toEqual(["1", "2", "3", "4"]);
  });

  it("offers only positive and negative Rh values", () => {
    expect(RH_FACTOR_VALUES).toEqual(["положительный", "отрицательный"]);
  });

  it("accepts each valid group and Rh combination", () => {
    for (const group of BLOOD_GROUP_VALUES) {
      for (const rhFactor of RH_FACTOR_VALUES) {
        expect(validateBloodTypeResult(group, rhFactor, "2026-12-20")).toBeNull();
      }
    }
  });

  it("rejects values outside the allowed group and Rh sets", () => {
    expect(validateBloodTypeResult("0", "положительный", "2026-12-20")).toContain("группу крови");
    expect(validateBloodTypeResult("5", "отрицательный", "2026-12-20")).toContain("группу крови");
    expect(validateBloodTypeResult("2", "резус неизвестен", "2026-12-20")).toContain("резус-фактор");
    expect(validateBloodTypeResult("2", "+", "2026-12-20")).toContain("резус-фактор");
  });

  it("keeps the shared date validation for blood group results", () => {
    expect(validateBloodTypeResult("2", "положительный", "2026-02-30")).toContain("дату");
  });
});
