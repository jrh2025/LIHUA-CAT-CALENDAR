// SQLite 資料存取層（唯一寫入入口）
// 在 Tauri 環境使用 @tauri-apps/plugin-sql（WAL 模式、user_version 遷移）；
// 在純網頁／PWA 預覽環境自動退回 localStorage 實作相同非同步介面。

import Database from "@tauri-apps/plugin-sql";
import type {
  AppSettings,
  CalendarEvent,
  DayEventCount,
  HolidayRecord,
  HolidayType,
  WeatherCity,
} from "../types";
import { DEFAULT_SETTINGS, SQLITE_DB_NAME } from "./constants";
import { generateEventId, type EventFormInput } from "./events";
import { getBundledHolidays } from "./holidays";
import { dedupeImportedEvents } from "./ics";
import { normalizeHomeLayout } from "./layout";
import type { CachedWeather, WeatherPayload } from "./weather";

/** 判斷目前是否執行於 Tauri 原生容器環境 */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

/** 目前 SQLite Schema 版本 */
const SCHEMA_VERSION = 1;

/** Web/PWA 預覽模式使用的 localStorage 命名空間前綴 */
const LS_SETTINGS_KEY = "xiaolihua_v1_settings";
const LS_EVENTS_KEY = "xiaolihua_v1_events";
const LS_HOLIDAYS_KEY = "xiaolihua_v1_holidays";
const LS_WEATHER_CACHE_KEY = "xiaolihua_v1_weather_cache";

let sqliteDb: Database | null = null;
let initPromise: Promise<void> | null = null;

/** 執行 Schema 遷移（對齊 docs/02-架構設計.md 第 2.1 節） */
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

/** 假日內建種子版本號（更新 2026/2027 補假與小年夜時遞增，確保已安裝用戶收到更新） */
const HOLIDAYS_SEED_VERSION = 2;
const HOLIDAYS_SEED_KEY = "_holidays_seed_version";

/** 匯入／更新內建年度假日表（版本更新時以 INSERT OR REPLACE 更新 2026–2027 官方假日與補假） */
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
        // Web/PWA 預覽模式初始化
        const savedSettings = readLocalJson<Partial<AppSettings>>(LS_SETTINGS_KEY, {});
        writeLocalJson<AppSettings>(LS_SETTINGS_KEY, { ...DEFAULT_SETTINGS, ...savedSettings });

        const savedHolidays = readLocalJson<HolidayRecord[] | null>(LS_HOLIDAYS_KEY, null);
        const lsSeedVer = Number(window.localStorage.getItem(HOLIDAYS_SEED_KEY) ?? "0");
        if (!savedHolidays || savedHolidays.length === 0 || lsSeedVer < HOLIDAYS_SEED_VERSION) {
          writeLocalJson<HolidayRecord[]>(LS_HOLIDAYS_KEY, getBundledHolidays());
          try {
            window.localStorage.setItem(HOLIDAYS_SEED_KEY, String(HOLIDAYS_SEED_VERSION));
          } catch {
            // 預覽模式儲存空間受限時忽略
          }
        }

        const savedEvents = readLocalJson<CalendarEvent[] | null>(LS_EVENTS_KEY, null);
        if (!savedEvents) {
          writeLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
        }
      }
    })().catch((err) => {
      // 初始化失敗時允許重試
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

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
    return merged as unknown as AppSettings;
  }
  const saved = readLocalJson<Partial<AppSettings>>(LS_SETTINGS_KEY, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    home_layout: normalizeHomeLayout(saved.home_layout),
  };
}

/** 更新單筆設定值（寫入後刷寫 WAL，讓原生小工具立刻讀到最新設定如天氣地點） */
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

