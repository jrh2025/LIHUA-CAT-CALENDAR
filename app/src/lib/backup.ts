// JSON 備份匯出與嚴格 Schema 校驗模組（v0.8.0 支援 Schema v2 完整備份，並完全向下相容 v1 還原）

import type {
  AlarmRecord,
  AlarmSoundMode,
  AlarmTemplateType,
  AppSettings,
  CalendarEvent,
  DailyStepRecord,
  EventCategory,
  EventOverride,
  EventOverrideStatus,
  FontSizeKey,
  HomeBlockConfig,
  NoteAttachment,
  NoteColor,
  NoteMode,
  NoteRecord,
  ReminderMinutes,
  WeatherCity,
  WeatherCustomLocation,
} from "../types";
import { isValidDateKey } from "./events";
import { HOME_BLOCK_IDS, isHomeBlockId } from "./layout";
import { isValidCustomLocation, isValidWeatherCity } from "./weather";

/** 備份格式識別名稱 */
export const BACKUP_APP_ID = "xiaolihua-calendar";

/** 目前支援的備份 Schema 版本（v2 納入循環覆寫、鬧鐘、記事本與圖片附件、每日計步） */
export const BACKUP_SCHEMA_VERSION = 2;

/** 單份備份行程筆數上限 */
export const BACKUP_MAX_EVENTS = 10_000;

/** v2 新增資料表上限（防異常檔案耗盡裝置記憶體或空間） */
export const BACKUP_MAX_ALARMS = 500;
export const BACKUP_MAX_NOTES = 2_000;
export const BACKUP_MAX_DAILY_STEPS = 5_000;
export const BACKUP_MAX_ATTACHMENTS_PER_NOTE = 6;
/** 單張圖片 data URL 長度上限（約 2 MB Base64） */
export const BACKUP_MAX_ATTACHMENT_URL_CHARS = 2_800_000;

/** 單份備份檔案大小上限（30 MB，容納記事圖片附件） */
export const BACKUP_MAX_BYTES = 30 * 1024 * 1024;

/** 匯出時間允許的未來時鐘容差（5 分鐘） */
const EXPORT_CLOCK_SKEW_MS = 5 * 60 * 1000;

const MAX_REPORTED_ERRORS = 12;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ALLOWED_CATEGORIES: readonly EventCategory[] = ["family", "health", "work", "other"];
const ALLOWED_REMINDERS: readonly number[] = [0, 10, 60, 1440];
const ALLOWED_FONT_SIZES: readonly FontSizeKey[] = ["standard", "large", "xlarge"];
const ALLOWED_OVERRIDE_STATUS: readonly EventOverrideStatus[] = ["normal", "done", "skipped"];
const ALLOWED_ALARM_SOUNDS: readonly AlarmSoundMode[] = ["default", "meow", "vibrate"];
const ALLOWED_ALARM_TEMPLATES: readonly AlarmTemplateType[] = ["general", "medicine"];
const ALLOWED_NOTE_MODES: readonly NoteMode[] = ["text", "checklist"];
const ALLOWED_NOTE_COLORS: readonly NoteColor[] = ["cream", "rose", "sage", "sky", "butter"];

/** 備份 JSON 檔案頂層結構（v2） */
export interface BackupPayload {
  app: typeof BACKUP_APP_ID;
  version: typeof BACKUP_SCHEMA_VERSION;
  exported_at: string;
  events: CalendarEvent[];
  event_overrides?: EventOverride[];
  alarms?: AlarmRecord[];
  notes?: Omit<NoteRecord, "attachments">[];
  note_attachments?: NoteAttachment[];
  daily_steps?: DailyStepRecord[];
  settings?: Partial<AppSettings>;
}

/** 驗證通過後的安全備份資料 */
export interface ValidatedBackup {
  version: number;
  exportedAt: string;
  events: CalendarEvent[];
  event_overrides?: EventOverride[];
  alarms?: AlarmRecord[];
  notes?: Omit<NoteRecord, "attachments">[];
  note_attachments?: NoteAttachment[];
  daily_steps?: DailyStepRecord[];
  settings?: Partial<AppSettings>;
}

