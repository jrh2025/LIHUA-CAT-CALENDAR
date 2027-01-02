// 國曆循環行程核心模組（每日／每週／每月／每年，支援單日覆寫與分割截斷，不做農曆循環）

import type {
  CalendarEvent,
  CalendarEventInstance,
  EventOverride,
  RecurrenceFreq,
  RecurrenceRule,
} from "../types";
import { WEEK_LABELS } from "./constants";
import { addDays, formatDateKey } from "./lunar";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ALLOWED_FREQS: readonly RecurrenceFreq[] = ["daily", "weekly", "monthly", "yearly"];
/** 單次展開安全上限，防止異常規則造成無窮迴圈 */
const MAX_EXPAND_ITERATIONS = 50_000;

/** 將 YYYY-MM-DD 解析為本地零時 Date */
export function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** 取得指定西元年月的總天數（month: 1–12） */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** 安全解析 events.recurrence JSON 字串為 RecurrenceRule */
export function parseRecurrence(raw: string | null | undefined): RecurrenceRule | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== "object") return null;
    const freq = obj.freq;
    if (typeof freq !== "string" || !ALLOWED_FREQS.includes(freq as RecurrenceFreq)) {
      return null;
    }
    const intervalRaw = Number(obj.interval ?? 1);
    const interval =
      Number.isInteger(intervalRaw) && intervalRaw >= 1 && intervalRaw <= 365 ? intervalRaw : 1;

    let byWeekday: number[] | undefined;
    if (Array.isArray(obj.byWeekday)) {
      const cleaned = Array.from(
        new Set(
          obj.byWeekday
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
        )
      ).sort((a, b) => a - b);
      if (cleaned.length > 0) byWeekday = cleaned;
    }

    const until =
      typeof obj.until === "string" && DATE_RE.test(obj.until) ? obj.until : null;

    const countRaw = obj.count;
    const count =
      typeof countRaw === "number" && Number.isInteger(countRaw) && countRaw >= 1 && countRaw <= 999
        ? countRaw
        : null;

    return {
      freq: freq as RecurrenceFreq,
      interval,
      ...(byWeekday ? { byWeekday } : {}),
      until,
      count,
    };
  } catch {
    return null;
  }
}

/** 將 RecurrenceRule 序列化為 JSON 字串 */
export function serializeRecurrence(rule: RecurrenceRule | null): string | null {
  if (!rule) return null;
  const normalized: RecurrenceRule = {
    freq: rule.freq,
    interval: rule.interval && rule.interval >= 1 ? Math.trunc(rule.interval) : 1,
    ...(rule.freq === "weekly" && rule.byWeekday && rule.byWeekday.length > 0
      ? {
          byWeekday: Array.from(new Set(rule.byWeekday))
            .filter((d) => d >= 0 && d <= 6)
            .sort((a, b) => a - b),
        }
      : {}),
    ...(rule.until ? { until: rule.until } : {}),
    ...(rule.count && rule.count >= 1 ? { count: Math.trunc(rule.count) } : {}),
  };
  return JSON.stringify(normalized);
}

/** 驗證循環規則是否合法 */
export function validateRecurrenceRule(rule: RecurrenceRule | null, startDate: string): string | null {
  if (!rule) return null;
  if (!ALLOWED_FREQS.includes(rule.freq)) return "循環頻率不正確";
  const interval = rule.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    return "循環間隔須為 1 到 365 之間的整數";
  }
  if (rule.freq === "weekly" && rule.byWeekday && rule.byWeekday.length === 0) {
    return "每週循環請至少選擇一天";
  }
  if (rule.until) {
    if (!DATE_RE.test(rule.until)) return "結束日期格式不正確";
    if (rule.until < startDate) return "結束日期不可早於行程起始日";
  }
  if (rule.count !== undefined && rule.count !== null) {
    if (!Number.isInteger(rule.count) || rule.count < 1 || rule.count > 999) {
      return "重複次數須為 1 到 999 次";
    }
  }
  return null;
}

/** 取得單日覆寫 Map 索引鍵 */
export function overrideKey(eventId: string, occurrenceDate: string): string {
  return `${eventId}|${occurrenceDate}`;
}

