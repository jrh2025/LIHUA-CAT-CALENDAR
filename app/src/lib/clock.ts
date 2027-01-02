// 時間工具純邏輯模組：鬧鐘（含吃藥專用模板）、倒數計時、碼表格式化、世界時鐘時差計算

import type { AlarmRecord, AlarmSoundMode, AlarmTemplateType } from "../types";
import { WEEK_LABELS } from "./constants";

/** 倒數計時常用快速預設（分鐘） */
export const TIMER_PRESET_MINUTES: readonly number[] = [1, 3, 5, 10, 15, 30];

/** 吃藥提醒專用單筆模板 */
export interface MedicineTemplate {
  id: string;
  label: string;
  hour: number;
  minute: number;
  days_of_week: number[];
  snooze_minutes: number;
  description: string;
}

export const MEDICINE_TEMPLATES: readonly MedicineTemplate[] = [
  {
    id: "med-breakfast",
    label: "早餐飯後吃藥",
    hour: 8,
    minute: 0,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    snooze_minutes: 10,
    description: "每日 08:00",
  },
  {
    id: "med-lunch",
    label: "午餐飯後吃藥",
    hour: 12,
    minute: 30,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    snooze_minutes: 10,
    description: "每日 12:30",
  },
  {
    id: "med-dinner",
    label: "晚餐飯後吃藥",
    hour: 18,
    minute: 30,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    snooze_minutes: 10,
    description: "每日 18:30",
  },
  {
    id: "med-bedtime",
    label: "睡前吃藥",
    hour: 22,
    minute: 0,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    snooze_minutes: 10,
    description: "每日 22:00",
  },
];

/** 三餐飯後套組（一鍵建立早中晚三筆每日吃藥鬧鐘） */
export const MEDICINE_THREE_MEAL_BUNDLE: readonly MedicineTemplate[] = MEDICINE_TEMPLATES.slice(0, 3);

/** 鬧鐘提示音中文標籤 */
export const ALARM_SOUND_LABELS: Record<AlarmSoundMode, string> = {
  default: "系統鬧鐘鈴聲",
  meow: "小狸花喵叫",
  vibrate: "僅震動",
};

/** 全球常用世界時鐘城市表 */
export interface WorldClockCity {
  tz: string;
  city: string;
  country: string;
}

export const WORLD_CLOCK_CITIES: readonly WorldClockCity[] = [
  { tz: "Asia/Taipei", city: "台北", country: "台灣" },
  { tz: "Asia/Tokyo", city: "東京", country: "日本" },
  { tz: "Asia/Seoul", city: "首爾", country: "韓國" },
  { tz: "Asia/Hong_Kong", city: "香港", country: "香港" },
  { tz: "Asia/Singapore", city: "新加坡", country: "新加坡" },
  { tz: "Asia/Bangkok", city: "曼谷", country: "泰國" },
  { tz: "Asia/Manila", city: "馬尼拉", country: "菲律賓" },
  { tz: "Asia/Shanghai", city: "上海", country: "中國" },
  { tz: "Asia/Kolkata", city: "新德里", country: "印度" },
  { tz: "Asia/Dubai", city: "杜拜", country: "阿聯酋" },
  { tz: "Australia/Sydney", city: "雪梨", country: "澳洲" },
  { tz: "Australia/Melbourne", city: "墨爾本", country: "澳洲" },
  { tz: "Pacific/Auckland", city: "奧克蘭", country: "紐西蘭" },
  { tz: "Europe/London", city: "倫敦", country: "英國" },
  { tz: "Europe/Paris", city: "巴黎", country: "法國" },
  { tz: "Europe/Berlin", city: "柏林", country: "德國" },
  { tz: "Europe/Rome", city: "羅馬", country: "義大利" },
  { tz: "Europe/Amsterdam", city: "阿姆斯特丹", country: "荷蘭" },
  { tz: "America/New_York", city: "紐約", country: "美國" },
  { tz: "America/Chicago", city: "芝加哥", country: "美國" },
  { tz: "America/Los_Angeles", city: "洛杉磯", country: "美國" },
  { tz: "America/Toronto", city: "多倫多", country: "加拿大" },
  { tz: "America/Vancouver", city: "溫哥華", country: "加拿大" },
  { tz: "Pacific/Honolulu", city: "檀香山", country: "美國" },
];

