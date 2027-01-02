// 行程分類、提醒時間計算與表單驗證邏輯（M2）

import type { CalendarEvent, EventCategory, RecurrenceRule, ReminderMinutes } from "../types";
import { LUNAR_MAX_YEAR, LUNAR_MIN_YEAR } from "./constants";
import { validateRecurrenceRule } from "./recurrence";

/** 行程分類顯示資訊（顏色均確保與淺色背景具備良好辨識度） */
export interface CategoryMeta {
  key: EventCategory;
  label: string;
  color: string;
  bg: string;
}

export const CATEGORY_LIST: readonly CategoryMeta[] = [
  { key: "family", label: "家庭", color: "#c8432b", bg: "#fdeee9" },
  { key: "health", label: "健康", color: "#18665b", bg: "#e8f4f1" },
  { key: "work", label: "工作", color: "#2e5a88", bg: "#eaf1f8" },
  { key: "other", label: "其他", color: "#8a520a", bg: "#f9f1e2" },
];

export const CATEGORY_META: Record<EventCategory, CategoryMeta> = {
  family: CATEGORY_LIST[0],
  health: CATEGORY_LIST[1],
  work: CATEGORY_LIST[2],
  other: CATEGORY_LIST[3],
};

/** 提醒選項清單（順序與 docs/01 第 2.3 節一致） */
export const REMINDER_OPTIONS: readonly { value: ReminderMinutes; label: string }[] = [
  { value: null, label: "不提醒" },
  { value: 0, label: "當時提醒" },
  { value: 10, label: "提前 10 分鐘" },
  { value: 60, label: "提前 1 小時" },
  { value: 1440, label: "提前 1 天" },
];

/** 將提醒提前分鐘數格式化為繁體中文標籤 */
export function formatReminderLabel(minutes: ReminderMinutes): string {
  if (minutes === null) return "不提醒";
  if (minutes === 0) return "當時提醒";
  if (minutes === 10) return "提前 10 分鐘";
  if (minutes === 60) return "提前 1 小時";
  if (minutes === 1440) return "提前 1 天";
  return `提前 ${minutes} 分鐘`;
}

/** 新增／編輯行程表單輸入型別 */
export interface EventFormInput {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  all_day: boolean;
  /** HH:mm，全天為 null */
  start_time: string | null;
  /** HH:mm，可為 null */
  end_time: string | null;
  reminder_minutes: ReminderMinutes;
  category: EventCategory;
  note: string;
  /** 國曆循環規則（null 代表單次行程） */
  recurrence?: RecurrenceRule | null;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 驗證 YYYY-MM-DD 是否為合法真實日期且年份在支援範圍內 */
export function isValidDateKey(dateKey: string): boolean {
  const match = DATE_RE.exec(dateKey);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < LUNAR_MIN_YEAR || year > LUNAR_MAX_YEAR) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(year, month - 1, day);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === month - 1 &&
    probe.getDate() === day
  );
}

/** 驗證行程輸入欄位；合格回傳 null，否則回傳繁體中文錯誤訊息 */
export function validateEventInput(input: EventFormInput): string | null {
  const title = input.title.trim();
  if (!title) return "請先輸入行程名稱喔";
  if (title.length > 200) return "行程名稱最多 200 個字";

  if (!isValidDateKey(input.date)) {
    return "日期格式不正確（支援年份 1900–2100）";
  }

  if (!input.all_day) {
    if (!input.start_time || !TIME_RE.test(input.start_time)) {
      return "請選擇正確的開始時間";
    }
    if (input.end_time && input.end_time.trim() !== "") {
      if (!TIME_RE.test(input.end_time)) {
        return "結束時間格式不正確";
      }
      if (input.end_time <= input.start_time) {
        return "結束時間必須晚於開始時間";
      }
    }
  }

  if (input.reminder_minutes !== null) {
    const allowed: readonly number[] = [0, 10, 60, 1440];
    if (!allowed.includes(input.reminder_minutes)) {
      return "提醒時間設定不正確";
    }
  }

  if (input.recurrence) {
    const recErr = validateRecurrenceRule(input.recurrence, input.date);
    if (recErr) return recErr;
  }

  return null;
}

/**
 * 計算行程提醒觸發的本地時間戳（毫秒）
 * 規則對齊 docs/06 第 2.1 節：全天以當日 09:00 計，非全天以 start_time（預設 09:00）計
 */
export function computeReminderTriggerMs(
  dateKey: string,
  startTime: string | null,
  allDay: boolean,
  reminderMinutes: ReminderMinutes
): number | null {
  if (reminderMinutes === null) return null;
  if (!isValidDateKey(dateKey)) return null;

  const [y, m, d] = dateKey.split("-").map(Number);
  let hour = 9;
  let minute = 0;

  if (!allDay && startTime && TIME_RE.test(startTime)) {
    const [hh, mm] = startTime.split(":").map(Number);
    hour = hh;
    minute = mm;
  }

  const baseMs = new Date(y, m - 1, d, hour, minute, 0, 0).getTime();
  return baseMs - reminderMinutes * 60_000;
}

/** 判斷該行程的提醒時間是否已早於目前時刻 */
export function isReminderInPast(
  event: Pick<CalendarEvent, "date" | "start_time" | "all_day" | "reminder_minutes"> | EventFormInput,
  nowMs: number = Date.now()
): boolean {
  const allDayBool = typeof event.all_day === "boolean" ? event.all_day : event.all_day === 1;
  const triggerMs = computeReminderTriggerMs(
    event.date,
    event.start_time,
    allDayBool,
    event.reminder_minutes
  );
  if (triggerMs === null) return false;
  return triggerMs <= nowMs;
}

/** 產生 UUID v4 行程識別碼 */
export function generateEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const rand = (Math.random() * 16) | 0;
    const value = ch === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

/** 格式化行程時間欄位顯示文字 */
export function formatEventTimeRange(event: Pick<CalendarEvent, "all_day" | "start_time" | "end_time">): string {
  if (event.all_day === 1) return "全天";
  if (!event.start_time) return "全天";
  if (event.end_time) return `${event.start_time}–${event.end_time}`;
  return event.start_time;
}
