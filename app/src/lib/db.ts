// SQLite 資料存取層（唯一寫入入口，v0.8.0 Schema v2）
// 在 Tauri 環境使用 @tauri-apps/plugin-sql（WAL 模式、user_version 遷移）；
// 在純網頁／PWA 預覽環境自動退回 localStorage 實作相同非同步介面。

import Database from "@tauri-apps/plugin-sql";
import type {
  AlarmRecord,
  AlarmSoundMode,
  AlarmTemplateType,
  AppSettings,
  CalendarEvent,
  CalendarEventInstance,
  DailyStepRecord,
  DayEventCount,
  EventCategory,
  EventOverride,
  EventOverrideStatus,
  HolidayRecord,
  HolidayType,
  NoteAttachment,
  NoteColor,
  NoteMode,
  NoteRecord,
  ReminderMinutes,
  WeatherCity,
} from "../types";
import { DEFAULT_SETTINGS, SQLITE_DB_NAME } from "./constants";
import { generateEventId, type EventFormInput } from "./events";
import { getBundledHolidays } from "./holidays";
import { dedupeImportedEvents } from "./ics";
import { normalizeHomeLayout } from "./layout";
import {
  expandEventOccurrences,
  overrideKey,
  serializeRecurrence,
  sortEventInstances,
} from "./recurrence";
import type { CachedWeather, WeatherPayload } from "./weather";

/** 判斷目前是否執行於 Tauri 原生容器環境 */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

/** 目前 SQLite Schema 版本（v2 新增循環覆寫、鬧鐘、記事本與附件、每日計步） */
const SCHEMA_VERSION = 2;

/** Web/PWA 預覽模式使用的 localStorage 命名空間前綴 */
const LS_SETTINGS_KEY = "xiaolihua_v1_settings";
const LS_EVENTS_KEY = "xiaolihua_v1_events";
const LS_OVERRIDES_KEY = "xiaolihua_v2_event_overrides";
const LS_ALARMS_KEY = "xiaolihua_v2_alarms";
const LS_NOTES_KEY = "xiaolihua_v2_notes";
const LS_NOTE_ATTACHMENTS_KEY = "xiaolihua_v2_note_attachments";
const LS_DAILY_STEPS_KEY = "xiaolihua_v2_daily_steps";
const LS_HOLIDAYS_KEY = "xiaolihua_v1_holidays";
const LS_WEATHER_CACHE_KEY = "xiaolihua_v1_weather_cache";

let sqliteDb: Database | null = null;
let initPromise: Promise<void> | null = null;

