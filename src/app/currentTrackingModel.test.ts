import { describe, expect, it } from "vitest";
import { freshDraft, filterTracking, periodStart, toTrackingRecord } from "./currentTrackingModel";
import { validTracking } from "../shared/current-tracking.mjs";
describe("current tracking", () => {
  const draft = freshDraft(new Date(2026, 11, 29, 8, 15));
  it("accepts single measurements and medication without dose", () => {
    expect(toTrackingRecord({ ...draft, temperature: "36,6" }, "a")?.temperature).toBe(36.6);
    expect(toTrackingRecord({ ...draft, glucose: "5.2" }, "b")?.glucose).toEqual({ value: 5.2, unit: "mmol/L" });
    expect(toTrackingRecord({ ...draft, medication: "Test" }, "c")?.medication?.dose).toBe("");
  });
  it("rejects empty and invalid entries", () => {
    expect(toTrackingRecord(draft, "a")).toBeNull();
    expect(toTrackingRecord({ ...draft, dose: "1 tablet" }, "a")).toBeNull();
    expect(toTrackingRecord({ ...draft, temperature: "abc" }, "a")).toBeNull();
    expect(validTracking({ id: "a", date: "2026-02-30", time: "09:00", temperature: 36 })).toBe(false);
    expect(validTracking({ id: "a", date: "2026-12-29", time: "24:00", temperature: 36 })).toBe(false);
  });
  it("filters inclusive dates and sorts by actual time", () => {
    const a = { id: "a", date: "2026-12-29", time: "10:00", temperature: 36 };
    const b = { ...a, id: "b", time: "08:00" };
    expect(filterTracking([a,b], "2026-12-29", "2026-12-29").map(x => x.id)).toEqual(["b","a"]);
    expect(filterTracking([a,b], "", "", "09:00", "11:00").map(x => x.id)).toEqual(["a"]);
    expect(periodStart(7, new Date(2026,11,29))).toBe("2026-12-23");
  });
});