/** 查詢日期區間內的每日行程數與是否全數完成（供月曆格肉球點使用） */
export async function getEventCountsByRange(
  startDate: string,
  endDate: string
): Promise<Map<string, DayEventCount>> {
  await initDatabase();
  const map = new Map<string, DayEventCount>();
  if (sqliteDb) {
    const rows = await sqliteDb.select<
      { date: string; total: number; done_count: number }[]
    >(
      `SELECT date, COUNT(*) AS total, SUM(CASE WHEN done = 1 THEN 1 ELSE 0 END) AS done_count
       FROM events
       WHERE date BETWEEN ? AND ?
       GROUP BY date;`,
      [startDate, endDate]
    );
    for (const r of rows) {
      map.set(r.date, {
        total: r.total,
        allDone: r.total > 0 && r.done_count === r.total,
      });
    }
    return map;
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  const acc = new Map<string, { total: number; done: number }>();
  for (const ev of all) {
    if (ev.date < startDate || ev.date > endDate) continue;
    const prev = acc.get(ev.date) ?? { total: 0, done: 0 };
    prev.total += 1;
    if (ev.done === 1) prev.done += 1;
    acc.set(ev.date, prev);
  }
  for (const [date, v] of acc) {
    map.set(date, { total: v.total, allDone: v.total > 0 && v.done === v.total });
  }
  return map;
}

/** 查詢單日行程列表（依 all_day DESC, start_time ASC 排序，對齊 docs/02 第 2.2 節） */
export async function getEventsByDate(dateKey: string): Promise<CalendarEvent[]> {
  await initDatabase();
  if (sqliteDb) {
    return sqliteDb.select<CalendarEvent[]>(
      `SELECT id, title, date, start_time, end_time, all_day, reminder_minutes,
              category, note, done, recurrence, created_at, updated_at
       FROM events
       WHERE date = ?
       ORDER BY all_day DESC, COALESCE(start_time, '') ASC, created_at ASC;`,
      [dateKey]
    );
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  return all
    .filter((ev) => ev.date === dateKey)
    .sort((a, b) => {
      if (a.all_day !== b.all_day) return b.all_day - a.all_day;
      const ta = a.start_time ?? "";
      const tb = b.start_time ?? "";
      if (ta !== tb) return ta.localeCompare(tb);
      return a.created_at.localeCompare(b.created_at);
    });
}

/** 將 WAL 變更刷回主資料庫檔，確保原生 Kotlin Widget 唯讀開啟時能即時看到最新資料 */
export async function checkpointWal(): Promise<void> {
  await initDatabase();
  if (!sqliteDb) return;
  try {
    await sqliteDb.execute("PRAGMA wal_checkpoint(PASSIVE);");
  } catch {
    // 若非 WAL 或忙碌中不阻擋主流程
  }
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
    await sqliteDb.execute(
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

/** 新增一筆正式行程至 events 表（M2） */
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
    recurrence: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  if (sqliteDb) {
    await sqliteDb.execute(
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
    await checkpointWal();
    return event;
  }

  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  all.push(event);
  writeLocalJson(LS_EVENTS_KEY, all);
  return event;
}

/** 更新既有行程內容（M2） */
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
  };

  if (sqliteDb) {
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
    ...normalized,
    updated_at: nowIso,
  };
  all[idx] = updated;
  writeLocalJson(LS_EVENTS_KEY, all);
  return updated;
}

/** 切換行程完成狀態（M2） */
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

/** 刪除指定行程（M2） */
export async function deleteEvent(id: string): Promise<void> {
  await initDatabase();
  if (sqliteDb) {
    await sqliteDb.execute("DELETE FROM events WHERE id = ?;", [id]);
    await checkpointWal();
    return;
  }
  const all = readLocalJson<CalendarEvent[]>(LS_EVENTS_KEY, []);
  writeLocalJson(
    LS_EVENTS_KEY,
    all.filter((ev) => ev.id !== id)
  );
}

/** 讀取指定城市的本機天氣快取（M4） */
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

/** 儲存指定城市的本機天氣快取（M4） */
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

/** 讀取全部行程（供 JSON／.ics 備份匯出與去重使用，M6） */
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

/**
 * 以驗證通過的 JSON 備份整包取代現有行程並合併設定（M6＋P0 原子化防資料遺失）
 * - 先將舊行程寫入持久保護表 `events_restore_backup`
 * - 再把所有新行程寫入暫存表 `events_restore_staging` 並驗證筆數吻合
 * - 以單一交易語句原子切換；若環境不支援單次多語句，則走帶保護表回滾的備援流程
 */
export async function replaceAllFromBackup(
  events: readonly CalendarEvent[],
  settingsPatch?: Partial<AppSettings>
): Promise<AppSettings> {
  await initDatabase();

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

    // 2. 將新行程完整寫入暫存表（尚未動到正式 events 表）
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

    // 3. 原子切換正式表（優先單一交易語句，若失敗則以保護表回滾）
    let swapped = false;
    try {
      await db.execute(
        "BEGIN IMMEDIATE; DELETE FROM events; INSERT INTO events SELECT * FROM events_restore_staging; DELETE FROM events_restore_staging; COMMIT;"
      );
      swapped = true;
    } catch {
      try {
        await db.execute("ROLLBACK;");
      } catch {
        // 忽略無作用交易錯誤
      }
    }

    if (!swapped) {
      try {
        await db.execute("DELETE FROM events;");
        await db.execute("INSERT INTO events SELECT * FROM events_restore_staging;");
        const finalRows = await db.select<{ cnt: number }[]>("SELECT COUNT(*) AS cnt FROM events;");
        if ((finalRows[0]?.cnt ?? -1) !== events.length) {
          throw new Error("還原筆數核對失敗");
        }
        await db.execute("DELETE FROM events_restore_staging;");
      } catch (err) {
        // 盡力從持久保護表恢復原資料
        try {
          await db.execute("DELETE FROM events;");
          await db.execute("INSERT INTO events SELECT * FROM events_restore_backup;");
          const restoredRows = await db.select<{ cnt: number }[]>("SELECT COUNT(*) AS cnt FROM events;");
          if ((restoredRows[0]?.cnt ?? 0) === previousCount) {
            await db.execute("DELETE FROM events_restore_backup;");
          }
        } catch {
          // 保留 events_restore_backup 以便下次救回
        }
        throw err;
      }
    }

    // 4. 確認切換成功後清理保護表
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