/** 執行 Schema 遷移（完全保留既有 v1 使用者資料） */
async function runMigrations(db: Database): Promise<void> {
  await db.execute("PRAGMA journal_mode = WAL;");
  await db.execute("PRAGMA foreign_keys = ON;");

  const versionRows = await db.select<{ user_version: number }[]>("PRAGMA user_version;");
  const currentVersion = versionRows[0]?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS events (
        id               TEXT PRIMARY KEY,
        title            TEXT NOT NULL,
        date             TEXT NOT NULL,
        start_time       TEXT,
        end_time         TEXT,
        all_day          INTEGER NOT NULL DEFAULT 0,
        reminder_minutes INTEGER,
        category         TEXT NOT NULL DEFAULT 'other',
        note             TEXT NOT NULL DEFAULT '',
        done             INTEGER NOT NULL DEFAULT 0,
        recurrence       TEXT,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL
      );
    `);
    await db.execute("CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);");
    await db.execute(`
      CREATE TABLE IF NOT EXISTS settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    await db.execute(`
      CREATE TABLE IF NOT EXISTS holidays (
        date       TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        type       TEXT NOT NULL,
        is_holiday INTEGER NOT NULL DEFAULT 1
      );
    `);
    await db.execute(`
      CREATE TABLE IF NOT EXISTS weather_cache (
        city       TEXT PRIMARY KEY,
        payload    TEXT NOT NULL,
        fetched_at TEXT NOT NULL
      );
    `);
  }

  if (currentVersion < 2) {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS event_overrides (
        event_id         TEXT NOT NULL,
        occurrence_date  TEXT NOT NULL,
        status           TEXT NOT NULL DEFAULT 'normal',
        title            TEXT,
        start_time       TEXT,
        end_time         TEXT,
        all_day          INTEGER,
        reminder_minutes INTEGER,
        category         TEXT,
        note             TEXT,
        updated_at       TEXT NOT NULL,
        PRIMARY KEY (event_id, occurrence_date),
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      );
    `);
    await db.execute(
      "CREATE INDEX IF NOT EXISTS idx_event_overrides_date ON event_overrides(occurrence_date);"
    );

    await db.execute(`
      CREATE TABLE IF NOT EXISTS alarms (
        id             TEXT PRIMARY KEY,
        label          TEXT NOT NULL,
        hour           INTEGER NOT NULL,
        minute         INTEGER NOT NULL,
        days_of_week   TEXT NOT NULL DEFAULT '[]',
        enabled        INTEGER NOT NULL DEFAULT 1,
        snooze_minutes INTEGER NOT NULL DEFAULT 10,
        sound_mode     TEXT NOT NULL DEFAULT 'default',
        template_type  TEXT NOT NULL DEFAULT 'general',
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS notes (
        id             TEXT PRIMARY KEY,
        title          TEXT NOT NULL DEFAULT '',
        content        TEXT NOT NULL DEFAULT '',
        mode           TEXT NOT NULL DEFAULT 'text',
        checklist_json TEXT NOT NULL DEFAULT '[]',
        color          TEXT NOT NULL DEFAULT 'cream',
        pinned         INTEGER NOT NULL DEFAULT 0,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
    `);
    await db.execute(
      "CREATE INDEX IF NOT EXISTS idx_notes_pinned_updated ON notes(pinned DESC, updated_at DESC);"
    );

    await db.execute(`
      CREATE TABLE IF NOT EXISTS note_attachments (
        id         TEXT PRIMARY KEY,
        note_id    TEXT NOT NULL,
        mime       TEXT NOT NULL,
        data_url   TEXT NOT NULL,
        width      INTEGER NOT NULL DEFAULT 0,
        height     INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
      );
    `);
    await db.execute(
      "CREATE INDEX IF NOT EXISTS idx_note_attachments_note_id ON note_attachments(note_id);"
    );

    await db.execute(`
      CREATE TABLE IF NOT EXISTS daily_steps (
        date       TEXT PRIMARY KEY,
        steps      INTEGER NOT NULL DEFAULT 0,
        goal       INTEGER NOT NULL DEFAULT 6000,
        updated_at TEXT NOT NULL
      );
    `);

    await db.execute(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  }
}

/** 寫入預設設定（僅補齊缺少的鍵值，不覆蓋使用者設定） */
async function seedDefaultSettings(db: Database): Promise<void> {
  const entries = Object.entries(DEFAULT_SETTINGS) as [
    keyof AppSettings,
    AppSettings[keyof AppSettings],
  ][];
  for (const [key, value] of entries) {
    await db.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?);", [
      key,
      JSON.stringify(value),
    ]);
  }
}

/** 假日內建種子版本號 */
const HOLIDAYS_SEED_VERSION = 2;
const HOLIDAYS_SEED_KEY = "_holidays_seed_version";

/** 匯入／更新內建年度假日表 */
async function seedBundledHolidays(db: Database): Promise<void> {
  const versionRows = await db.select<{ value: string }[]>(
    "SELECT value FROM settings WHERE key = ? LIMIT 1;",
    [HOLIDAYS_SEED_KEY]
  );
  const currentSeedVer = versionRows[0] ? Number(JSON.parse(versionRows[0].value)) : 0;
  const bundled = getBundledHolidays();

  if (currentSeedVer < HOLIDAYS_SEED_VERSION) {
    await db.execute("DELETE FROM holidays WHERE date >= '2026-01-01' AND date <= '2027-12-31';");
    for (const h of bundled) {
      await db.execute(
        "INSERT OR REPLACE INTO holidays (date, name, type, is_holiday) VALUES (?, ?, ?, ?);",
        [h.date, h.name, h.type, h.is_holiday]
      );
    }
    await db.execute(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
      [HOLIDAYS_SEED_KEY, JSON.stringify(HOLIDAYS_SEED_VERSION)]
    );
    return;
  }

  for (const h of bundled) {
    await db.execute(
      "INSERT OR IGNORE INTO holidays (date, name, type, is_holiday) VALUES (?, ?, ?, ?);",
      [h.date, h.name, h.type, h.is_holiday]
    );
  }
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 預覽模式儲存空間受限時靜默忽略
  }
}

/** 初始化資料庫（幂等設計，可重複呼叫） */
export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      if (isTauriRuntime()) {
        const db = await Database.load(SQLITE_DB_NAME);
        await runMigrations(db);
        await seedDefaultSettings(db);
        await seedBundledHolidays(db);
        sqliteDb = db;
      } else {
        const savedSettings = readLocalJson<Partial<AppSettings>>(LS_SETTINGS_KEY, {});
        writeLocalJson<AppSettings>(LS_SETTINGS_KEY, { ...DEFAULT_SETTINGS, ...savedSettings });

        const savedHolidays = readLocalJson<HolidayRecord[] | null>(LS_HOLIDAYS_KEY, null);
        const lsSeedVer = Number(window.localStorage.getItem(HOLIDAYS_SEED_KEY) ?? "0");
        if (!savedHolidays || savedHolidays.length === 0 || lsSeedVer < HOLIDAYS_SEED_VERSION) {
          writeLocalJson<HolidayRecord[]>(LS_HOLIDAYS_KEY, getBundledHolidays());
          try {
            window.localStorage.setItem(HOLIDAYS_SEED_KEY, String(HOLIDAYS_SEED_VERSION));
          } catch {
            // 忽略
          }
        }

        if (!readLocalJson<CalendarEvent[] | null>(LS_EVENTS_KEY, null)) {
          writeLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
        }
        if (!readLocalJson<EventOverride[] | null>(LS_OVERRIDES_KEY, null)) {
          writeLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, []);
        }
        if (!readLocalJson<AlarmRecord[] | null>(LS_ALARMS_KEY, null)) {
          writeLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, []);
        }
        if (!readLocalJson<NoteRecord[] | null>(LS_NOTES_KEY, null)) {
          writeLocalJson<NoteRecord[]>(LS_NOTES_KEY, []);
        }
        if (!readLocalJson<NoteAttachment[] | null>(LS_NOTE_ATTACHMENTS_KEY, null)) {
          writeLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, []);
        }
        if (!readLocalJson<DailyStepRecord[] | null>(LS_DAILY_STEPS_KEY, null)) {
          writeLocalJson<DailyStepRecord[]>(LS_DAILY_STEPS_KEY, []);
        }
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

/** 將 WAL 變更刷回主資料庫檔，確保原生 Kotlin 端唯讀開啟時能即時看到最新資料 */
export async function checkpointWal(): Promise<void> {
  await initDatabase();
  if (!sqliteDb) return;
  try {
    await sqliteDb.execute("PRAGMA wal_checkpoint(PASSIVE);");
  } catch {
    // 若非 WAL 或忙碌中不阻擋主流程
  }
}

// =====================================================================
// 設定與假日
// =====================================================================

/** 讀取全部設定（合併預設值確保新型別欄位完整） */
export async function getSettings(): Promise<AppSettings> {
  await initDatabase();
  if (sqliteDb) {
    const rows = await sqliteDb.select<{ key: string; value: string }[]>(
      "SELECT key, value FROM settings;"
    );
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      try {
        merged[row.key] = JSON.parse(row.value);
      } catch {
        // 單筆 JSON 損壞時保留預設值
      }
    }
    merged.home_layout = normalizeHomeLayout(merged.home_layout);
    if (!Array.isArray(merged.world_clocks)) {
      merged.world_clocks = [...DEFAULT_SETTINGS.world_clocks];
    }
    if (typeof merged.step_goal !== "number" || !Number.isFinite(merged.step_goal) || merged.step_goal < 100) {
      merged.step_goal = DEFAULT_SETTINGS.step_goal;
    }
    return merged as unknown as AppSettings;
  }
  const saved = readLocalJson<Partial<AppSettings>>(LS_SETTINGS_KEY, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    home_layout: normalizeHomeLayout(saved.home_layout),
    world_clocks: Array.isArray(saved.world_clocks)
      ? saved.world_clocks
      : [...DEFAULT_SETTINGS.world_clocks],
    step_goal:
      typeof saved.step_goal === "number" && saved.step_goal >= 100
        ? saved.step_goal
        : DEFAULT_SETTINGS.step_goal,
  };
}

/** 更新單筆設定值 */
export async function updateSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K]
): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    await sqliteDb.execute(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
      [key, JSON.stringify(value)]
    );
    await checkpointWal();
    return;
  }
  const current = readLocalJson<AppSettings>(LS_SETTINGS_KEY, { ...DEFAULT_SETTINGS });
  current[key] = value;
  writeLocalJson(LS_SETTINGS_KEY, current);
}

/** 讀取所有假日資料為 Map（以 YYYY-MM-DD 為鍵） */
export async function getHolidayMap(): Promise<Map<string, HolidayRecord>> {
  await initDatabase();
  const map = new Map<string, HolidayRecord>();
  if (sqliteDb) {
    const rows = await sqliteDb.select<
      { date: string; name: string; type: string; is_holiday: number }[]
    >("SELECT date, name, type, is_holiday FROM holidays;");
    for (const r of rows) {
      map.set(r.date, {
        date: r.date,
        name: r.name,
        type: r.type as HolidayType,
        is_holiday: r.is_holiday,
      });
    }
    return map;
  }
  const rows = readLocalJson<HolidayRecord[]>(LS_HOLIDAYS_KEY, getBundledHolidays());
  for (const r of rows) {
    map.set(r.date, r);
  }
  return map;
}

// =====================================================================
// 行程與循環覆寫（events / event_overrides）
// =====================================================================

/** 讀取資料庫中的 SQLite override 行並轉為 EventOverride（區分 null 與 undefined） */
function mapOverrideRow(row: {
  event_id: string;
  occurrence_date: string;
  status: string;
  title: string | null;
  start_time: string | null;
  end_time: string | null;
  all_day: number | null;
  reminder_minutes: number | null;
  category: string | null;
  note: string | null;
  updated_at: string;
}): EventOverride {
  const hasReminderOverride = row.reminder_minutes !== null && row.reminder_minutes !== undefined;
  return {
    event_id: row.event_id,
    occurrence_date: row.occurrence_date,
    status: row.status as EventOverrideStatus,
    title: row.title,
    start_time: row.start_time,
    end_time: row.end_time,
    all_day: row.all_day,
    // 以 -1 代表明確覆寫為「不提醒（null）」，SQL NULL 代表未覆寫（沿用主行程）
    reminder_minutes: hasReminderOverride
      ? row.reminder_minutes === -1
        ? null
        : (row.reminder_minutes as ReminderMinutes)
      : undefined,
    category: row.category as EventCategory | null,
    note: row.note,
    updated_at: row.updated_at,
  };
}

/** 查詢指定日期區間內的所有覆寫紀錄並建立 Map */
async function getOverridesMapByRange(
  startDate: string,
  endDate: string
): Promise<Map<string, EventOverride>> {
  const map = new Map<string, EventOverride>();
  if (sqliteDb) {
    const rows = await sqliteDb.select<Parameters<typeof mapOverrideRow>[0][]>(
      `SELECT event_id, occurrence_date, status, title, start_time, end_time, all_day,
              reminder_minutes, category, note, updated_at
       FROM event_overrides
       WHERE occurrence_date BETWEEN ? AND ?;`,
      [startDate, endDate]
    );
    for (const r of rows) {
      const ov = mapOverrideRow(r);
      map.set(overrideKey(ov.event_id, ov.occurrence_date), ov);
    }
    return map;
  }
  const all = readLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, []);
  for (const ov of all) {
    if (ov.occurrence_date >= startDate && ov.occurrence_date <= endDate) {
      map.set(overrideKey(ov.event_id, ov.occurrence_date), ov);
    }
  }
  return map;
}

/** 查詢區間內可能影響的所有主行程（單次落於區間內，或任何循環起始日 <= rangeEnd） */
async function getCandidateEventsForRange(
  startDate: string,
  endDate: string
): Promise<CalendarEvent[]> {
  if (sqliteDb) {
    return sqliteDb.select<CalendarEvent[]>(
      `SELECT id, title, date, start_time, end_time, all_day, reminder_minutes,
              category, note, done, recurrence, created_at, updated_at
       FROM events
       WHERE (recurrence IS NULL AND date BETWEEN ? AND ?)
          OR (recurrence IS NOT NULL AND date <= ?);`,
      [startDate, endDate, endDate]
    );
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  return all.filter(
    (ev) =>
      (!ev.recurrence && ev.date >= startDate && ev.date <= endDate) ||
      (Boolean(ev.recurrence) && ev.date <= endDate)
  );
}

/** 查詢日期區間內的每日行程數與是否全數完成（已展開循環與套用覆寫） */
export async function getEventCountsByRange(
  startDate: string,
  endDate: string
): Promise<Map<string, DayEventCount>> {
  await initDatabase();
  const [candidates, overridesMap] = await Promise.all([
    getCandidateEventsForRange(startDate, endDate),
    getOverridesMapByRange(startDate, endDate),
  ]);

  const acc = new Map<string, { total: number; done: number }>();
  for (const ev of candidates) {
    const instances = expandEventOccurrences(ev, startDate, endDate, overridesMap);
    for (const inst of instances) {
      const prev = acc.get(inst.date) ?? { total: 0, done: 0 };
      prev.total += 1;
      if (inst.done === 1) prev.done += 1;
      acc.set(inst.date, prev);
    }
  }

  const map = new Map<string, DayEventCount>();
  for (const [date, v] of acc) {
    map.set(date, { total: v.total, allDone: v.total > 0 && v.done === v.total });
  }
  return map;
}

/** 查詢單日展開後的行程列表（支援單次與循環行程＋單日覆寫） */
export async function getEventsByDate(dateKey: string): Promise<CalendarEventInstance[]> {
  await initDatabase();
  const [candidates, overridesMap] = await Promise.all([
    getCandidateEventsForRange(dateKey, dateKey),
    getOverridesMapByRange(dateKey, dateKey),
  ]);

  const instances: CalendarEventInstance[] = [];
  for (const ev of candidates) {
    instances.push(...expandEventOccurrences(ev, dateKey, dateKey, overridesMap));
  }
  return sortEventInstances(instances);
}

/** 依 ID 讀取原始主筆行程（編輯整個循環系列時使用） */
export async function getEventById(id: string): Promise<CalendarEvent | null> {
  await initDatabase();
  if (sqliteDb) {
    const rows = await sqliteDb.select<CalendarEvent[]>(
      `SELECT id, title, date, start_time, end_time, all_day, reminder_minutes,
              category, note, done, recurrence, created_at, updated_at
       FROM events WHERE id = ? LIMIT 1;`,
      [id]
    );
    return rows[0] ?? null;
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  return all.find((ev) => ev.id === id) ?? null;
}

/** 新增一筆 M5 Spike 測試行程至 events 表並刷寫 WAL */
export async function insertSpikeTestEvent(
  dateKey: string,
  title = "小狸花小工具測試行程"
): Promise<CalendarEvent> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const event: CalendarEvent = {
    id: `spike-${Date.now()}`,
    title,
    date: dateKey,
    start_time: "09:30",
    end_time: "10:30",
    all_day: 0,
    reminder_minutes: null,
    category: "other",
    note: "M5 Widget SQLite 前置驗證測試資料",
    done: 0,
    recurrence: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  if (sqliteDb) {
    await insertEventRow(sqliteDb, event);
    await checkpointWal();
    return event;
  }

  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  all.push(event);
  writeLocalJson(LS_EVENTS_KEY, all);
  return event;
}

/** 刪除所有 M5 Spike 測試行程（id 以 spike- 開頭），回傳刪除筆數 */
export async function deleteSpikeTestEvents(): Promise<number> {
  await initDatabase();
  if (sqliteDb) {
    const res = await sqliteDb.execute("DELETE FROM events WHERE id LIKE 'spike-%';");
    await checkpointWal();
    return res.rowsAffected ?? 0;
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  const remaining = all.filter((ev) => !ev.id.startsWith("spike-"));
  const removed = all.length - remaining.length;
  writeLocalJson(LS_EVENTS_KEY, remaining);
  return removed;
}

/** 新增一筆正式行程至 events 表（支援國曆循環規則） */
export async function createEvent(input: EventFormInput): Promise<CalendarEvent> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const event: CalendarEvent = {
    id: generateEventId(),
    title: input.title.trim(),
    date: input.date,
    start_time: input.all_day ? null : input.start_time,
    end_time: input.all_day || !input.end_time ? null : input.end_time,
    all_day: input.all_day ? 1 : 0,
    reminder_minutes: input.reminder_minutes,
    category: input.category,
    note: input.note.trim(),
    done: 0,
    recurrence: input.recurrence ? serializeRecurrence(input.recurrence) : null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  if (sqliteDb) {
    await insertEventRow(sqliteDb, event);
    await checkpointWal();
    return event;
  }

  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  all.push(event);
  writeLocalJson(LS_EVENTS_KEY, all);
  return event;
}

/** 更新既有行程內容（包含可更新循環規則） */
export async function updateEvent(id: string, input: EventFormInput): Promise<CalendarEvent> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const normalized = {
    title: input.title.trim(),
    date: input.date,
    start_time: input.all_day ? null : input.start_time,
    end_time: input.all_day || !input.end_time ? null : input.end_time,
    all_day: input.all_day ? 1 : 0,
    reminder_minutes: input.reminder_minutes,
    category: input.category,
    note: input.note.trim(),
    recurrence: input.recurrence !== undefined ? serializeRecurrence(input.recurrence) : undefined,
  };

  if (sqliteDb) {
    if (normalized.recurrence !== undefined) {
      await sqliteDb.execute(
        `UPDATE events
         SET title = ?, date = ?, start_time = ?, end_time = ?, all_day = ?,
             reminder_minutes = ?, category = ?, note = ?, recurrence = ?, updated_at = ?
         WHERE id = ?;`,
        [
          normalized.title,
          normalized.date,
          normalized.start_time,
          normalized.end_time,
          normalized.all_day,
          normalized.reminder_minutes,
          normalized.category,
          normalized.note,
          normalized.recurrence,
          nowIso,
          id,
        ]
      );
    } else {
      await sqliteDb.execute(
        `UPDATE events
         SET title = ?, date = ?, start_time = ?, end_time = ?, all_day = ?,
             reminder_minutes = ?, category = ?, note = ?, updated_at = ?
         WHERE id = ?;`,
        [
          normalized.title,
          normalized.date,
          normalized.start_time,
          normalized.end_time,
          normalized.all_day,
          normalized.reminder_minutes,
          normalized.category,
          normalized.note,
          nowIso,
          id,
        ]
      );
    }
    await checkpointWal();
    const rows = await sqliteDb.select<CalendarEvent[]>(
      `SELECT id, title, date, start_time, end_time, all_day, reminder_minutes,
              category, note, done, recurrence, created_at, updated_at
       FROM events WHERE id = ? LIMIT 1;`,
      [id]
    );
    if (!rows[0]) throw new Error("找不到要更新的行程");
    return rows[0];
  }

  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  const idx = all.findIndex((ev) => ev.id === id);
  if (idx < 0) throw new Error("找不到要更新的行程");
  const updated: CalendarEvent = {
    ...all[idx],
    title: normalized.title,
    date: normalized.date,
    start_time: normalized.start_time,
    end_time: normalized.end_time,
    all_day: normalized.all_day,
    reminder_minutes: normalized.reminder_minutes,
    category: normalized.category,
    note: normalized.note,
    recurrence: normalized.recurrence !== undefined ? normalized.recurrence : all[idx].recurrence,
    updated_at: nowIso,
  };
  all[idx] = updated;
  writeLocalJson(LS_EVENTS_KEY, all);
  return updated;
}

/** 僅更新主行程的 recurrence JSON 字串（供「這一天及之後」截斷使用） */
export async function updateEventRecurrenceRaw(
  id: string,
  recurrenceRaw: string | null
): Promise<void> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  if (sqliteDb) {
    await sqliteDb.execute("UPDATE events SET recurrence = ?, updated_at = ? WHERE id = ?;", [
      recurrenceRaw,
      nowIso,
      id,
    ]);
    await checkpointWal();
    return;
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  const idx = all.findIndex((ev) => ev.id === id);
  if (idx >= 0) {
    all[idx] = { ...all[idx], recurrence: recurrenceRaw, updated_at: nowIso };
    writeLocalJson(LS_EVENTS_KEY, all);
  }
}

/** 切換單次行程完成狀態 */
export async function toggleEventDone(id: string, done: boolean): Promise<void> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const doneInt = done ? 1 : 0;

  if (sqliteDb) {
    await sqliteDb.execute("UPDATE events SET done = ?, updated_at = ? WHERE id = ?;", [
      doneInt,
      nowIso,
      id,
    ]);
    await checkpointWal();
    return;
  }

  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  const idx = all.findIndex((ev) => ev.id === id);
  if (idx >= 0) {
    all[idx] = { ...all[idx], done: doneInt, updated_at: nowIso };
    writeLocalJson(LS_EVENTS_KEY, all);
  }
}

/** 新增或更新循環行程單日覆寫（含單日完成、單日略過、單日改內容） */
export async function upsertEventOverride(
  eventId: string,
  occurrenceDate: string,
  patch: Partial<Omit<EventOverride, "event_id" | "occurrence_date" | "updated_at">>
): Promise<EventOverride> {
  await initDatabase();
  const nowIso = new Date().toISOString();

  if (sqliteDb) {
    const existingRows = await sqliteDb.select<Parameters<typeof mapOverrideRow>[0][]>(
      `SELECT event_id, occurrence_date, status, title, start_time, end_time, all_day,
              reminder_minutes, category, note, updated_at
       FROM event_overrides
       WHERE event_id = ? AND occurrence_date = ? LIMIT 1;`,
      [eventId, occurrenceDate]
    );
    const prev = existingRows[0] ? mapOverrideRow(existingRows[0]) : null;
    const merged: EventOverride = {
      event_id: eventId,
      occurrence_date: occurrenceDate,
      status: patch.status ?? prev?.status ?? "normal",
      title: patch.title !== undefined ? patch.title : (prev?.title ?? null),
      start_time: patch.start_time !== undefined ? patch.start_time : (prev?.start_time ?? null),
      end_time: patch.end_time !== undefined ? patch.end_time : (prev?.end_time ?? null),
      all_day: patch.all_day !== undefined ? patch.all_day : (prev?.all_day ?? null),
      reminder_minutes:
        patch.reminder_minutes !== undefined ? patch.reminder_minutes : prev?.reminder_minutes,
      category: patch.category !== undefined ? patch.category : (prev?.category ?? null),
      note: patch.note !== undefined ? patch.note : (prev?.note ?? null),
      updated_at: nowIso,
    };
    const dbReminder =
      merged.reminder_minutes === undefined
        ? null
        : merged.reminder_minutes === null
          ? -1
          : merged.reminder_minutes;

    await sqliteDb.execute(
      `INSERT INTO event_overrides (
         event_id, occurrence_date, status, title, start_time, end_time, all_day,
         reminder_minutes, category, note, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(event_id, occurrence_date) DO UPDATE SET
         status = excluded.status,
         title = excluded.title,
         start_time = excluded.start_time,
         end_time = excluded.end_time,
         all_day = excluded.all_day,
         reminder_minutes = excluded.reminder_minutes,
         category = excluded.category,
         note = excluded.note,
         updated_at = excluded.updated_at;`,
      [
        merged.event_id,
        merged.occurrence_date,
        merged.status,
        merged.title,
        merged.start_time,
        merged.end_time,
        merged.all_day,
        dbReminder,
        merged.category,
        merged.note,
        merged.updated_at,
      ]
    );
    await checkpointWal();
    return merged;
  }

  const all = readLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, []);
  const idx = all.findIndex(
    (ov) => ov.event_id === eventId && ov.occurrence_date === occurrenceDate
  );
  const prev = idx >= 0 ? all[idx] : null;
  const merged: EventOverride = {
    event_id: eventId,
    occurrence_date: occurrenceDate,
    status: patch.status ?? prev?.status ?? "normal",
    title: patch.title !== undefined ? patch.title : (prev?.title ?? null),
    start_time: patch.start_time !== undefined ? patch.start_time : (prev?.start_time ?? null),
    end_time: patch.end_time !== undefined ? patch.end_time : (prev?.end_time ?? null),
    all_day: patch.all_day !== undefined ? patch.all_day : (prev?.all_day ?? null),
    reminder_minutes:
      patch.reminder_minutes !== undefined ? patch.reminder_minutes : prev?.reminder_minutes,
    category: patch.category !== undefined ? patch.category : (prev?.category ?? null),
    note: patch.note !== undefined ? patch.note : (prev?.note ?? null),
    updated_at: nowIso,
  };
  if (idx >= 0) all[idx] = merged;
  else all.push(merged);
  writeLocalJson(LS_OVERRIDES_KEY, all);
  return merged;
}

/** 刪除指定主行程的所有覆寫紀錄（或僅刪除指定日期之後的覆寫） */
export async function deleteEventOverridesForEvent(
  eventId: string,
  fromDateInclusive?: string
): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    if (fromDateInclusive) {
      await sqliteDb.execute(
        "DELETE FROM event_overrides WHERE event_id = ? AND occurrence_date >= ?;",
        [eventId, fromDateInclusive]
      );
    } else {
      await sqliteDb.execute("DELETE FROM event_overrides WHERE event_id = ?;", [eventId]);
    }
    await checkpointWal();
    return;
  }
  const all = readLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, []);
  const next = all.filter((ov) => {
    if (ov.event_id !== eventId) return true;
    if (fromDateInclusive) return ov.occurrence_date < fromDateInclusive;
    return false;
  });
  writeLocalJson(LS_OVERRIDES_KEY, next);
}

/** 取得全部循環覆寫紀錄（供備份匯出） */
export async function getAllEventOverrides(): Promise<EventOverride[]> {
  await initDatabase();
  if (sqliteDb) {
    const rows = await sqliteDb.select<Parameters<typeof mapOverrideRow>[0][]>(
      `SELECT event_id, occurrence_date, status, title, start_time, end_time, all_day,
              reminder_minutes, category, note, updated_at
       FROM event_overrides
       ORDER BY occurrence_date ASC, event_id ASC;`
    );
    return rows.map(mapOverrideRow);
  }
  return readLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, []);
}

/** 刪除指定行程（同時清除關聯覆寫） */
export async function deleteEvent(id: string): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    await sqliteDb.execute("DELETE FROM event_overrides WHERE event_id = ?;", [id]);
    await sqliteDb.execute("DELETE FROM events WHERE id = ?;", [id]);
    await checkpointWal();
    return;
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  writeLocalJson(
    LS_EVENTS_KEY,
    all.filter((ev) => ev.id !== id)
  );
  const ovs = readLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, []);
  writeLocalJson(
    LS_OVERRIDES_KEY,
    ovs.filter((ov) => ov.event_id !== id)
  );
}

// =====================================================================
// 天氣快取
// =====================================================================

/** 讀取指定地點的本機天氣快取 */
export async function getWeatherCache(city: WeatherCity): Promise<CachedWeather | null> {
  await initDatabase();
  if (sqliteDb) {
    const rows = await sqliteDb.select<{ payload: string; fetched_at: string }[]>(
      "SELECT payload, fetched_at FROM weather_cache WHERE city = ? LIMIT 1;",
      [city]
    );
    const row = rows[0];
    if (!row) return null;
    try {
      const payload = JSON.parse(row.payload) as WeatherPayload;
      return { payload, fetchedAt: row.fetched_at };
    } catch {
      return null;
    }
  }
  const all = readLocalJson<Record<string, CachedWeather>>(LS_WEATHER_CACHE_KEY, {});
  return all[city] ?? null;
}

/** 儲存指定地點的本機天氣快取 */
export async function saveWeatherCache(
  city: WeatherCity,
  payload: WeatherPayload,
  fetchedAt: string
): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    await sqliteDb.execute(
      `INSERT INTO weather_cache (city, payload, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(city) DO UPDATE SET
         payload = excluded.payload,
         fetched_at = excluded.fetched_at;`,
      [city, JSON.stringify(payload), fetchedAt]
    );
    await checkpointWal();
    return;
  }
  const all = readLocalJson<Record<string, CachedWeather>>(LS_WEATHER_CACHE_KEY, {});
  all[city] = { payload, fetchedAt };
  writeLocalJson(LS_WEATHER_CACHE_KEY, all);
}

// =====================================================================
// 鬧鐘（alarms）
// =====================================================================

export interface AlarmInput {
  label: string;
  hour: number;
  minute: number;
  days_of_week: number[];
  enabled: boolean;
  snooze_minutes: number;
  sound_mode: AlarmSoundMode;
  template_type: AlarmTemplateType;
}

/** 讀取全部鬧鐘（依時、分排序） */
export async function getAllAlarms(): Promise<AlarmRecord[]> {
  await initDatabase();
  if (sqliteDb) {
    return sqliteDb.select<AlarmRecord[]>(
      `SELECT id, label, hour, minute, days_of_week, enabled, snooze_minutes,
              sound_mode, template_type, created_at, updated_at
       FROM alarms
       ORDER BY hour ASC, minute ASC, created_at ASC;`
    );
  }
  const all = readLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, []);
  return [...all].sort((a, b) => {
    if (a.hour !== b.hour) return a.hour - b.hour;
    if (a.minute !== b.minute) return a.minute - b.minute;
    return a.created_at.localeCompare(b.created_at);
  });
}

/** 新增鬧鐘 */
export async function createAlarm(input: AlarmInput): Promise<AlarmRecord> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const record: AlarmRecord = {
    id: generateEventId(),
    label: input.label.trim() || "鬧鐘",
    hour: Math.max(0, Math.min(23, Math.trunc(input.hour))),
    minute: Math.max(0, Math.min(59, Math.trunc(input.minute))),
    days_of_week: JSON.stringify(
      Array.from(new Set(input.days_of_week.filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b)
    ),
    enabled: input.enabled ? 1 : 0,
    snooze_minutes: Math.max(1, Math.min(60, Math.trunc(input.snooze_minutes))),
    sound_mode: input.sound_mode,
    template_type: input.template_type,
    created_at: nowIso,
    updated_at: nowIso,
  };
  if (sqliteDb) {
    await insertAlarmRow(sqliteDb, record);
    await checkpointWal();
    return record;
  }
  const all = readLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, []);
  all.push(record);
  writeLocalJson(LS_ALARMS_KEY, all);
  return record;
}

/** 更新鬧鐘 */
export async function updateAlarm(id: string, input: AlarmInput): Promise<AlarmRecord> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const daysJson = JSON.stringify(
    Array.from(new Set(input.days_of_week.filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b)
  );
  const label = input.label.trim() || "鬧鐘";
  const hour = Math.max(0, Math.min(23, Math.trunc(input.hour)));
  const minute = Math.max(0, Math.min(59, Math.trunc(input.minute)));
  const enabledInt = input.enabled ? 1 : 0;
  const snooze = Math.max(1, Math.min(60, Math.trunc(input.snooze_minutes)));

  if (sqliteDb) {
    await sqliteDb.execute(
      `UPDATE alarms
       SET label = ?, hour = ?, minute = ?, days_of_week = ?, enabled = ?,
           snooze_minutes = ?, sound_mode = ?, template_type = ?, updated_at = ?
       WHERE id = ?;`,
      [label, hour, minute, daysJson, enabledInt, snooze, input.sound_mode, input.template_type, nowIso, id]
    );
    await checkpointWal();
    const rows = await sqliteDb.select<AlarmRecord[]>(
      `SELECT id, label, hour, minute, days_of_week, enabled, snooze_minutes,
              sound_mode, template_type, created_at, updated_at
       FROM alarms WHERE id = ? LIMIT 1;`,
      [id]
    );
    if (!rows[0]) throw new Error("找不到要更新的鬧鐘");
    return rows[0];
  }
  const all = readLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, []);
  const idx = all.findIndex((a) => a.id === id);
  if (idx < 0) throw new Error("找不到要更新的鬧鐘");
  const updated: AlarmRecord = {
    ...all[idx],
    label,
    hour,
    minute,
    days_of_week: daysJson,
    enabled: enabledInt,
    snooze_minutes: snooze,
    sound_mode: input.sound_mode,
    template_type: input.template_type,
    updated_at: nowIso,
  };
  all[idx] = updated;
  writeLocalJson(LS_ALARMS_KEY, all);
  return updated;
}

/** 切換鬧鐘啟用開關 */
export async function toggleAlarmEnabled(id: string, enabled: boolean): Promise<void> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const enabledInt = enabled ? 1 : 0;
  if (sqliteDb) {
    await sqliteDb.execute("UPDATE alarms SET enabled = ?, updated_at = ? WHERE id = ?;", [
      enabledInt,
      nowIso,
      id,
    ]);
    await checkpointWal();
    return;
  }
  const all = readLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, []);
  const idx = all.findIndex((a) => a.id === id);
  if (idx >= 0) {
    all[idx] = { ...all[idx], enabled: enabledInt, updated_at: nowIso };
    writeLocalJson(LS_ALARMS_KEY, all);
  }
}

/** 刪除鬧鐘 */
export async function deleteAlarm(id: string): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    await sqliteDb.execute("DELETE FROM alarms WHERE id = ?;", [id]);
    await checkpointWal();
    return;
  }
  const all = readLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, []);
  writeLocalJson(
    LS_ALARMS_KEY,
    all.filter((a) => a.id !== id)
  );
}

// =====================================================================
// 記事本與圖片附件（notes / note_attachments）
// =====================================================================

export interface NoteSaveInput {
  title: string;
  content: string;
  mode: NoteMode;
  checklist_json: string;
  color: NoteColor;
  pinned: boolean;
  attachments: Omit<NoteAttachment, "note_id" | "created_at">[];
}

/** 讀取全部記事本（含附帶的圖片附件陣列，置頂優先、新到舊） */
export async function getAllNotes(): Promise<NoteRecord[]> {
  await initDatabase();
  if (sqliteDb) {
    const [noteRows, attRows] = await Promise.all([
      sqliteDb.select<Omit<NoteRecord, "attachments">[]>(
        `SELECT id, title, content, mode, checklist_json, color, pinned, created_at, updated_at
         FROM notes
         ORDER BY pinned DESC, updated_at DESC;`
      ),
      sqliteDb.select<NoteAttachment[]>(
        `SELECT id, note_id, mime, data_url, width, height, created_at
         FROM note_attachments
         ORDER BY created_at ASC;`
      ),
    ]);
    const attByNote = new Map<string, NoteAttachment[]>();
    for (const att of attRows) {
      const list = attByNote.get(att.note_id) ?? [];
      list.push(att);
      attByNote.set(att.note_id, list);
    }
    return noteRows.map((n) => ({
      ...n,
      mode: n.mode as NoteMode,
      color: n.color as NoteColor,
      attachments: attByNote.get(n.id) ?? [],
    }));
  }

  const notes = readLocalJson<NoteRecord[]>(LS_NOTES_KEY, []);
  const atts = readLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, []);
  const attByNote = new Map<string, NoteAttachment[]>();
  for (const att of atts) {
    const list = attByNote.get(att.note_id) ?? [];
    list.push(att);
    attByNote.set(att.note_id, list);
  }
  return notes
    .map((n) => ({ ...n, attachments: attByNote.get(n.id) ?? [] }))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return b.pinned - a.pinned;
      return b.updated_at.localeCompare(a.updated_at);
    });
}

/** 取得全部記事圖片附件（供備份匯出） */
export async function getAllNoteAttachments(): Promise<NoteAttachment[]> {
  await initDatabase();
  if (sqliteDb) {
    return sqliteDb.select<NoteAttachment[]>(
      `SELECT id, note_id, mime, data_url, width, height, created_at
       FROM note_attachments
       ORDER BY created_at ASC;`
    );
  }
  return readLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, []);
}

/** 新增記事本與附件 */
export async function createNote(input: NoteSaveInput): Promise<NoteRecord> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const noteId = generateEventId();
  const record: Omit<NoteRecord, "attachments"> = {
    id: noteId,
    title: input.title.trim(),
    content: input.content,
    mode: input.mode,
    checklist_json: input.checklist_json,
    color: input.color,
    pinned: input.pinned ? 1 : 0,
    created_at: nowIso,
    updated_at: nowIso,
  };
  const atts: NoteAttachment[] = input.attachments.map((a) => ({
    id: a.id || generateEventId(),
    note_id: noteId,
    mime: a.mime,
    data_url: a.data_url,
    width: a.width,
    height: a.height,
    created_at: nowIso,
  }));

  if (sqliteDb) {
    await insertNoteRow(sqliteDb, record);
    for (const att of atts) {
      await insertNoteAttachmentRow(sqliteDb, att);
    }
    await checkpointWal();
    return { ...record, attachments: atts };
  }

  const notes = readLocalJson<NoteRecord[]>(LS_NOTES_KEY, []);
  notes.push({ ...record });
  writeLocalJson(LS_NOTES_KEY, notes);

  const allAtts = readLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, []);
  allAtts.push(...atts);
  writeLocalJson(LS_NOTE_ATTACHMENTS_KEY, allAtts);
  return { ...record, attachments: atts };
}

/** 更新記事本內容與圖片附件清單 */
export async function updateNote(id: string, input: NoteSaveInput): Promise<NoteRecord> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const atts: NoteAttachment[] = input.attachments.map((a) => ({
    id: a.id || generateEventId(),
    note_id: id,
    mime: a.mime,
    data_url: a.data_url,
    width: a.width,
    height: a.height,
    created_at: nowIso,
  }));

  if (sqliteDb) {
    await sqliteDb.execute(
      `UPDATE notes
       SET title = ?, content = ?, mode = ?, checklist_json = ?, color = ?, pinned = ?, updated_at = ?
       WHERE id = ?;`,
      [
        input.title.trim(),
        input.content,
        input.mode,
        input.checklist_json,
        input.color,
        input.pinned ? 1 : 0,
        nowIso,
        id,
      ]
    );
    await sqliteDb.execute("DELETE FROM note_attachments WHERE note_id = ?;", [id]);
    for (const att of atts) {
      await insertNoteAttachmentRow(sqliteDb, att);
    }
    await checkpointWal();
    const rows = await sqliteDb.select<Omit<NoteRecord, "attachments">[]>(
      `SELECT id, title, content, mode, checklist_json, color, pinned, created_at, updated_at
       FROM notes WHERE id = ? LIMIT 1;`,
      [id]
    );
    if (!rows[0]) throw new Error("找不到要更新的記事");
    return { ...rows[0], attachments: atts };
  }

  const notes = readLocalJson<NoteRecord[]>(LS_NOTES_KEY, []);
  const idx = notes.findIndex((n) => n.id === id);
  if (idx < 0) throw new Error("找不到要更新的記事");
  const updated: NoteRecord = {
    ...notes[idx],
    title: input.title.trim(),
    content: input.content,
    mode: input.mode,
    checklist_json: input.checklist_json,
    color: input.color,
    pinned: input.pinned ? 1 : 0,
    updated_at: nowIso,
  };
  notes[idx] = updated;
  writeLocalJson(LS_NOTES_KEY, notes);

  const allAtts = readLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, []);
  const kept = allAtts.filter((a) => a.note_id !== id);
  kept.push(...atts);
  writeLocalJson(LS_NOTE_ATTACHMENTS_KEY, kept);
  return { ...updated, attachments: atts };
}

/** 切換記事置頂狀態 */
export async function toggleNotePinned(id: string, pinned: boolean): Promise<void> {
  await initDatabase();
  const nowIso = new Date().toISOString();
  const pinnedInt = pinned ? 1 : 0;
  if (sqliteDb) {
    await sqliteDb.execute("UPDATE notes SET pinned = ?, updated_at = ? WHERE id = ?;", [
      pinnedInt,
      nowIso,
      id,
    ]);
    await checkpointWal();
    return;
  }
  const notes = readLocalJson<NoteRecord[]>(LS_NOTES_KEY, []);
  const idx = notes.findIndex((n) => n.id === id);
  if (idx >= 0) {
    notes[idx] = { ...notes[idx], pinned: pinnedInt, updated_at: nowIso };
    writeLocalJson(LS_NOTES_KEY, notes);
  }
}

/** 刪除記事本與其關聯圖片附件 */
export async function deleteNote(id: string): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    await sqliteDb.execute("DELETE FROM note_attachments WHERE note_id = ?;", [id]);
    await sqliteDb.execute("DELETE FROM notes WHERE id = ?;", [id]);
    await checkpointWal();
    return;
  }
  const notes = readLocalJson<NoteRecord[]>(LS_NOTES_KEY, []);
  writeLocalJson(
    LS_NOTES_KEY,
    notes.filter((n) => n.id !== id)
  );
  const atts = readLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, []);
  writeLocalJson(
    LS_NOTE_ATTACHMENTS_KEY,
    atts.filter((a) => a.note_id !== id)
  );
}

// =====================================================================
// 每日計步紀錄（daily_steps）
// =====================================================================

/** 查詢日期區間內的每日計步紀錄 */
export async function getDailyStepsRange(
  startDate: string,
  endDate: string
): Promise<DailyStepRecord[]> {
  await initDatabase();
  if (sqliteDb) {
    return sqliteDb.select<DailyStepRecord[]>(
      `SELECT date, steps, goal, updated_at
       FROM daily_steps
       WHERE date BETWEEN ? AND ?
       ORDER BY date ASC;`,
      [startDate, endDate]
    );
  }
  const all = readLocalJson<DailyStepRecord[]>(LS_DAILY_STEPS_KEY, []);
  return all
    .filter((r) => r.date >= startDate && r.date <= endDate)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** 讀取全部每日計步紀錄（供備份匯出） */
export async function getAllDailySteps(): Promise<DailyStepRecord[]> {
  await initDatabase();
  if (sqliteDb) {
    return sqliteDb.select<DailyStepRecord[]>(
      `SELECT date, steps, goal, updated_at FROM daily_steps ORDER BY date ASC;`
    );
  }
  const all = readLocalJson<DailyStepRecord[]>(LS_DAILY_STEPS_KEY, []);
  return [...all].sort((a, b) => a.date.localeCompare(b.date));
}

/** 寫入或更新單日計步紀錄（preserveExistingGoal=true 時保留歷史日期既有目標，避免調整今日目標回溯改判過去達標） */
export async function upsertDailySteps(
  dateKey: string,
  steps: number,
  goal: number,
  options?: { preserveExistingGoal?: boolean }
): Promise<void> {
  await initDatabase();
  const safeSteps = Math.max(0, Math.trunc(steps));
  const safeGoal = Math.max(100, Math.trunc(goal));
  const nowIso = new Date().toISOString();
  const preserveGoal = Boolean(options?.preserveExistingGoal);

  if (sqliteDb) {
    if (preserveGoal) {
      await sqliteDb.execute(
        `INSERT INTO daily_steps (date, steps, goal, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET
           steps = excluded.steps,
           updated_at = excluded.updated_at;`,
        [dateKey, safeSteps, safeGoal, nowIso]
      );
    } else {
      await sqliteDb.execute(
        `INSERT INTO daily_steps (date, steps, goal, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET
           steps = excluded.steps,
           goal = excluded.goal,
           updated_at = excluded.updated_at;`,
        [dateKey, safeSteps, safeGoal, nowIso]
      );
    }
    await checkpointWal();
    return;
  }

  const all = readLocalJson<DailyStepRecord[]>(LS_DAILY_STEPS_KEY, []);
  const idx = all.findIndex((r) => r.date === dateKey);
  const rec: DailyStepRecord = {
    date: dateKey,
    steps: safeSteps,
    goal: preserveGoal && idx >= 0 && all[idx].goal > 0 ? all[idx].goal : safeGoal,
    updated_at: nowIso,
  };
  if (idx >= 0) all[idx] = rec;
  else all.push(rec);
  writeLocalJson(LS_DAILY_STEPS_KEY, all);
}

// =====================================================================
// 備份／匯出／整包還原（JSON v1/v2＋.ics）
// =====================================================================

/** 讀取全部主筆行程（供 JSON／.ics 備份匯出與去重使用） */
export async function getAllEvents(): Promise<CalendarEvent[]> {
  await initDatabase();
  if (sqliteDb) {
    return sqliteDb.select<CalendarEvent[]>(
      `SELECT id, title, date, start_time, end_time, all_day, reminder_minutes,
              category, note, done, recurrence, created_at, updated_at
       FROM events
       ORDER BY date ASC, all_day DESC, COALESCE(start_time, '') ASC, created_at ASC;`
    );
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  return [...all].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.all_day !== b.all_day) return b.all_day - a.all_day;
    const ta = a.start_time ?? "";
    const tb = b.start_time ?? "";
    if (ta !== tb) return ta.localeCompare(tb);
    return a.created_at.localeCompare(b.created_at);
  });
}

/** 取得目前行程總筆數（供匯入確認彈窗顯示） */
export async function getEventCount(): Promise<number> {
  await initDatabase();
  if (sqliteDb) {
    const rows = await sqliteDb.select<{ cnt: number }[]>("SELECT COUNT(*) AS cnt FROM events;");
    return rows[0]?.cnt ?? 0;
  }
  return readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []).length;
}

async function insertEventRow(db: Database, event: CalendarEvent): Promise<void> {
  await db.execute(
    `INSERT INTO events (
       id, title, date, start_time, end_time, all_day, reminder_minutes,
       category, note, done, recurrence, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      event.id,
      event.title,
      event.date,
      event.start_time,
      event.end_time,
      event.all_day,
      event.reminder_minutes,
      event.category,
      event.note,
      event.done,
      event.recurrence,
      event.created_at,
      event.updated_at,
    ]
  );
}

async function insertAlarmRow(db: Database, alarm: AlarmRecord): Promise<void> {
  await db.execute(
    `INSERT INTO alarms (
       id, label, hour, minute, days_of_week, enabled, snooze_minutes,
       sound_mode, template_type, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      alarm.id,
      alarm.label,
      alarm.hour,
      alarm.minute,
      alarm.days_of_week,
      alarm.enabled,
      alarm.snooze_minutes,
      alarm.sound_mode,
      alarm.template_type,
      alarm.created_at,
      alarm.updated_at,
    ]
  );
}

async function insertNoteRow(db: Database, note: Omit<NoteRecord, "attachments">): Promise<void> {
  await db.execute(
    `INSERT INTO notes (
       id, title, content, mode, checklist_json, color, pinned, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      note.id,
      note.title,
      note.content,
      note.mode,
      note.checklist_json,
      note.color,
      note.pinned,
      note.created_at,
      note.updated_at,
    ]
  );
}

async function insertNoteAttachmentRow(db: Database, att: NoteAttachment): Promise<void> {
  await db.execute(
    `INSERT INTO note_attachments (id, note_id, mime, data_url, width, height, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?);`,
    [att.id, att.note_id, att.mime, att.data_url, att.width, att.height, att.created_at]
  );
}

export interface FullBackupRestoreInput {
  events: readonly CalendarEvent[];
  event_overrides?: readonly EventOverride[];
  alarms?: readonly AlarmRecord[];
  notes?: readonly Omit<NoteRecord, "attachments">[];
  note_attachments?: readonly NoteAttachment[];
  daily_steps?: readonly DailyStepRecord[];
  settings?: Partial<AppSettings>;
}

/**
 * 以驗證通過的 JSON 備份（v1 或 v2）整包取代現有資料並合併設定（含 events 保護表回滾）
 */
export async function replaceAllFromBackup(
  events: readonly CalendarEvent[],
  settingsPatch?: Partial<AppSettings>,
  extras?: Omit<FullBackupRestoreInput, "events" | "settings">
): Promise<AppSettings> {
  await initDatabase();

  const eventOverrides = extras?.event_overrides ?? [];
  const alarms = extras?.alarms ?? [];
  const notes = extras?.notes ?? [];
  const noteAttachments = extras?.note_attachments ?? [];
  const dailySteps = extras?.daily_steps ?? [];

  if (sqliteDb) {
    const db = sqliteDb;
    const prevRows = await db.select<{ cnt: number }[]>("SELECT COUNT(*) AS cnt FROM events;");
    const previousCount = prevRows[0]?.cnt ?? 0;

    // 1. 建立持久保護表與暫存表
    await db.execute("CREATE TABLE IF NOT EXISTS events_restore_backup AS SELECT * FROM events WHERE 0;");
    await db.execute("CREATE TABLE IF NOT EXISTS events_restore_staging AS SELECT * FROM events WHERE 0;");
    await db.execute("DELETE FROM events_restore_backup;");
    await db.execute("INSERT INTO events_restore_backup SELECT * FROM events;");
    await db.execute("DELETE FROM events_restore_staging;");

    // 2. 將新行程寫入暫存表驗證筆數
    try {
      for (const ev of events) {
        await db.execute(
          `INSERT INTO events_restore_staging (
             id, title, date, start_time, end_time, all_day, reminder_minutes,
             category, note, done, recurrence, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            ev.id,
            ev.title,
            ev.date,
            ev.start_time,
            ev.end_time,
            ev.all_day,
            ev.reminder_minutes,
            ev.category,
            ev.note,
            ev.done,
            ev.recurrence,
            ev.created_at,
            ev.updated_at,
          ]
        );
      }
      const stagedRows = await db.select<{ cnt: number }[]>(
        "SELECT COUNT(*) AS cnt FROM events_restore_staging;"
      );
      if ((stagedRows[0]?.cnt ?? -1) !== events.length) {
        throw new Error("暫存筆數與備份檔案不符，已取消還原並保留原資料");
      }
    } catch (err) {
      await db.execute("DELETE FROM events_restore_staging;").catch(() => {});
      await db.execute("DELETE FROM events_restore_backup;").catch(() => {});
      throw err;
    }

    // 3. 切換前先完整快照其餘 5 張資料表，確保任何一步失敗都能全表回滾不遺失資料
    const [prevOverrides, prevAlarms, prevNotesRaw, prevNoteAtts, prevDailySteps] =
      await Promise.all([
        db.select<Parameters<typeof mapOverrideRow>[0][]>(
          `SELECT event_id, occurrence_date, status, title, start_time, end_time, all_day,
                  reminder_minutes, category, note, updated_at FROM event_overrides;`
        ),
        db.select<AlarmRecord[]>(
          `SELECT id, label, hour, minute, days_of_week, enabled, snooze_minutes,
                  sound_mode, template_type, created_at, updated_at FROM alarms;`
        ),
        db.select<Omit<NoteRecord, "attachments">[]>(
          `SELECT id, title, content, mode, checklist_json, color, pinned, created_at, updated_at FROM notes;`
        ),
        db.select<NoteAttachment[]>(
          `SELECT id, note_id, mime, data_url, width, height, created_at FROM note_attachments;`
        ),
        db.select<DailyStepRecord[]>(
          `SELECT date, steps, goal, updated_at FROM daily_steps;`
        ),
      ]);

    const insertOverrideRow = async (ov: EventOverride) => {
      const dbReminder =
        ov.reminder_minutes === undefined
          ? null
          : ov.reminder_minutes === null
            ? -1
            : ov.reminder_minutes;
      await db.execute(
        `INSERT INTO event_overrides (
           event_id, occurrence_date, status, title, start_time, end_time, all_day,
           reminder_minutes, category, note, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          ov.event_id,
          ov.occurrence_date,
          ov.status,
          ov.title,
          ov.start_time,
          ov.end_time,
          ov.all_day,
          dbReminder,
          ov.category,
          ov.note,
          ov.updated_at,
        ]
      );
    };

    // 4. 關閉外鍵檢查後切換主 events 表，再重建子表
    await db.execute("PRAGMA foreign_keys = OFF;").catch(() => {});
    try {
      await db.execute("DELETE FROM event_overrides;");
      await db.execute("DELETE FROM events;");
      await db.execute("INSERT INTO events SELECT * FROM events_restore_staging;");
      const finalRows = await db.select<{ cnt: number }[]>("SELECT COUNT(*) AS cnt FROM events;");
      if ((finalRows[0]?.cnt ?? -1) !== events.length) {
        throw new Error("還原筆數核對失敗");
      }
      await db.execute("DELETE FROM events_restore_staging;");

      for (const ov of eventOverrides) {
        await insertOverrideRow(ov);
      }

      if (extras?.alarms !== undefined) {
        await db.execute("DELETE FROM alarms;");
        for (const a of alarms) {
          await insertAlarmRow(db, a);
        }
      }

      if (extras?.notes !== undefined) {
        await db.execute("DELETE FROM note_attachments;");
        await db.execute("DELETE FROM notes;");
        for (const n of notes) {
          await insertNoteRow(db, n);
        }
        for (const att of noteAttachments) {
          await insertNoteAttachmentRow(db, att);
        }
      }

      if (extras?.daily_steps !== undefined) {
        await db.execute("DELETE FROM daily_steps;");
        for (const s of dailySteps) {
          await db.execute(
            "INSERT INTO daily_steps (date, steps, goal, updated_at) VALUES (?, ?, ?, ?);",
            [s.date, s.steps, s.goal, s.updated_at]
          );
        }
      }
    } catch (err) {
      // 完整回滾全部 6 張資料表，避免中途失敗造成資料遺失
      try {
        await db.execute("DELETE FROM event_overrides;");
        await db.execute("DELETE FROM events;");
        await db.execute("INSERT INTO events SELECT * FROM events_restore_backup;");
        for (const rawOv of prevOverrides) {
          await insertOverrideRow(mapOverrideRow(rawOv));
        }

        if (extras?.alarms !== undefined) {
          await db.execute("DELETE FROM alarms;");
          for (const a of prevAlarms) {
            await insertAlarmRow(db, a);
          }
        }

        if (extras?.notes !== undefined) {
          await db.execute("DELETE FROM note_attachments;");
          await db.execute("DELETE FROM notes;");
          for (const n of prevNotesRaw) {
            await insertNoteRow(db, n);
          }
          for (const att of prevNoteAtts) {
            await insertNoteAttachmentRow(db, att);
          }
        }

        if (extras?.daily_steps !== undefined) {
          await db.execute("DELETE FROM daily_steps;");
          for (const s of prevDailySteps) {
            await db.execute(
              "INSERT INTO daily_steps (date, steps, goal, updated_at) VALUES (?, ?, ?, ?);",
              [s.date, s.steps, s.goal, s.updated_at]
            );
          }
        }

        const restoredRows = await db.select<{ cnt: number }[]>("SELECT COUNT(*) AS cnt FROM events;");
        if ((restoredRows[0]?.cnt ?? 0) === previousCount) {
          await db.execute("DELETE FROM events_restore_backup;");
        }
      } catch {
        // 保留 events_restore_backup 供下次救回
      }
      await db.execute("PRAGMA foreign_keys = ON;").catch(() => {});
      throw err;
    }

    await db.execute("PRAGMA foreign_keys = ON;").catch(() => {});
    await db.execute("DELETE FROM events_restore_backup;").catch(() => {});

    if (settingsPatch) {
      const entries = Object.entries(settingsPatch) as [
        keyof AppSettings,
        AppSettings[keyof AppSettings],
      ][];
      for (const [key, value] of entries) {
        if (value !== undefined) {
          const safeValue = key === "home_layout" ? normalizeHomeLayout(value) : value;
          await db.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            [key, JSON.stringify(safeValue)]
          );
        }
      }
    }

    await checkpointWal();
    return getSettings();
  }

  writeLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, [...events]);
  writeLocalJson<EventOverride[]>(LS_OVERRIDES_KEY, [...eventOverrides]);
  if (extras?.alarms !== undefined) writeLocalJson<AlarmRecord[]>(LS_ALARMS_KEY, [...alarms]);
  if (extras?.notes !== undefined) {
    writeLocalJson<Omit<NoteRecord, "attachments">[]>(LS_NOTES_KEY, [...notes]);
    writeLocalJson<NoteAttachment[]>(LS_NOTE_ATTACHMENTS_KEY, [...noteAttachments]);
  }
  if (extras?.daily_steps !== undefined) {
    writeLocalJson<DailyStepRecord[]>(LS_DAILY_STEPS_KEY, [...dailySteps]);
  }
  if (settingsPatch) {
    const current = readLocalJson<AppSettings>(LS_SETTINGS_KEY, { ...DEFAULT_SETTINGS });
    const merged: AppSettings = { ...current, ...settingsPatch };
    merged.home_layout = normalizeHomeLayout(merged.home_layout);
    writeLocalJson<AppSettings>(LS_SETTINGS_KEY, merged);
  }
  return getSettings();
}

/** 合併匯入外部行程（如 Google 日曆 .ics），自動略過重複項目並回傳新增／略過筆數 */
export async function mergeImportedEvents(
  incoming: readonly CalendarEvent[]
): Promise<{ added: number; skipped: number }> {
  await initDatabase();
  const existing = await getAllEvents();
  const { toInsert, skipped } = dedupeImportedEvents(existing, incoming);

  if (toInsert.length === 0) {
    return { added: 0, skipped };
  }

  if (sqliteDb) {
    const existingIds = new Set(existing.map((e) => e.id));
    for (const ev of toInsert) {
      const safeId = existingIds.has(ev.id) ? generateEventId() : ev.id;
      existingIds.add(safeId);
      await insertEventRow(sqliteDb, { ...ev, id: safeId });
    }
    await checkpointWal();
    return { added: toInsert.length, skipped };
  }

  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  const existingIds = new Set(all.map((e) => e.id));
  for (const ev of toInsert) {
    const safeId = existingIds.has(ev.id) ? generateEventId() : ev.id;
    existingIds.add(safeId);
    all.push({ ...ev, id: safeId });
  }
  writeLocalJson(LS_EVENTS_KEY, all);
  return { added: toInsert.length, skipped };
}
