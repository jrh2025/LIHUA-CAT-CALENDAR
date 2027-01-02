import { describe, expect, it } from "vitest";
import {
  MEDICINE_TEMPLATES,
  MEDICINE_THREE_MEAL_BUNDLE,
  computeNextAlarmTriggerMs,
  formatAlarmDaysLabel,
  formatStopwatchMs,
  formatTimerMs,
  formatWorldClockRow,
} from "../src/lib/clock";

describe("時間工具模組 clock.ts", () => {
  it("吃藥模板齊全且三餐飯後套組包含早中晚三筆", () => {
    expect(MEDICINE_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    expect(MEDICINE_THREE_MEAL_BUNDLE.map((t) => `${t.hour}:${t.minute}`)).toEqual([
      "8:0",
      "12:30",
      "18:30",
    ]);
  });

  it("單次鬧鐘：今天未過則排今天，已過則順延至明天", () => {
    const base = new Date(2027, 0, 2, 10, 0, 0, 0).getTime();
    const laterToday = new Date(computeNextAlarmTriggerMs(12, 30, [], base));
    expect(laterToday.getDate()).toBe(2);
    expect(laterToday.getHours()).toBe(12);
    expect(laterToday.getMinutes()).toBe(30);

    const tomorrow = new Date(computeNextAlarmTriggerMs(8, 0, [], base));
    expect(tomorrow.getDate()).toBe(3);
    expect(tomorrow.getHours()).toBe(8);
  });

  it("重複星期鬧鐘跨週正確尋找下一次符合日", () => {
    // 2027-01-02 是週六 (6)，只設週一 (1) 09:00 => 應為 2027-01-04
    const base = new Date(2027, 0, 2, 10, 0, 0, 0).getTime();
    const next = new Date(computeNextAlarmTriggerMs(9, 0, [1], base));
    expect(next.getFullYear()).toBe(2027);
    expect(next.getMonth()).toBe(0);
    expect(next.getDate()).toBe(4);
    expect(next.getDay()).toBe(1);
  });

  it("格式化重複星期與計時器／碼表文字", () => {
    expect(formatAlarmDaysLabel([])).toBe("僅一次");
    expect(formatAlarmDaysLabel([0, 1, 2, 3, 4, 5, 6])).toBe("每天");
    expect(formatAlarmDaysLabel([1, 2, 3, 4, 5])).toBe("平日（週一～五）");
    expect(formatTimerMs(65_000)).toBe("01:05");
    expect(formatStopwatchMs(3_661_250)).toBe("01:01:01.25");
  });

  it("世界時鐘正確計算東京與台北時差（+1 小時）", () => {
    const now = new Date("2027-01-02T04:00:00Z");
    const row = formatWorldClockRow("Asia/Tokyo", now);
    expect(row.city).toBe("東京");
    expect(row.diffText).toBe("比台北快 1 小時");
    expect(row.timeText.startsWith("13:00")).toBe(true);
  });
});