/** 產生易讀的繁體中文循環摘要標籤 */
export function formatRecurrenceLabel(
  ruleOrRaw: RecurrenceRule | string | null | undefined,
  baseDateKey: string
): string {
  const rule = typeof ruleOrRaw === "string" || ruleOrRaw == null ? parseRecurrence(ruleOrRaw) : ruleOrRaw;
  if (!rule) return "";

  const interval = rule.interval ?? 1;
  const baseDate = DATE_RE.test(baseDateKey) ? parseDateKeyLocal(baseDateKey) : new Date();
  let core = "";

  switch (rule.freq) {
    case "daily":
      core = interval === 1 ? "每天" : `每 ${interval} 天`;
      break;
    case "weekly": {
      const days =
        rule.byWeekday && rule.byWeekday.length > 0 ? rule.byWeekday : [baseDate.getDay()];
      const dayText = days.map((d) => WEEK_LABELS[d]).join("、");
      if (interval === 1 && days.length === 7) {
        core = "每天";
      } else if (
        interval === 1 &&
        days.length === 5 &&
        days.join(",") === "1,2,3,4,5"
      ) {
        core = "每週平日";
      } else {
        core = interval === 1 ? `每週${dayText}` : `每 ${interval} 週${dayText}`;
      }
      break;
    }
    case "monthly": {
      const dayNum = baseDate.getDate();
      core = interval === 1 ? `每月 ${dayNum} 日` : `每 ${interval} 個月 ${dayNum} 日`;
      break;
    }
    case "yearly": {
      const mo = baseDate.getMonth() + 1;
      const d = baseDate.getDate();
      core = interval === 1 ? `每年 ${mo}/${d}` : `每 ${interval} 年 ${mo}/${d}`;
      break;
    }
  }

  if (rule.until) {
    return `${core}（至 ${rule.until.replace(/-/g, "/")}）`;
  }
  if (rule.count) {
    return `${core}（共 ${rule.count} 次）`;
  }
  return core;
}

/** 計算將循環行程於 splitDateKey 處截斷時，原系列的新結束日期（前一天） */
export function truncateRecurrenceBefore(
  event: Pick<CalendarEvent, "date" | "recurrence">,
  splitDateKey: string
): { newUntil: string | null; shouldDeleteOriginal: boolean; updatedRecurrence: string | null } {
  if (splitDateKey <= event.date) {
    return { newUntil: null, shouldDeleteOriginal: true, updatedRecurrence: null };
  }
  const rule = parseRecurrence(event.recurrence);
  if (!rule) {
    return { newUntil: null, shouldDeleteOriginal: false, updatedRecurrence: null };
  }
  const prevDayKey = formatDateKey(addDays(parseDateKeyLocal(splitDateKey), -1));
  if (prevDayKey < event.date) {
    return { newUntil: null, shouldDeleteOriginal: true, updatedRecurrence: null };
  }
  const updatedRule: RecurrenceRule = {
    ...rule,
    until: prevDayKey,
    count: null,
  };
  return {
    newUntil: prevDayKey,
    shouldDeleteOriginal: false,
    updatedRecurrence: serializeRecurrence(updatedRule),
  };
}

/** 將單筆行程與單日覆寫合併為展開實例 */
function applyOverride(
  event: CalendarEvent,
  occurrenceDate: string,
  isRecurring: boolean,
  override?: EventOverride
): CalendarEventInstance | null {
  if (override?.status === "skipped") return null;

  const isDone =
    override?.status === "done"
      ? 1
      : override?.status === "normal"
        ? 0
        : isRecurring
          ? 0
          : event.done;

  const allDay = override?.all_day !== null && override?.all_day !== undefined ? override.all_day : event.all_day;
  const startTime =
    allDay === 1
      ? null
      : override?.start_time !== null && override?.start_time !== undefined
        ? override.start_time
        : event.start_time;
  const endTime =
    allDay === 1
      ? null
      : override?.end_time !== null && override?.end_time !== undefined
        ? override.end_time
        : event.end_time;

  return {
    ...event,
    date: occurrenceDate,
    title: override?.title ?? event.title,
    start_time: startTime,
    end_time: endTime,
    all_day: allDay,
    reminder_minutes:
      override && override.reminder_minutes !== undefined
        ? override.reminder_minutes
        : event.reminder_minutes,
    category: override?.category ?? event.category,
    note: override?.note ?? event.note,
    done: isDone,
    is_recurring: isRecurring,
    series_start_date: event.date,
    has_override: Boolean(override),
  };
}

/**
 * 將單筆（單次或循環）行程展開於 [rangeStart, rangeEnd] 區間內的實例列表
 * - 嚴格處理月底日期夾限（1/31 → 2/28 → 3/31）與閏年 2/29 → 2/28
 * - 嚴格從 event.date 起計算 count，避免查詢較晚月份時次數偏移
 */