export type BackupValidationResult =
  | { ok: true; data: ValidatedBackup }
  | { ok: false; errors: string[] };

/** 將 Date 轉為含本地時區偏移的 ISO 8601 字串 */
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

/** 組裝完整備份物件（v2） */
export function buildBackupPayload(
  events: readonly CalendarEvent[],
  settings: AppSettings,
  now: Date = new Date(),
  extras?: {
    event_overrides?: readonly EventOverride[];
    alarms?: readonly AlarmRecord[];
    notes?: readonly NoteRecord[];
    note_attachments?: readonly NoteAttachment[];
    daily_steps?: readonly DailyStepRecord[];
  }
): BackupPayload {
  return {
    app: BACKUP_APP_ID,
    version: BACKUP_SCHEMA_VERSION,
    exported_at: formatLocalIso(now),
    events: events.map((ev) => ({ ...ev })),
    event_overrides: (extras?.event_overrides ?? []).map((o) => ({ ...o })),
    alarms: (extras?.alarms ?? []).map((a) => ({ ...a })),
    notes: (extras?.notes ?? []).map(({ attachments: _att, ...rest }) => ({ ...rest })),
    note_attachments: (extras?.note_attachments ?? []).map((a) => ({ ...a })),
    daily_steps: (extras?.daily_steps ?? []).map((s) => ({ ...s })),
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
  return Number.isFinite(Date.parse(value));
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
    errors.push("設定欄位（settings）格式不正確，須為物件");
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
      errors.push("設定 font_size 無效（僅支援 standard／large／xlarge）");
    }
  }

  if (raw.week_start !== undefined) {
    if (raw.week_start === 0 || raw.week_start === 1) {
      out.week_start = raw.week_start;
    } else {
      errors.push("設定 week_start 無效（僅支援 0 或 1）");
    }
  }

  const boolKeys = ["show_yiji", "show_lunar", "show_terms", "muted", "reduce_motion"] as const;
  for (const key of boolKeys) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] === "boolean") {
        out[key] = raw[key];
      } else {
        errors.push(`設定 ${key} 須為布林值（true／false）`);
      }
    }
  }

  // 先檢查自訂全球搜尋地點
  let customLoc: WeatherCustomLocation | null = null;
  if (raw.weather_custom_location !== undefined && raw.weather_custom_location !== null) {
    if (isValidCustomLocation(raw.weather_custom_location)) {
      customLoc = raw.weather_custom_location;
      out.weather_custom_location = customLoc;
    } else {
      errors.push("設定 weather_custom_location 格式無效");
    }
  } else if (raw.weather_custom_location === null) {
    out.weather_custom_location = null;
  }

  if (raw.weather_city !== undefined) {
    const cityStr = raw.weather_city;
    const matchesCustom = Boolean(customLoc && cityStr === customLoc.name);
    if (typeof cityStr === "string" && (isValidWeatherCity(cityStr) || matchesCustom)) {
      out.weather_city = cityStr as WeatherCity;
    } else {
      errors.push("設定 weather_city 無效（不支援的天氣地點）");
    }
  }

  if (raw.default_reminder_minutes !== undefined) {
    const r = raw.default_reminder_minutes;
    if (r === null || (typeof r === "number" && ALLOWED_REMINDERS.includes(r))) {
      out.default_reminder_minutes = r as ReminderMinutes;
    } else {
      errors.push("設定 default_reminder_minutes 無效（僅支援 null／0／10／60／1440）");
    }
  }

  if (raw.step_goal !== undefined) {
    if (typeof raw.step_goal === "number" && Number.isFinite(raw.step_goal) && raw.step_goal >= 100 && raw.step_goal <= 200_000) {
      out.step_goal = Math.trunc(raw.step_goal);
    } else {
      errors.push("設定 step_goal 無效（須為 100 到 200,000 之間的數字）");
    }
  }

  if (raw.world_clocks !== undefined) {
    if (Array.isArray(raw.world_clocks) && raw.world_clocks.every((z) => typeof z === "string" && z.length > 0 && z.length <= 64)) {
      out.world_clocks = raw.world_clocks as string[];
    } else {
      errors.push("設定 world_clocks 格式無效");
    }
  }

  if (raw.home_layout !== undefined) {
    if (!Array.isArray(raw.home_layout) || raw.home_layout.length !== HOME_BLOCK_IDS.length) {
      errors.push(`設定 home_layout 無效（須為包含 ${HOME_BLOCK_IDS.length} 個區塊的陣列）`);
    } else {
      const seen = new Set<string>();
      const parsedLayout: HomeBlockConfig[] = [];
      let valid = true;
      for (const item of raw.home_layout) {
        if (!isPlainObject(item) || !isHomeBlockId(item.id) || typeof item.visible !== "boolean") {
          valid = false;
          errors.push("設定 home_layout 項目格式無效（須含合法 id 與布林 visible）");
          break;
        }
        if (seen.has(item.id)) {
          valid = false;
          errors.push("設定 home_layout 包含重複的區塊 id");
          break;
        }
        seen.add(item.id);
        parsedLayout.push({ id: item.id, visible: item.visible });
      }
      if (valid) {
        if (parsedLayout.every((item) => !item.visible)) {
          errors.push("設定 home_layout 至少需保留一個顯示中的區塊");
        } else {
          out.home_layout = parsedLayout;
        }
      }
    }
  }

  return out;
}

