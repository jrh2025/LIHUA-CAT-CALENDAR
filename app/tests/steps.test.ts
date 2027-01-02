import { describe, expect, it } from "vitest";
import {
  buildLast7DaysChart,
  computeGoalPercent,
  computeGoalStreak,
  estimateCaloriesKcal,
  estimateDistanceKm,
} from "../src/lib/steps";

describe("計步器純邏輯模組 steps.ts", () => {
  it("正確估算距離、熱量與達標百分比", () => {
    expect(estimateDistanceKm(10000)).toBe(7);
    expect(estimateCaloriesKcal(6000)).toBe(240);
    expect(computeGoalPercent(3000, 6000)).toBe(50);
    expect(computeGoalPercent(9000, 6000)).toBe(100);
  });

  it("近 7 日長條圖會自動補齊缺漏日期為 0", () => {
    const chart = buildLast7DaysChart(
      [{ date: "2027-01-02", steps: 6200, goal: 6000, updated_at: "2027-01-02T00:00:00Z" }],
      "2027-01-02",
      6000
    );
    expect(chart).toHaveLength(7);
    expect(chart[6].date).toBe("2027-01-02");
    expect(chart[6].reached).toBe(true);
    expect(chart[0].steps).toBe(0);
  });

  it("正確計算連續達標天數（含今日尚未達標但昨日連續情況）", () => {
    const records = [
      { date: "2026-12-30", steps: 7000, goal: 6000, updated_at: "" },
      { date: "2026-12-31", steps: 6500, goal: 6000, updated_at: "" },
      { date: "2027-01-01", steps: 8000, goal: 6000, updated_at: "" },
      { date: "2027-01-02", steps: 2000, goal: 6000, updated_at: "" },
    ];
    expect(computeGoalStreak(records, "2027-01-02", 6000)).toBe(3);

    const recordsWithToday = [
      ...records.slice(0, 3),
      { date: "2027-01-02", steps: 6100, goal: 6000, updated_at: "" },
    ];
    expect(computeGoalStreak(recordsWithToday, "2027-01-02", 6000)).toBe(4);
  });
});
