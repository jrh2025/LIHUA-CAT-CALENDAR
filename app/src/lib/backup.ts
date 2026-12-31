// JSON 備份匯出與嚴格 Schema 校驗模組（M6，對齊 docs/02-架構設計.md 第 6 節）

import type {
  AppSettings,
  CalendarEvent,
  EventCategory,
  FontSizeKey,
  HomeBlockConfig,
  ReminderMinutes,
  WeatherCity,
} from "../types";
import { isValidDateKey } from "./events";
import { HOME_BLOCK_IDS, isHomeBlockId } from "./layout";
import { isValidWeatherCity } from "./weather";

/** 備份格式識別名稱 */
export const BACKUP_APP_ID = "xiaolihua-calendar";

/** 目前支援的備份 Schema 版本 */
export const BACKUP_SCHEMA_VERSION = 1;

/** 單份備份行程筆數上限 */
export const BACKUP_MAX_EVENTS = 10_000;

/** 單份備份檔案大小上限（10 MB） */
export const BACKUP_MAX_BYTES = 10 * 1024 * 1024;

/** 匯出時間允許的未來時鐘容差（5 分鐘，避免跨裝置微幅時鐘偏差誤拒合法備份） */
const EXPORT_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** 單次最多回報的錯誤明細筆數 */
const MAX_REPORTED_ERRORS = 12;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ALLOWED_CATEGORIES: readonly EventCategory[] = ["family", "health", "work", "other"];
const ALLOWED_REMINDERS: readonly number[] = [0, 10, 60, 1440];
const ALLOWED_FONT_SIZES: readonly FontSizeKey[] = ["standard", "large", "xlarge"];

/** 備份 JSON 檔案頂層結構 */
export interface BackupPayload {
  app: typeof BACKUP_APP_ID;
  version: typeof BACKUP_SCHEMA_VERSION;
  exported_at: string;
  events: CalendarEvent[];
  settings?: Partial<AppSettings>;
}

/** 驗證通過後的安全備份資料 */
export interface ValidatedBackup {
  exportedAt: string;
  events: CalendarEvent[];
  settings?: Partial<AppSettings>;
}

export type BackupValidationResult =
  | { ok: true; data: ValidatedBackup }
  | { ok: false; errors: string[] };