/**
 * 嚴格校驗匯入的備份 JSON 文字（同時相容 v1 與 v2；任一筆違規即整包拒絕）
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
      errors: [`備份檔案過大（上限 30 MB，目前約 ${(actualBytes / (1024 * 1024)).toFixed(1)} MB）`],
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
    errors.push(`備份來源不符（app 須為 "${BACKUP_APP_ID}"）`);
  }

  let version = 0;
  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version) || parsed.version < 1) {
    errors.push("備份版本號（version）不正確，須為正整數");
  } else if (parsed.version > BACKUP_SCHEMA_VERSION) {
    errors.push(
      `此備份版本（v${parsed.version}）高於目前支援版本（v${BACKUP_SCHEMA_VERSION}），請先更新 App`
    );
  } else {
    version = parsed.version;
  }

  let exportedAt = "";
  if (!isValidIsoTimestamp(parsed.exported_at)) {
    errors.push("匯出時間（exported_at）缺少或格式不正確");
  } else {
    exportedAt = parsed.exported_at;
    const exportedMs = Date.parse(exportedAt);
    if (exportedMs > nowMs + EXPORT_CLOCK_SKEW_MS) {
      errors.push(`匯出時間晚於目前裝置時間（${exportedAt}），已拒絕匯入以防偽造檔案`);
    }
  }

  // ---------- 校驗 events ----------
  const validatedEvents: CalendarEvent[] = [];
  if (!Array.isArray(parsed.events)) {
    errors.push("行程資料（events）必須為陣列");
  } else if (parsed.events.length > BACKUP_MAX_EVENTS) {
    errors.push(`行程筆數超過上限（最多 ${BACKUP_MAX_EVENTS} 筆，目前 ${parsed.events.length} 筆）`);
  } else {
    const seenIds = new Set<string>();
    for (let i = 0; i < parsed.events.length; i++) {
      const item = parsed.events[i];
      const prefix = `第 ${i + 1} 筆行程`;
      if (!isPlainObject(item)) {
        errors.push(`${prefix}：格式不正確，須為物件`);
        continue;
      }
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id || id.length > 120) {
        errors.push(`${prefix}：缺少合法識別碼（id）`);
      } else if (seenIds.has(id)) {
        errors.push(`${prefix}：識別碼（id）重複`);
      } else {
        seenIds.add(id);
      }

      const title = typeof item.title === "string" ? item.title.trim() : "";
      if (!title) errors.push(`${prefix}：標題不可空白`);
      else if (title.length > 200) errors.push(`${prefix}：標題超過 200 字上限`);

      const date = typeof item.date === "string" ? item.date : "";
      if (!isValidDateKey(date)) {
        errors.push(`${prefix}：日期無效（須為 1900–2100 合法 YYYY-MM-DD）`);
      }

      const allDay = item.all_day;
      if (allDay !== 0 && allDay !== 1) errors.push(`${prefix}：all_day 欄位須為 0 或 1`);

      const startTime = item.start_time;
      const endTime = item.end_time;
      if (allDay === 1) {
        if (startTime !== null && startTime !== undefined) {
          errors.push(`${prefix}：全天行程的 start_time 須為 null`);
        }
        if (endTime !== null && endTime !== undefined && (typeof endTime !== "string" || !TIME_RE.test(endTime))) {
          errors.push(`${prefix}：end_time 格式不正確（須為 HH:mm 或 null）`);
        }
      } else if (allDay === 0) {
        if (typeof startTime !== "string" || !TIME_RE.test(startTime)) {
          errors.push(`${prefix}：非全天行程的 start_time 須為合法 HH:mm`);
        }
        if (endTime !== null && endTime !== undefined) {
          if (typeof endTime !== "string" || !TIME_RE.test(endTime)) {
            errors.push(`${prefix}：end_time 格式不正確（須為 HH:mm 或 null）`);
          } else if (typeof startTime === "string" && TIME_RE.test(startTime) && endTime <= startTime) {
            errors.push(`${prefix}：結束時間（${endTime}）必須晚於開始時間（${startTime}）`);
          }
        }
      }

      const reminder = item.reminder_minutes;
      if (reminder !== null && (typeof reminder !== "number" || !ALLOWED_REMINDERS.includes(reminder))) {
        errors.push(`${prefix}：reminder_minutes 無效（僅支援 null／0／10／60／1440）`);
      }

      const category = item.category;
      if (typeof category !== "string" || !ALLOWED_CATEGORIES.includes(category as EventCategory)) {
        errors.push(`${prefix}：分類（category）無效（僅支援 family／health／work／other）`);
      }

      if (typeof item.note !== "string") errors.push(`${prefix}：備註（note）須為字串`);
      else if (item.note.length > 2000) errors.push(`${prefix}：備註超過 2000 字上限`);

      if (item.done !== 0 && item.done !== 1) errors.push(`${prefix}：done 欄位須為 0 或 1`);
      if (item.recurrence !== undefined && item.recurrence !== null && typeof item.recurrence !== "string") {
        errors.push(`${prefix}：recurrence 欄位須為 null 或字串`);
      }
      if (!isValidIsoTimestamp(item.created_at)) errors.push(`${prefix}：created_at 時間格式不正確`);
      if (!isValidIsoTimestamp(item.updated_at)) errors.push(`${prefix}：updated_at 時間格式不正確`);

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

  // ---------- 校驗 v2 選填表 ----------
  let validatedOverrides: EventOverride[] | undefined;
  if (parsed.event_overrides !== undefined) {
    if (!Array.isArray(parsed.event_overrides)) {
      errors.push("循環覆寫資料（event_overrides）須為陣列");
    } else {
      validatedOverrides = [];
      for (const item of parsed.event_overrides) {
        if (!isPlainObject(item) || typeof item.event_id !== "string" || !isValidDateKey(String(item.occurrence_date ?? "")) || !ALLOWED_OVERRIDE_STATUS.includes(item.status as EventOverrideStatus)) {
          errors.push("循環覆寫資料項目格式無效");
          break;
        }
        validatedOverrides.push({
          event_id: item.event_id,
          occurrence_date: item.occurrence_date as string,
          status: item.status as EventOverrideStatus,
          title: typeof item.title === "string" ? item.title : null,
          start_time: typeof item.start_time === "string" ? item.start_time : null,
          end_time: typeof item.end_time === "string" ? item.end_time : null,
          all_day: item.all_day === 0 || item.all_day === 1 ? item.all_day : null,
          reminder_minutes:
            item.reminder_minutes === undefined
              ? undefined
              : item.reminder_minutes === null || (typeof item.reminder_minutes === "number" && ALLOWED_REMINDERS.includes(item.reminder_minutes))
                ? (item.reminder_minutes as ReminderMinutes)
                : undefined,
          category:
            typeof item.category === "string" && ALLOWED_CATEGORIES.includes(item.category as EventCategory)
              ? (item.category as EventCategory)
              : null,
          note: typeof item.note === "string" ? item.note : null,
          updated_at: isValidIsoTimestamp(item.updated_at) ? item.updated_at : new Date().toISOString(),
        });
      }
    }
  }

  let validatedAlarms: AlarmRecord[] | undefined;
  if (parsed.alarms !== undefined) {
    if (!Array.isArray(parsed.alarms)) {
      errors.push("鬧鐘資料（alarms）須為陣列");
    } else if (parsed.alarms.length > BACKUP_MAX_ALARMS) {
      errors.push(`鬧鐘筆數超過上限（最多 ${BACKUP_MAX_ALARMS} 筆）`);
    } else {
      validatedAlarms = [];
      for (const item of parsed.alarms) {
        if (
          !isPlainObject(item) ||
          typeof item.id !== "string" ||
          typeof item.hour !== "number" || item.hour < 0 || item.hour > 23 ||
          typeof item.minute !== "number" || item.minute < 0 || item.minute > 59
        ) {
          errors.push("鬧鐘資料項目格式無效");
          break;
        }
        validatedAlarms.push({
          id: item.id,
          label: typeof item.label === "string" ? item.label : "鬧鐘",
          hour: Math.trunc(item.hour),
          minute: Math.trunc(item.minute),
          days_of_week: typeof item.days_of_week === "string" ? item.days_of_week : "[]",
          enabled: item.enabled === 1 ? 1 : 0,
          snooze_minutes: typeof item.snooze_minutes === "number" ? Math.max(1, Math.min(60, Math.trunc(item.snooze_minutes))) : 10,
          sound_mode: ALLOWED_ALARM_SOUNDS.includes(item.sound_mode as AlarmSoundMode)
            ? (item.sound_mode as AlarmSoundMode)
            : "default",
          template_type: ALLOWED_ALARM_TEMPLATES.includes(item.template_type as AlarmTemplateType)
            ? (item.template_type as AlarmTemplateType)
            : "general",
          created_at: isValidIsoTimestamp(item.created_at) ? item.created_at : new Date().toISOString(),
          updated_at: isValidIsoTimestamp(item.updated_at) ? item.updated_at : new Date().toISOString(),
        });
      }
    }
  }

  let validatedNotes: Omit<NoteRecord, "attachments">[] | undefined;
  const noteIdSet = new Set<string>();
  if (parsed.notes !== undefined) {
    if (!Array.isArray(parsed.notes)) {
      errors.push("記事資料（notes）須為陣列");
    } else if (parsed.notes.length > BACKUP_MAX_NOTES) {
      errors.push(`記事筆數超過上限（最多 ${BACKUP_MAX_NOTES} 筆）`);
    } else {
      validatedNotes = [];
      for (const item of parsed.notes) {
        if (!isPlainObject(item) || typeof item.id !== "string" || !item.id.trim()) {
          errors.push("記事資料項目格式無效");
          break;
        }
        noteIdSet.add(item.id);
        validatedNotes.push({
          id: item.id,
          title: typeof item.title === "string" ? item.title : "",
          content: typeof item.content === "string" ? item.content : "",
          mode: ALLOWED_NOTE_MODES.includes(item.mode as NoteMode) ? (item.mode as NoteMode) : "text",
          checklist_json: typeof item.checklist_json === "string" ? item.checklist_json : "[]",
          color: ALLOWED_NOTE_COLORS.includes(item.color as NoteColor) ? (item.color as NoteColor) : "cream",
          pinned: item.pinned === 1 ? 1 : 0,
          created_at: isValidIsoTimestamp(item.created_at) ? item.created_at : new Date().toISOString(),
          updated_at: isValidIsoTimestamp(item.updated_at) ? item.updated_at : new Date().toISOString(),
        });
      }
    }
  }

  let validatedAttachments: NoteAttachment[] | undefined;
  if (parsed.note_attachments !== undefined) {
    if (!Array.isArray(parsed.note_attachments)) {
      errors.push("記事附件資料（note_attachments）須為陣列");
    } else {
      validatedAttachments = [];
      const countByNote = new Map<string, number>();
      for (const item of parsed.note_attachments) {
        if (
          !isPlainObject(item) ||
          typeof item.id !== "string" ||
          typeof item.note_id !== "string" ||
          typeof item.data_url !== "string" ||
          !item.data_url.startsWith("data:image/")
        ) {
          errors.push("記事圖片附件格式無效");
          break;
        }
        if (item.data_url.length > BACKUP_MAX_ATTACHMENT_URL_CHARS) {
          errors.push("單張記事圖片附件超過大小上限（約 2 MB）");
          break;
        }
        if (validatedNotes !== undefined && !noteIdSet.has(item.note_id)) {
          errors.push("記事圖片附件參照到不存在的記事（note_id 無效）");
          break;
        }
        const nextCnt = (countByNote.get(item.note_id) ?? 0) + 1;
        if (nextCnt > BACKUP_MAX_ATTACHMENTS_PER_NOTE) {
          errors.push(`單則記事圖片附件超過上限（最多 ${BACKUP_MAX_ATTACHMENTS_PER_NOTE} 張）`);
          break;
        }
        countByNote.set(item.note_id, nextCnt);
        validatedAttachments.push({
          id: item.id,
          note_id: item.note_id,
          mime: typeof item.mime === "string" ? item.mime : "image/jpeg",
          data_url: item.data_url,
          width: typeof item.width === "number" ? Math.max(0, Math.trunc(item.width)) : 0,
          height: typeof item.height === "number" ? Math.max(0, Math.trunc(item.height)) : 0,
          created_at: isValidIsoTimestamp(item.created_at) ? item.created_at : new Date().toISOString(),
        });
      }
    }
  }

  let validatedSteps: DailyStepRecord[] | undefined;
  if (parsed.daily_steps !== undefined) {
    if (!Array.isArray(parsed.daily_steps)) {
      errors.push("計步資料（daily_steps）須為陣列");
    } else if (parsed.daily_steps.length > BACKUP_MAX_DAILY_STEPS) {
      errors.push(`計步紀錄筆數超過上限（最多 ${BACKUP_MAX_DAILY_STEPS} 筆）`);
    } else {
      validatedSteps = [];
      for (const item of parsed.daily_steps) {
        if (
          !isPlainObject(item) ||
          !isValidDateKey(String(item.date ?? "")) ||
          typeof item.steps !== "number" ||
          !Number.isFinite(item.steps) ||
          item.steps < 0
        ) {
          errors.push("計步資料項目格式無效");
          break;
        }
        validatedSteps.push({
          date: item.date as string,
          steps: Math.trunc(item.steps),
          goal: typeof item.goal === "number" && item.goal >= 100 ? Math.trunc(item.goal) : 6000,
          updated_at: isValidIsoTimestamp(item.updated_at) ? item.updated_at : new Date().toISOString(),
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
      version,
      exportedAt,
      events: validatedEvents,
      ...(validatedOverrides !== undefined ? { event_overrides: validatedOverrides } : {}),
      ...(validatedAlarms !== undefined ? { alarms: validatedAlarms } : {}),
      ...(validatedNotes !== undefined ? { notes: validatedNotes } : {}),
      ...(validatedAttachments !== undefined ? { note_attachments: validatedAttachments } : {}),
      ...(validatedSteps !== undefined ? { daily_steps: validatedSteps } : {}),
      settings,
    },
  };
}