export function expandEventOccurrences(
  event: CalendarEvent,
  rangeStart: string,
  rangeEnd: string,
  overridesMap?: ReadonlyMap<string, EventOverride>
): CalendarEventInstance[] {
  const rule = parseRecurrence(event.recurrence);
  if (!rule) {
    if (event.date < rangeStart || event.date > rangeEnd) return [];
    const ov = overridesMap?.get(overrideKey(event.id, event.date));
    const inst = applyOverride(event, event.date, false, ov);
    return inst ? [inst] : [];
  }

  if (rangeEnd < event.date) return [];
  const interval = rule.interval ?? 1;
  const effectiveEnd = rule.until && rule.until < rangeEnd ? rule.until : rangeEnd;
  if (effectiveEnd < event.date) return [];

  const [sy, sm, sd] = event.date.split("-").map(Number);
  const startDateObj = new Date(sy, sm - 1, sd);
  const maxCount = rule.count ?? Number.POSITIVE_INFINITY;

  const results: CalendarEventInstance[] = [];
  let emittedTotal = 0;

  const pushIfInRange = (occKey: string): boolean => {
    emittedTotal += 1;
    if (occKey >= rangeStart && occKey <= effectiveEnd) {
      const ov = overridesMap?.get(overrideKey(event.id, occKey));
      const inst = applyOverride(event, occKey, true, ov);
      if (inst) results.push(inst);
    }
    return emittedTotal >= maxCount;
  };

  if (rule.freq === "daily") {
    for (let i = 0; i < MAX_EXPAND_ITERATIONS; i++) {
      const cur = addDays(startDateObj, i * interval);
      const key = formatDateKey(cur);
      if (key > effectiveEnd) break;
      if (pushIfInRange(key)) break;
    }
    return results;
  }

  if (rule.freq === "weekly") {
    const weekdays =
      rule.byWeekday && rule.byWeekday.length > 0 ? rule.byWeekday : [startDateObj.getDay()];
    const weekSet = new Set(weekdays);
    // 對齊起始日所在週的週日
    const anchorSunday = addDays(startDateObj, -startDateObj.getDay());
    for (let w = 0; w < MAX_EXPAND_ITERATIONS; w++) {
      const weekStart = addDays(anchorSunday, w * interval * 7);
      const weekStartKey = formatDateKey(weekStart);
      if (weekStartKey > effectiveEnd) break;
      let reachedMax = false;
      for (let d = 0; d < 7; d++) {
        if (!weekSet.has(d)) continue;
        const cur = addDays(weekStart, d);
        const key = formatDateKey(cur);
        if (key < event.date) continue;
        if (key > effectiveEnd) {
          reachedMax = true;
          break;
        }
        if (pushIfInRange(key)) {
          reachedMax = true;
          break;
        }
      }
      if (reachedMax) break;
    }
    return results;
  }

  if (rule.freq === "monthly") {
    for (let i = 0; i < MAX_EXPAND_ITERATIONS; i++) {
      const totalMonths = (sm - 1) + i * interval;
      const targetYear = sy + Math.floor(totalMonths / 12);
      const targetMonth = (totalMonths % 12) + 1;
      if (targetYear > 2100) break;
      const clampedDay = Math.min(sd, daysInMonth(targetYear, targetMonth));
      const key = `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
      if (key > effectiveEnd) break;
      if (pushIfInRange(key)) break;
    }
    return results;
  }

  // yearly
  for (let i = 0; i < MAX_EXPAND_ITERATIONS; i++) {
    const targetYear = sy + i * interval;
    if (targetYear > 2100) break;
    const clampedDay = Math.min(sd, daysInMonth(targetYear, sm));
    const key = `${targetYear}-${String(sm).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
    if (key > effectiveEnd) break;
    if (pushIfInRange(key)) break;
  }

  return results;
}

/** 對展開後的單日行程列表排序（全天優先，再依開始時間與建立時間） */
export function sortEventInstances(list: CalendarEventInstance[]): CalendarEventInstance[] {
  return [...list].sort((a, b) => {
    if (a.all_day !== b.all_day) return b.all_day - a.all_day;
    const ta = a.start_time ?? "";
    const tb = b.start_time ?? "";
    if (ta !== tb) return ta.localeCompare(tb);
    return a.created_at.localeCompare(b.created_at);
  });
}
