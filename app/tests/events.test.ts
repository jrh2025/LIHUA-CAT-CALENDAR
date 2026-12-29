// 行程表單驗證與提醒時間計算單元測試（M2）

import { describe, expect, it } from "vitest";
import {
  computeReminderTriggerMs,
  formatEventTimeRange,
  formatReminderLabel,
  isReminderInPast,
  isValidDateKey,
  validateEventInput,
  type EventFormInput,
} from "../src/lib/events";

function baseInput(overrides: Partial<EventFormInput> = {}): EventFormInput {
  return {
    title: "回診拿藥",
    date: "2027-01-05",
    all_day: false,
    start_time: "09:30",
    end_time: "10:30",
    reminder_minutes: 10,
    category: "health",
    note: "",
    ...overrides,
  };
}

describe("validateEventInput 驗證規則", () => {
  it("合法行程回傳 null", () => {
    expect(validateEventInput(baseInput())).toBeNull();
    expect(validateEventInput(baseInput({ all_day: true, start_time: null, end_time: null }))).toBeNull();
    expect(validateEventInput(baseInput({ end_time: null }))).toBeNull();
  });

  it("拒絕空白標題與超過 200 字標題", () => {
    expect(validateEventInput(baseInput({ title: "   " }))).toBe("請先輸入行程名稱喔");
    expect(validateEventInput(baseInput({ title: "貓".repeat(201) }))).toContain("200");
  });

  it("拒絕不合法日期或超出 1900–2100 範圍", () => {
    expect(isValidDateKey("2026-02-29")).toBe(false);
    expect(isValidDateKey("2028-02-29")).toBe(true);
    expect(validateEventInput(baseInput({ date: "1899-12-31" }))).not.toBeNull();
    expect(validateEventInput(baseInput({ date: "2101-01-01" }))).not.toBeNull();
  });

  it("結束時間必須晚於開始時間（全天行程不檢查）", () => {
    expect(validateEventInput(baseInput({ start_time: "10:00", end_time: "09:30" }))).toBe(
      "結束時間必須晚於開始時間"
    );
    expect(validateEventInput(baseInput({ start_time: "10:00", end_time: "10:00" }))).toBe(
      "結束時間必須晚於開始時間"
    );
    expect(
      validateEventInput(baseInput({ all_day: true, start_time: "10:00", end_time: "09:00" }))
    ).toBeNull();
  });
});

describe("提醒觸發時間計算與過去判斷", () => {
  it("非全天行程正確扣除提前分鐘數", () => {
    const base = new Date(2027, 0, 5, 9, 30, 0, 0).getTime();
    expect(computeReminderTriggerMs("2027-01-05", "09:30", false, null)).toBeNull();
    expect(computeReminderTriggerMs("2027-01-05", "09:30", false, 0)).toBe(base);
    expect(computeReminderTriggerMs("2027-01-05", "09:30", false, 10)).toBe(base - 10 * 60_000);
    expect(computeReminderTriggerMs("2027-01-05", "09:30", false, 60)).toBe(base - 60 * 60_000);
    expect(computeReminderTriggerMs("2027-01-05", "09:30", false, 1440)).toBe(
      new Date(2027, 0, 4, 9, 30, 0, 0).getTime()
    );
  });

  it("全天行程以當日 09:00 為提醒基準", () => {
    const expected = new Date(2027, 0, 5, 9, 0, 0, 0).getTime() - 60 * 60_000;
    expect(computeReminderTriggerMs("2027-01-05", null, true, 60)).toBe(expected);
  });

  it("正確判斷提醒是否已過期", () => {
    const now = new Date(2027, 0, 5, 9, 25, 0, 0).getTime();
    expect(isReminderInPast(baseInput({ reminder_minutes: 10 }), now)).toBe(true); // 09:20 <= 09:25
    expect(isReminderInPast(baseInput({ reminder_minutes: 0 }), now)).toBe(false); // 09:30 > 09:25
    expect(isReminderInPast(baseInput({ reminder_minutes: null }), now)).toBe(false);
  });

  it("標籤格式化正確", () => {
    expect(formatReminderLabel(null)).toBe("不提醒");
    expect(formatReminderLabel(0)).toBe("當時提醒");
    expect(formatReminderLabel(10)).toBe("提前 10 分鐘");
    expect(formatReminderLabel(60)).toBe("提前 1 小時");
    expect(formatReminderLabel(1440)).toBe("提前 1 天");
    expect(formatEventTimeRange({ all_day: 1, start_time: null, end_time: null })).toBe("全天");
    expect(formatEventTimeRange({ all_day: 0, start_time: "09:30", end_time: "10:30" })).toBe(
      "09:30–10:30"
    );
  });
});
