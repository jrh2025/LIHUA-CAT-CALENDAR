// Google 日曆輕量互通 .ics 模組單元測試（M6＋方案 A）

import { describe, expect, it } from "vitest";
import {
  buildGoogleCalendarWebUrl,
  dedupeImportedEvents,
  exportEventsToIcs,
  parseIcsToEvents,
} from "../src/lib/ics";
import type { CalendarEvent } from "../src/types";

const TIMED_EVENT: CalendarEvent = {
  id: "ev-timed",
  title: "帶小狸花散步, 去公園",
  date: "2027-01-05",
  start_time: "09:30",
  end_time: "10:30",
  all_day: 0,
  reminder_minutes: 60,
  category: "family",
  note: "第一行\n第二行;備註",
  done: 0,
  recurrence: null,
  created_at: "2026-12-29T10:00:00+08:00",
  updated_at: "2026-12-29T10:00:00+08:00",
};

const ALL_DAY_EVENT: CalendarEvent = {
  ...TIMED_EVENT,
  id: "ev-allday",
  title: "家族聚餐",
  date: "2027-02-06",
  start_time: null,
  end_time: null,
  all_day: 1,
  reminder_minutes: 1440,
  note: "",
};

describe(".ics 匯出與匯入互通", () => {
  it("exportEventsToIcs 產出標準 RFC 5545 格式（含全天／時段／VALARM／跳脫）", () => {
    const ics = exportEventsToIcs([TIMED_EVENT, ALL_DAY_EVENT], new Date("2026-12-29T09:00:00Z"));
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART;TZID=Asia/Taipei:20270105T093000");
    expect(ics).toContain("DTEND;TZID=Asia/Taipei:20270105T103000");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270206");
    expect(ics).toContain("DTEND;VALUE=DATE:20270207");
    expect(ics).toContain("SUMMARY:帶小狸花散步\\, 去公園");
    expect(ics).toContain("TRIGGER:-PT60M");
    expect(ics).toContain("TRIGGER:-PT1440M");

    // 往返解析一致
    const parsed = parseIcsToEvents(ics);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.events).toHaveLength(2);
      expect(parsed.events[0].title).toBe("帶小狸花散步, 去公園");
      expect(parsed.events[0].note).toBe("第一行\n第二行;備註");
      expect(parsed.events[0].reminder_minutes).toBe(60);
      expect(parsed.events[1].all_day).toBe(1);
      expect(parsed.events[1].date).toBe("2027-02-06");
      expect(parsed.events[1].reminder_minutes).toBe(1440);
    }
  });

  it("支援 RFC 5545 折行還原並略過無效事件", () => {
    const sample = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:abc-1",
      "DTSTART;VALUE=DATE:20270310",
      "SUMMARY:很長的標題",
      " 接續文字",
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "END:VALARM",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "SUMMARY:缺少開始日期會被略過",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const res = parseIcsToEvents(sample);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.events).toHaveLength(1);
      expect(res.skippedInvalid).toBe(1);
      expect(res.events[0].title).toBe("很長的標題接續文字");
      // 15 分鐘對應最接近的 10 分鐘
      expect(res.events[0].reminder_minutes).toBe(10);
    }
  });

  it("去重邏輯正確識別重複項目並保留新行程", () => {
    const incoming: CalendarEvent[] = [
      { ...TIMED_EVENT, id: "new-dup-id" },
      { ...ALL_DAY_EVENT, id: "brand-new" },
    ];
    const { toInsert, skipped } = dedupeImportedEvents([TIMED_EVENT], incoming);
    expect(skipped).toBe(1);
    expect(toInsert).toHaveLength(1);
    expect(toInsert[0].title).toBe("家族聚餐");
  });

  it("完成狀態匯出採用合法 STATUS:CONFIRMED + X-XIAOLIHUA-DONE:1，且相容舊版 COMPLETED", () => {
    const doneEv: CalendarEvent = { ...TIMED_EVENT, done: 1 };
    const ics = exportEventsToIcs([doneEv]);
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).toContain("X-XIAOLIHUA-DONE:1");
    expect(ics).not.toContain("STATUS:COMPLETED");

    const parsed = parseIcsToEvents(ics);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.events[0].done).toBe(1);
    }

    const legacy = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:legacy-1",
      "DTSTART;VALUE=DATE:20270312",
      "SUMMARY:舊版已完成",
      "STATUS:COMPLETED",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const legacyParsed = parseIcsToEvents(legacy);
    expect(legacyParsed.ok).toBe(true);
    if (legacyParsed.ok) {
      expect(legacyParsed.events[0].done).toBe(1);
    }
  });

  it("支援 TZID 時區換算，並對 CANCELLED、RRULE 與跨日行程產生明確警告", () => {
    const sample = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:tz-1",
      "DTSTART;TZID=UTC:20270110T020000",
      "DTEND;TZID=UTC:20270110T030000",
      "SUMMARY:UTC 換算測試",
      "RRULE:FREQ=WEEKLY;COUNT=4",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:cancel-1",
      "DTSTART;VALUE=DATE:20270111",
      "SUMMARY:已取消會議",
      "STATUS:CANCELLED",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:multi-1",
      "DTSTART;VALUE=DATE:20270115",
      "DTEND;VALUE=DATE:20270118",
      "SUMMARY:三天兩夜旅遊",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseIcsToEvents(sample);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.events).toHaveLength(2);
      expect(parsed.skippedCancelled).toBe(1);
      expect(parsed.rruleCount).toBe(1);
      expect(parsed.multiDayCount).toBe(1);
      expect(parsed.warnings).toHaveLength(3);

      // 驗證 UTC 時間換算為本地時間一致
      const expectedLocal = new Date(Date.UTC(2027, 0, 10, 2, 0, 0));
      const expectedTime = `${String(expectedLocal.getHours()).padStart(2, "0")}:${String(expectedLocal.getMinutes()).padStart(2, "0")}`;
      expect(parsed.events[0].start_time).toBe(expectedTime);
    }
  });

  it("支援標準 RRULE 國曆循環匯出與匯入往返", () => {
    const recEv: CalendarEvent = {
      ...TIMED_EVENT,
      id: "ev-rec",
      recurrence: JSON.stringify({
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
        count: 6,
      }),
    };
    const ics = exportEventsToIcs([recEv]);
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=6");
    const parsed = parseIcsToEvents(ics);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.events[0].recurrence).toBeTruthy();
      expect(JSON.parse(parsed.events[0].recurrence!)).toEqual({
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
        count: 6,
      });
    }
  });

  it("RRULE 的 UNTIL 格式與 DTSTART 型別一致（全天純日期、時段浮動時間不加 Z）", () => {
    const allDayUntil: CalendarEvent = {
      ...ALL_DAY_EVENT,
      id: "ev-rec-ad",
      recurrence: JSON.stringify({ freq: "daily", interval: 1, until: "2027-02-20" }),
    };
    const timedUntil: CalendarEvent = {
      ...TIMED_EVENT,
      id: "ev-rec-tm",
      recurrence: JSON.stringify({ freq: "daily", interval: 1, until: "2027-01-20" }),
    };
    const ics = exportEventsToIcs([allDayUntil, timedUntil]);
    expect(ics).toContain("RRULE:FREQ=DAILY;UNTIL=20270220\r\n");
    expect(ics).toContain("RRULE:FREQ=DAILY;UNTIL=20270120T235959\r\n");
    expect(ics).not.toContain("UNTIL=20270120T235959Z");
  });

  it("buildGoogleCalendarWebUrl 正確組裝時段與全天預填網址", () => {
    const timedUrl = buildGoogleCalendarWebUrl(TIMED_EVENT);
    expect(timedUrl).toContain("https://calendar.google.com/calendar/render?");
    expect(timedUrl).toContain("action=TEMPLATE");
    expect(timedUrl).toContain("dates=20270105T093000%2F20270105T103000");
    expect(timedUrl).toContain("ctz=Asia%2FTaipei");

    const allDayUrl = buildGoogleCalendarWebUrl(ALL_DAY_EVENT);
    expect(allDayUrl).toContain("dates=20270206%2F20270207");
  });
});