/** 將 Date 轉為含本地時區偏移的 ISO 8601 字串（如 2026-12-29T17:15:00+08:00） */
export function formatLocalIso(date: Date): string {
  const pad = (n: number) => String(Math.abs(Math.trunc(n))).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const oh = pad(Math.floor(Math.abs(offsetMin) / 60));
  const om = pad(Math.abs(offsetMin) % 60);
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}${sign}${oh}:${om}`;
}

/** 產生備份檔建議檔名（含本地日期） */
export function buildBackupFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `xiaolihua-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.json`;
}

/** 組裝完整備份物件 */
export function buildBackupPayload(
  events: readonly CalendarEvent[],
  settings: AppSettings,
  now: Date = new Date()
): BackupPayload {
  return {
    app: BACKUP_APP_ID,
    version: BACKUP_SCHEMA_VERSION,
    exported_at: formatLocalIso(now),
    events: events.map((ev) => ({ ...ev })),
    settings: { ...settings },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 3;
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function pushError(errors: string[], msg: string): void {
  errors.push(msg);
}

function capErrors(errors: string[]): string[] {
  if (errors.length <= MAX_REPORTED_ERRORS) return errors;
  const extra = errors.length - MAX_REPORTED_ERRORS;
  return [...errors.slice(0, MAX_REPORTED_ERRORS), `另有 ${extra} 條錯誤，請修正後再匯入`];
}

function validateSettingsObject(
  raw: unknown,
  errors: string[]
): Partial<AppSettings> | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) {
    pushError(errors, "設定欄位（settings）格式不正確，須為物件");
    return undefined;
  }

  const out: Partial<AppSettings> = {};

  if (raw.font_size !== undefined) {
    if (
      typeof raw.font_size === "string" &&
      ALLOWED_FONT_SIZES.includes(raw.font_size as FontSizeKey)
    ) {
      out.font_size = raw.font_size as FontSizeKey;
    } else {
      pushError(errors, "設定 font_size 無效（僅支援 standard／large／xlarge）");
    }
  }

  if (raw.week_start !== undefined) {
    if (raw.week_start === 0 || raw.week_start === 1) {
      out.week_start = raw.week_start;
    } else {
      pushError(errors, "設定 week_start 無效（僅支援 0 或 1）");
    }
  }

  const boolKeys = ["show_yiji", "show_lunar", "show_terms", "muted", "reduce_motion"] as const;
  for (const key of boolKeys) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] === "boolean") {
        out[key] = raw[key];
      } else {
        pushError(errors, `設定 ${key} 須為布林值（true／false）`);
      }
    }
  }

  if (raw.weather_city !== undefined) {
    if (typeof raw.weather_city === "string" && isValidWeatherCity(raw.weather_city)) {
      out.weather_city = raw.weather_city as WeatherCity;
    } else {
      pushError(errors, "設定 weather_city 無效（不支援的天氣地點）");
    }
  }

  if (raw.default_reminder_minutes !== undefined) {
    const r = raw.default_reminder_minutes;
    if (r === null || (typeof r === "number" && ALLOWED_REMINDERS.includes(r))) {
      out.default_reminder_minutes = r as ReminderMinutes;
    } else {
      pushError(errors, "設定 default_reminder_minutes 無效（僅支援 null／0／10／60／1440）");
    }
  }

  if (raw.home_layout !== undefined) {
    if (!Array.isArray(raw.home_layout) || raw.home_layout.length !== HOME_BLOCK_IDS.length) {
      pushError(errors, `設定 home_layout 無效（須為包含 ${HOME_BLOCK_IDS.length} 個區塊的陣列）`);
    } else {
      const seen = new Set<string>();
      const parsedLayout: HomeBlockConfig[] = [];
      let valid = true;
      for (const item of raw.home_layout) {
        if (!isPlainObject(item) || !isHomeBlockId(item.id) || typeof item.visible !== "boolean") {
          valid = false;
          pushError(errors, "設定 home_layout 項目格式無效（須含合法 id 與布林 visible）");
          break;
        }
        if (seen.has(item.id)) {
          valid = false;
          pushError(errors, "設定 home_layout 包含重複的區塊 id");
          break;
        }
        seen.add(item.id);
        parsedLayout.push({ id: item.id, visible: item.visible });
      }
      if (valid) {
        if (parsedLayout.every((item) => !item.visible)) {
          pushError(errors, "設定 home_layout 至少需保留一個顯示中的區塊");
        } else {
          out.home_layout = parsedLayout;
        }
      }
    }
  }

  return out;
}

/**
 * 嚴格校驗匯入的備份 JSON 文字（全部通過才放行，任一筆違規即整包拒絕）
 */
export function validateBackupText(
  rawText: string,
  byteSize?: number,
  nowMs: number = Date.now()
): BackupValidationResult {
  const actualBytes = byteSize ?? utf8ByteLength(rawText);
  if (actualBytes > BACKUP_MAX_BYTES) {
    return {
      ok: false,
      errors: [`備份檔案過大（上限 10 MB，目前約 ${(actualBytes / (1024 * 1024)).toFixed(1)} MB）`],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, errors: ["檔案不是合法的 JSON 格式，請確認是否選錯檔案"] };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, errors: ["備份檔案頂層必須為 JSON 物件"] };
  }

  const errors: string[] = [];

  if (parsed.app !== BACKUP_APP_ID) {
    pushError(errors, `備份來源不符（app 須為 "${BACKUP_APP_ID}"）`);
  }

  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version) || parsed.version < 1) {
    pushError(errors, "備份版本號（version）不正確，須為正整數");
  } else if (parsed.version > BACKUP_SCHEMA_VERSION) {
    pushError(
      errors,
      `此備份版本（v${parsed.version}）高於目前支援版本（v${BACKUP_SCHEMA_VERSION}），請先更新 App`
    );
  } else if (parsed.version !== BACKUP_SCHEMA_VERSION) {
    pushError(errors, `不支援的備份版本（v${parsed.version}）`);
  }

  let exportedAt = "";
  if (!isValidIsoTimestamp(parsed.exported_at)) {
    pushError(errors, "匯出時間（exported_at）缺少或格式不正確");
  } else {
    exportedAt = parsed.exported_at;
    const exportedMs = Date.parse(exportedAt);
    if (exportedMs > nowMs + EXPORT_CLOCK_SKEW_MS) {
      pushError(errors, `匯出時間晚於目前裝置時間（${exportedAt}），已拒絕匯入以防偽造檔案`);
    }
  }

  const validatedEvents: CalendarEvent[] = [];
  if (!Array.isArray(parsed.events)) {
    pushError(errors, "行程資料（events）必須為陣列");
  } else if (parsed.events.length > BACKUP_MAX_EVENTS) {
    pushError(errors, `行程筆數超過上限（最多 ${BACKUP_MAX_EVENTS} 筆，目前 ${parsed.events.length} 筆）`);
  } else {
    const seenIds = new Set<string>();
    for (let i = 0; i < parsed.events.length; i++) {
      const item = parsed.events[i];
      const prefix = `第 ${i + 1} 筆行程`;

      if (!isPlainObject(item)) {
        pushError(errors, `${prefix}：格式不正確，須為物件`);
        continue;
      }

      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id || id.length > 120) {
        pushError(errors, `${prefix}：缺少合法識別碼（id）`);
      } else if (seenIds.has(id)) {
        pushError(errors, `${prefix}：識別碼（id）重複`);
      } else {
        seenIds.add(id);
      }

      const title = typeof item.title === "string" ? item.title.trim() : "";
      if (!title) {
        pushError(errors, `${prefix}：標題不可空白`);
      } else if (title.length > 200) {
        pushError(errors, `${prefix}：標題超過 200 字上限`);
      }

      const date = typeof item.date === "string" ? item.date : "";
      if (!isValidDateKey(date)) {
        pushError(errors, `${prefix}：日期無效（須為 1900–2100 合法 YYYY-MM-DD）`);
      }

      const allDay = item.all_day;
      if (allDay !== 0 && allDay !== 1) {
        pushError(errors, `${prefix}：all_day 欄位須為 0 或 1`);
      }

      const startTime = item.start_time;
      const endTime = item.end_time;
      if (allDay === 1) {
        if (startTime !== null && startTime !== undefined) {
          pushError(errors, `${prefix}：全天行程的 start_time 須為 null`);
        }
        if (endTime !== null && endTime !== undefined) {
          if (typeof endTime !== "string" || !TIME_RE.test(endTime)) {
            pushError(errors, `${prefix}：end_time 格式不正確（須為 HH:mm 或 null）`);
          }
        }
      } else if (allDay === 0) {
        if (typeof startTime !== "string" || !TIME_RE.test(startTime)) {
          pushError(errors, `${prefix}：非全天行程的 start_time 須為合法 HH:mm`);
        }
        if (endTime !== null && endTime !== undefined) {
          if (typeof endTime !== "string" || !TIME_RE.test(endTime)) {
            pushError(errors, `${prefix}：end_time 格式不正確（須為 HH:mm 或 null）`);
          } else if (typeof startTime === "string" && TIME_RE.test(startTime) && endTime <= startTime) {
            pushError(errors, `${prefix}：結束時間（${endTime}）必須晚於開始時間（${startTime}）`);
          }
        }
      }

      const reminder = item.reminder_minutes;
      if (reminder !== null && (typeof reminder !== "number" || !ALLOWED_REMINDERS.includes(reminder))) {
        pushError(errors, `${prefix}：reminder_minutes 無效（僅支援 null／0／10／60／1440）`);
      }

      const category = item.category;
      if (typeof category !== "string" || !ALLOWED_CATEGORIES.includes(category as EventCategory)) {
        pushError(errors, `${prefix}：分類（category）無效（僅支援 family／health／work／other）`);
      }

      if (typeof item.note !== "string") {
        pushError(errors, `${prefix}：備註（note）須為字串`);
      } else if (item.note.length > 2000) {
        pushError(errors, `${prefix}：備註超過 2000 字上限`);
      }

      if (item.done !== 0 && item.done !== 1) {
        pushError(errors, `${prefix}：done 欄位須為 0 或 1`);
      }

      if (item.recurrence !== undefined && item.recurrence !== null && typeof item.recurrence !== "string") {
        pushError(errors, `${prefix}：recurrence 欄位須為 null 或字串`);
      }

      if (!isValidIsoTimestamp(item.created_at)) {
        pushError(errors, `${prefix}：created_at 時間格式不正確`);
      }

      if (!isValidIsoTimestamp(item.updated_at)) {
        pushError(errors, `${prefix}：updated_at 時間格式不正確`);
      }

      if (errors.length === 0) {
        validatedEvents.push({
          id,
          title,
          date,
          start_time: allDay === 1 ? null : (startTime as string),
          end_time: allDay === 1 ? null : ((endTime ?? null) as string | null),
          all_day: allDay as 0 | 1,
          reminder_minutes: reminder as ReminderMinutes,
          category: category as EventCategory,
          note: item.note as string,
          done: item.done as 0 | 1,
          recurrence: (item.recurrence ?? null) as string | null,
          created_at: item.created_at as string,
          updated_at: item.updated_at as string,
        });
      }
    }
  }

  const settings = validateSettingsObject(parsed.settings, errors);

  if (errors.length > 0) {
    return { ok: false, errors: capErrors(errors) };
  }

  return {
    ok: true,
    data: {
      exportedAt,
      events: validatedEvents,
      settings,
    },
  };
}
