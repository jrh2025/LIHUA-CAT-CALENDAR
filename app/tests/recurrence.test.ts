import { describe, expect, it } from "vitest";
import {
  expandEventOccurrences,
  formatRecurrenceLabel,
  overrideKey,
  parseRecurrence,
  serializeRecurrence,
  truncateRecurrenceBefore,
} from "../src/lib/recurrence";
import type { CalendarEvent, EventOverride } from "../src/types";

function makeBaseEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "ev-rec-1",
    title: "吃藥",
    date: "2027-01-01",
    start_time: "08:00",
    end_time: null,
    all_day: 0,
    reminder_minutes: 10,
    category: "health",
    note: "",
    done: 0,
    recurrence: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("國曆循環行程核心 recurrence.ts", () => {
  it("每日循環正確展開並遵守 count 上限（從起始日計算）", () => {
    const ev = makeBaseEvent({
      date: "2027-01-01",
      recurrence: serializeRecurrence({ freq: "daily", interval: 1, count: 5 }),
    });
    const full = expandEventOccurrences(ev, "2027-01-01", "2027-01-31");
    expect(full.map((x) => x.date)).toEqual([
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
      "2027-01-05",
    ]);

    const lateRange = expandEventOccurrences(ev, "2027-01-04", "2027-01-31");
    expect(lateRange.map((x) => x.date)).toEqual(["2027-01-04", "2027-01-05"]);
  });

  it("每週多選星期正確展開", () => {
    // 2027-01-01 為週五 (5)，選週一、三、五
    const ev = makeBaseEvent({
      date: "2027-01-01",
      recurrence: serializeRecurrence({
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
        until: "2027-01-12",
      }),
    });
    const res = expandEventOccurrences(ev, "2027-01-01", "2027-01-31");
    expect(res.map((x) => x.date)).toEqual([
      "2027-01-01", // 週五
      "2027-01-04", // 週一
      "2027-01-06", // 週三
      "2027-01-08", // 週五
      "2027-01-11", // 週一
    ]);
  });

  it("每月 31 號遇到小月與平年 2 月自動夾限至月底", () => {
    const ev = makeBaseEvent({
      date: "2027-01-31",
      recurrence: serializeRecurrence({ freq: "monthly", interval: 1 }),
    });
    const res = expandEventOccurrences(ev, "2027-01-01", "2027-05-31");
    expect(res.map((x) => x.date)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
    ]);
  });

  it("每年 2/29 遇到平年夾限至 2/28，閏年恢復 2/29", () => {
    const ev = makeBaseEvent({
      date: "2024-02-29",
      recurrence: serializeRecurrence({ freq: "yearly", interval: 1 }),
    });
    const res = expandEventOccurrences(ev, "2024-01-01", "2028-12-31");
    expect(res.map((x) => x.date)).toEqual([
      "2024-02-29",
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
  });

  it("正確套用單日完成、略過與欄位覆寫（不影響其他日）", () => {
    const ev = makeBaseEvent({
      date: "2027-01-01",
      recurrence: serializeRecurrence({ freq: "daily", interval: 1, until: "2027-01-04" }),
    });
    const ovMap = new Map<string, EventOverride>([
      [
        overrideKey(ev.id, "2027-01-02"),
        {
          event_id: ev.id,
          occurrence_date: "2027-01-02",
          status: "done",
          title: "吃藥（加維他命）",
          start_time: "09:30",
          end_time: null,
          all_day: 0,
          reminder_minutes: null,
          category: null,
          note: null,
          updated_at: "2027-01-02T01:00:00Z",
        },
      ],
      [
        overrideKey(ev.id, "2027-01-03"),
        {
          event_id: ev.id,
          occurrence_date: "2027-01-03",
          status: "skipped",
          title: null,
          start_time: null,
          end_time: null,
          all_day: null,
          reminder_minutes: undefined,
          category: null,
          note: null,
          updated_at: "2027-01-03T01:00:00Z",
        },
      ],
    ]);

    const res = expandEventOccurrences(ev, "2027-01-01", "2027-01-10", ovMap);
    expect(res.map((x) => x.date)).toEqual(["2027-01-01", "2027-01-02", "2027-01-04"]);
    expect(res[0].done).toBe(0);
    expect(res[1].done).toBe(1);
    expect(res[1].title).toBe("吃藥（加維他命）");
    expect(res[1].start_time).toBe("09:30");
    expect(res[1].reminder_minutes).toBeNull();
    expect(res[2].done).toBe(0);
    expect(res[2].title).toBe("吃藥");
  });

  it("truncateRecurrenceBefore 正確分割「這一天及之後」", () => {
    const ev = makeBaseEvent({
      date: "2027-01-01",
      recurrence: serializeRecurrence({ freq: "daily", interval: 1 }),
    });
    const cut = truncateRecurrenceBefore(ev, "2027-01-10");
    expect(cut.shouldDeleteOriginal).toBe(false);
    expect(cut.newUntil).toBe("2027-01-09");
    expect(parseRecurrence(cut.updatedRecurrence)?.until).toBe("2027-01-09");

    const cutStart = truncateRecurrenceBefore(ev, "2027-01-01");
    expect(cutStart.shouldDeleteOriginal).toBe(true);
  });

  it("formatRecurrenceLabel 產生清晰繁中描述", () => {
    expect(formatRecurrenceLabel({ freq: "daily", interval: 1 }, "2027-01-01")).toBe("每天");
    expect(
      formatRecurrenceLabel({ freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] }, "2027-01-01")
    ).toBe("每週平日");
    expect(formatRecurrenceLabel({ freq: "monthly", interval: 1 }, "2027-01-15")).toBe("每月 15 日");
    expect(formatRecurrenceLabel({ freq: "yearly", interval: 1 }, "2027-05-01")).toBe("每年 5/1");
  });
});