/** 格式化鬧鐘時間 HH:mm */
export function formatAlarmTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** 解析鬧鐘重複星期陣列 */
export function parseAlarmDays(daysJson: string | number[]): number[] {
  if (Array.isArray(daysJson)) {
    return Array.from(new Set(daysJson.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort(
      (a, b) => a - b
    );
  }
  try {
    const parsed = JSON.parse(daysJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((v) => Number(v)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
  } catch {
    return [];
  }
}

/** 格式化鬧鐘重複星期摘要文字 */
export function formatAlarmDaysLabel(daysInput: string | number[]): string {
  const days = parseAlarmDays(daysInput);
  if (days.length === 0) return "僅一次";
  if (days.length === 7) return "每天";
  if (days.length === 5 && days.join(",") === "1,2,3,4,5") return "平日（週一～五）";
  if (days.length === 2 && days.join(",") === "0,6") return "週末（六、日）";
  return `每週${days.map((d) => WEEK_LABELS[d]).join("、")}`;
}

/**
 * 計算鬧鐘下次觸發的本地時間戳（毫秒）
 * - 單次（days 為空）：今日該時間未過則為今日，已過則為明日
 * - 重複（days 非空）：從今日起最多往後找 7 天內最近的符合星期且 > nowMs 之時刻
 */
export function computeNextAlarmTriggerMs(
  hour: number,
  minute: number,
  daysInput: string | number[],
  nowMs: number = Date.now()
): number {
  const days = parseAlarmDays(daysInput);
  const now = new Date(nowMs);
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
      hour,
      minute,
      0,
      0
    );
    if (candidate.getTime() <= nowMs) continue;
    if (days.length === 0 || days.includes(candidate.getDay())) {
      return candidate.getTime();
    }
  }
  // 理論上不會到此，防呆回傳隔日
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, minute, 0, 0).getTime();
}

/** 格式化距離下次響鈴的倒數提示文字 */
export function formatNextAlarmCountdown(
  alarm: Pick<AlarmRecord, "hour" | "minute" | "days_of_week" | "enabled">,
  nowMs: number = Date.now()
): string {
  if (alarm.enabled !== 1) return "已關閉";
  const nextMs = computeNextAlarmTriggerMs(alarm.hour, alarm.minute, alarm.days_of_week, nowMs);
  const diffMin = Math.max(1, Math.ceil((nextMs - nowMs) / 60_000));
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) {
    return hours > 0 ? `${days} 天 ${hours} 小時後響鈴` : `${days} 天後響鈴`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours} 小時 ${mins} 分後響鈴` : `${hours} 小時後響鈴`;
  }
  return `${mins} 分鐘後響鈴`;
}

/** 格式化倒數計時器剩餘毫秒為 HH:MM:SS 或 MM:SS */
export function formatTimerMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** 格式化碼表毫秒數為 MM:SS.cc（若滿 1 小時顯示 HH:MM:SS.cc） */
export function formatStopwatchMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const h = Math.floor(safe / 3_600_000);
  const m = Math.floor((safe % 3_600_000) / 60_000);
  const s = Math.floor((safe % 60_000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}.${pad(cs)}` : `${pad(m)}:${pad(s)}.${pad(cs)}`;
}

export interface WorldClockRow {
  tz: string;
  city: string;
  country: string;
  timeText: string;
  dateText: string;
  diffText: string;
  isNight: boolean;
}

/** 取得某個時區在指定時間點相對於 UTC 的偏移分鐘數 */
function getTzOffsetMinutes(timeZone: string, date: Date): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  const h = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, h, map.minute, map.second);
  return Math.round((asUtc - date.getTime()) / 60_000);
}

/** 計算單一世界時鐘城市的即時時間與相對台北時差 */
export function formatWorldClockRow(tz: string, now: Date = new Date()): WorldClockRow {
  const meta = WORLD_CLOCK_CITIES.find((c) => c.tz === tz) ?? {
    tz,
    city: tz.split("/").pop()?.replace(/_/g, " ") || tz,
    country: "",
  };

  try {
    const timeFmt = new Intl.DateTimeFormat("zh-TW", {
      timeZone: tz,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const dateFmt = new Intl.DateTimeFormat("zh-TW", {
      timeZone: tz,
      month: "numeric",
      day: "numeric",
      weekday: "short",
    });
    const hourFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour12: false,
      hour: "2-digit",
    });
    const hourNum = Number(hourFmt.format(now)) % 24;
    const isNight = hourNum < 6 || hourNum >= 18;

    const targetOff = getTzOffsetMinutes(tz, now);
    const taipeiOff = getTzOffsetMinutes("Asia/Taipei", now);
    const diffMin = targetOff - taipeiOff;
    let diffText = "與台北同步";
    if (diffMin !== 0) {
      const sign = diffMin > 0 ? "+" : "-";
      const absH = Math.abs(diffMin) / 60;
      const numText = Number.isInteger(absH) ? String(absH) : absH.toFixed(1);
      diffText = diffMin > 0 ? `比台北快 ${numText} 小時` : `比台北慢 ${numText} 小時`;
      if (sign === "+") diffText = `比台北快 ${numText} 小時`;
    }

    return {
      tz,
      city: meta.city,
      country: meta.country,
      timeText: timeFmt.format(now).replace(/^24:/, "00:"),
      dateText: dateFmt.format(now),
      diffText,
      isNight,
    };
  } catch {
    return {
      tz,
      city: meta.city,
      country: meta.country,
      timeText: "--:--:--",
      dateText: "",
      diffText: "未知時區",
      isNight: false,
    };
  }
}

/** 判斷鬧鐘是否為吃藥提醒類型 */
export function isMedicineAlarm(templateType: AlarmTemplateType): boolean {
  return templateType === "medicine";
}
