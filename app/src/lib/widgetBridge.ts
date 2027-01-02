// 原生 Android AppWidget 與本機提醒通知橋接模組（M2＋M5 前置 Spike）

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./db";

/** 原生 Kotlin WidgetDbReader 回傳之快照結構 */
export interface WidgetBridgeResult {
  available: boolean;
  dbExists: boolean;
  dbPath: string | null;
  eventCount: number;
  nextEventTitle: string | null;
  nextEventDate: string | null;
  nextEventTime: string | null;
  nextEventAllDay: boolean;
  statusMessage: string;
  error: string | null;
  updatedCount?: number;
}

/** 原生 Kotlin ReminderScheduler 重排提醒回傳結果 */
export interface ReminderRescheduleResult {
  available: boolean;
  scheduledCount: number;
  skippedPastCount: number;
  exactAlarmAllowed: boolean;
  notificationsGranted: boolean;
  error: string | null;
}

/** 原生 Android 通知與精確鬧鐘權限狀態 */
export interface NotificationStatusResult {
  available: boolean;
  granted: boolean;
  exactAlarmAllowed: boolean;
  apiLevel: number;
}

/** 原生 Android 粗略定位結果事件 payload */
export interface NativeLocationEventDetail {
  ok: boolean;
  lat?: number;
  lon?: number;
  reason?: string;
}

/** 原生 Android 備份檔案匯出與系統分享結果 */
export interface NativeShareExportResult {
  available: boolean;
  ok: boolean;
  filename: string | null;
  error: string | null;
}

/** 原生 Android 喚起系統／Google 日曆新增行程結果 */
export interface NativeCalendarInsertResult {
  available: boolean;
  ok: boolean;
  reason: string | null;
}

/** 原生 Android 桌面小工具放置狀態與是否支援一鍵加入桌面 */
export interface WidgetSummaryResult {
  available: boolean;
  placedCount: number;
  pinSupported: boolean;
}

/** 原生 Android 請求釘選小工具到桌面的結果 */
export interface PinWidgetResult {
  available: boolean;
  ok: boolean;
  supported: boolean;
}

/** 原生 Android 計步器感測器與權限狀態 */
export interface StepCounterStatusResult {
  available: boolean;
  sensorSupported: boolean;
  permissionGranted: boolean;
  todaySteps: number;
  baselineReady?: boolean;
  sensorType?: string;
}

/** 原生 Android 步數同步回傳資料（近 60 天每日步數 map） */
export interface StepSyncResult {
  available: boolean;
  ok: boolean;
  todayKey: string;
  todaySteps: number;
  baselineReady?: boolean;
  sensorType?: string;
  history: Record<string, number>;
  error: string | null;
}

interface XiaolihuaNativeInterface {
  refreshWidgets?: () => string;
  inspectSqliteForWidget?: () => string;
  getWidgetSummary?: () => string;
  requestPinWidget?: (size: string) => string;
  rescheduleReminders?: () => string;
  rescheduleAlarms?: () => string;
  getFiredOneShotAlarmIds?: () => string;
  clearFiredOneShotAlarmIds?: () => boolean;
  scheduleTimer?: (endEpochMs: number, label: string) => boolean;
  cancelTimer?: () => boolean;
  getStepCounterStatus?: () => string;
  requestActivityPermission?: () => boolean;
  syncStepsNow?: () => string;
  replaceStepsHistoryFromBackup?: (historyJson: string) => boolean;
  getNotificationStatus?: () => string;
  requestNotificationPermission?: () => boolean;
  requestCoarseLocation?: () => boolean;
  openNotificationSettings?: () => boolean;
  openExactAlarmSettings?: () => boolean;
  openExternalUrl?: (url: string) => boolean;
  consumeLaunchDate?: () => string;
  consumeLaunchTab?: () => string;
  exportAndShareFile?: (filename: string, mimeType: string, content: string) => string;
  addEventToDeviceCalendar?: (
    title: string,
    dateKey: string,
    startTime: string,
    endTime: string,
    allDay: boolean,
    note: string
  ) => string;
}

declare global {
  interface Window {
    XiaolihuaNative?: XiaolihuaNativeInterface;
  }
}

function parseNativeResult(raw: string): WidgetBridgeResult {
  try {
    const parsed = JSON.parse(raw) as Partial<WidgetBridgeResult>;
    return {
      available: true,
      dbExists: Boolean(parsed.dbExists),
      dbPath: parsed.dbPath ?? null,
      eventCount: typeof parsed.eventCount === "number" ? parsed.eventCount : 0,
      nextEventTitle: parsed.nextEventTitle ?? null,
      nextEventDate: parsed.nextEventDate ?? null,
      nextEventTime: parsed.nextEventTime ?? null,
      nextEventAllDay: Boolean(parsed.nextEventAllDay),
      statusMessage: parsed.statusMessage ?? "已取得原生回覆",
      error: parsed.error ?? null,
      updatedCount: typeof parsed.updatedCount === "number" ? parsed.updatedCount : undefined,
    };
  } catch (err) {
    return {
      available: true,
      dbExists: false,
      dbPath: null,
      eventCount: 0,
      nextEventTitle: null,
      nextEventDate: null,
      nextEventTime: null,
      nextEventAllDay: false,
      statusMessage: "解析原生橋接回覆失敗",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function unavailableWidgetResult(): WidgetBridgeResult {
  return {
    available: false,
    dbExists: false,
    dbPath: null,
    eventCount: 0,
    nextEventTitle: null,
    nextEventDate: null,
    nextEventTime: null,
    nextEventAllDay: false,
    statusMessage: "目前環境無原生 Android 小工具橋接（需於 Android App 執行）",
    error: null,
  };
}

/** 觸發原生 Android 小工具立即重繪並回傳 SQLite 讀取結果 */
export function refreshAndroidWidgets(): WidgetBridgeResult {
  const fn = window.XiaolihuaNative?.refreshWidgets;
  if (typeof fn !== "function") {
    return unavailableWidgetResult();
  }
  return parseNativeResult(fn.call(window.XiaolihuaNative));
}

/** 僅檢查原生 Kotlin 端讀取 Tauri SQLite 的狀態（不修改資料） */
export function inspectAndroidWidgetSqlite(): WidgetBridgeResult {
  const fn = window.XiaolihuaNative?.inspectSqliteForWidget;
  if (typeof fn !== "function") {
    return unavailableWidgetResult();
  }
  return parseNativeResult(fn.call(window.XiaolihuaNative));
}

/** 取得目前桌面上已放置的小工具數量與是否支援一鍵加入桌面 */
export function getAndroidWidgetSummary(): WidgetSummaryResult {
  const fn = window.XiaolihuaNative?.getWidgetSummary;
  if (typeof fn !== "function") {
    return { available: false, placedCount: 0, pinSupported: false };
  }
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative)) as Partial<WidgetSummaryResult>;
    return {
      available: true,
      placedCount: typeof parsed.placedCount === "number" ? parsed.placedCount : 0,
      pinSupported: Boolean(parsed.pinSupported),
    };
  } catch {
    return { available: true, placedCount: 0, pinSupported: false };
  }
}

/** 可釘選到桌面的小工具種類（日曆 3 尺寸＋時間／記事／計步 3 款） */
export type AndroidWidgetKind = "2x2" | "4x2" | "5x3" | "clock" | "notes" | "steps";

/** 呼叫 Android 原生 API 請求將指定小工具加到桌面 */
export function requestPinAndroidWidget(size: AndroidWidgetKind): PinWidgetResult {
  const fn = window.XiaolihuaNative?.requestPinWidget;
  if (typeof fn !== "function") {
    return { available: false, ok: false, supported: false };
  }
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative, size)) as Partial<PinWidgetResult>;
    return {
      available: true,
      ok: Boolean(parsed.ok),
      supported: Boolean(parsed.supported),
    };
  } catch {
    return { available: true, ok: false, supported: false };
  }
}

/** 觸發原生 AlarmManager 全量重排未來 30 天行程提醒 */
export function rescheduleAndroidReminders(): ReminderRescheduleResult {
  const fn = window.XiaolihuaNative?.rescheduleReminders;
  if (typeof fn !== "function") {
    return {
      available: false,
      scheduledCount: 0,
      skippedPastCount: 0,
      exactAlarmAllowed: false,
      notificationsGranted: false,
      error: null,
    };
  }
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative)) as Partial<ReminderRescheduleResult>;
    return {
      available: true,
      scheduledCount: typeof parsed.scheduledCount === "number" ? parsed.scheduledCount : 0,
      skippedPastCount: typeof parsed.skippedPastCount === "number" ? parsed.skippedPastCount : 0,
      exactAlarmAllowed: Boolean(parsed.exactAlarmAllowed),
      notificationsGranted: Boolean(parsed.notificationsGranted),
      error: parsed.error ?? null,
    };
  } catch (err) {
    return {
      available: true,
      scheduledCount: 0,
      skippedPastCount: 0,
      exactAlarmAllowed: false,
      notificationsGranted: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 取得目前 Android 通知權限與精確鬧鐘狀態 */
export function getAndroidNotificationStatus(): NotificationStatusResult {
  const fn = window.XiaolihuaNative?.getNotificationStatus;
  if (typeof fn !== "function") {
    return {
      available: false,
      granted: false,
      exactAlarmAllowed: false,
      apiLevel: 0,
    };
  }
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative)) as Partial<NotificationStatusResult>;
    return {
      available: true,
      granted: Boolean(parsed.granted),
      exactAlarmAllowed: Boolean(parsed.exactAlarmAllowed),
      apiLevel: typeof parsed.apiLevel === "number" ? parsed.apiLevel : 0,
    };
  } catch {
    return {
      available: true,
      granted: false,
      exactAlarmAllowed: false,
      apiLevel: 0,
    };
  }
}

/** 在第一次設定提醒時請求 Android 13+ 通知權限 */
export function requestAndroidNotificationPermission(): boolean {
  const fn = window.XiaolihuaNative?.requestNotificationPermission;
  if (typeof fn !== "function") return false;
  return Boolean(fn.call(window.XiaolihuaNative));
}

/** 請求 Android 粗略定位（點定位按鈕時才呼叫，結果透過 lihua:location-result 事件回傳） */
export function requestAndroidCoarseLocation(): boolean {
  const fn = window.XiaolihuaNative?.requestCoarseLocation;
  if (typeof fn !== "function") return false;
  return Boolean(fn.call(window.XiaolihuaNative));
}

/** 開啟系統的 App 通知設定頁 */
export function openAndroidNotificationSettings(): boolean {
  const fn = window.XiaolihuaNative?.openNotificationSettings;
  if (typeof fn !== "function") return false;
  return Boolean(fn.call(window.XiaolihuaNative));
}

/** 開啟系統的精確鬧鐘權限設定頁（Android 12+） */
export function openAndroidExactAlarmSettings(): boolean {
  const fn = window.XiaolihuaNative?.openExactAlarmSettings;
  if (typeof fn !== "function") return false;
  return Boolean(fn.call(window.XiaolihuaNative));
}

/** 使用系統外部瀏覽器或對應 App 開啟安全的 https 網址 */
export function openExternalAndroidUrl(url: string): boolean {
  const fn = window.XiaolihuaNative?.openExternalUrl;
  if (typeof fn !== "function") return false;
  try {
    return Boolean(fn.call(window.XiaolihuaNative, url));
  } catch {
    return false;
  }
}

/** 取出由通知點擊啟動 App 時攜帶的目標日期（YYYY-MM-DD） */
export function consumeAndroidLaunchDate(): string | null {
  const fn = window.XiaolihuaNative?.consumeLaunchDate;
  if (typeof fn !== "function") return null;
  const val = fn.call(window.XiaolihuaNative);
  return val && val.trim() ? val.trim() : null;
}

/** 取出由通知點擊啟動 App 時攜帶的目標分頁（calendar/clock/notes/steps） */
export function consumeAndroidLaunchTab(): string | null {
  const fn = window.XiaolihuaNative?.consumeLaunchTab;
  if (typeof fn !== "function") return null;
  const val = fn.call(window.XiaolihuaNative);
  return val && val.trim() ? val.trim() : null;
}

/** 觸發原生 AlarmManager 重排全部啟用中的鬧鐘 */
export function rescheduleAndroidAlarms(): boolean {
  const fn = window.XiaolihuaNative?.rescheduleAlarms;
  if (typeof fn !== "function") return false;
  try {
    fn.call(window.XiaolihuaNative);
    return true;
  } catch {
    return false;
  }
}

/** 讀取已觸發的單次鬧鐘 ID 陣列（同步寫回 SQLite enabled=0 後需再呼叫 clearAndroidFiredOneShotAlarmIds） */
export function getAndroidFiredOneShotAlarmIds(): string[] {
  const fn = window.XiaolihuaNative?.getFiredOneShotAlarmIds;
  if (typeof fn !== "function") return [];
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative)) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** 清除已同步完成的單次鬧鐘觸發紀錄 */
export function clearAndroidFiredOneShotAlarmIds(): boolean {
  const fn = window.XiaolihuaNative?.clearFiredOneShotAlarmIds;
  if (typeof fn !== "function") return false;
  try {
    return Boolean(fn.call(window.XiaolihuaNative));
  } catch {
    return false;
  }
}

/** 預約原生倒數計時器到期通知 */
export function scheduleAndroidTimer(endEpochMs: number, label: string): boolean {
  const fn = window.XiaolihuaNative?.scheduleTimer;
  if (typeof fn !== "function") return false;
  try {
    return Boolean(fn.call(window.XiaolihuaNative, endEpochMs, label));
  } catch {
    return false;
  }
}

/** 取消原生倒數計時器到期通知 */
export function cancelAndroidTimer(): boolean {
  const fn = window.XiaolihuaNative?.cancelTimer;
  if (typeof fn !== "function") return false;
  try {
    return Boolean(fn.call(window.XiaolihuaNative));
  } catch {
    return false;
  }
}

/** 以備份還原的每日計步歷史覆寫原生 SharedPreferences 快取（避免重開 App 蓋掉還原資料） */
export function replaceAndroidStepsHistory(
  records: readonly { date: string; steps: number }[]
): boolean {
  const fn = window.XiaolihuaNative?.replaceStepsHistoryFromBackup;
  if (typeof fn !== "function") return false;
  try {
    const history: Record<string, number> = {};
    for (const r of records) {
      if (r.date && Number.isFinite(r.steps) && r.steps >= 0) {
        history[r.date] = Math.trunc(r.steps);
      }
    }
    return Boolean(fn.call(window.XiaolihuaNative, JSON.stringify(history)));
  } catch {
    return false;
  }
}

/** 查詢 Android 硬體計步感測器與權限狀態 */
export function getAndroidStepCounterStatus(): StepCounterStatusResult {
  const fn = window.XiaolihuaNative?.getStepCounterStatus;
  if (typeof fn !== "function") {
    return {
      available: false,
      sensorSupported: false,
      permissionGranted: false,
      todaySteps: 0,
    };
  }
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative)) as Partial<StepCounterStatusResult>;
    return {
      available: true,
      sensorSupported: Boolean(parsed.sensorSupported),
      permissionGranted: Boolean(parsed.permissionGranted),
      todaySteps: typeof parsed.todaySteps === "number" ? parsed.todaySteps : 0,
      baselineReady: Boolean(parsed.baselineReady),
      sensorType: typeof parsed.sensorType === "string" ? parsed.sensorType : undefined,
    };
  } catch {
    return {
      available: true,
      sensorSupported: false,
      permissionGranted: false,
      todaySteps: 0,
    };
  }
}

/** 請求 Android 10+ 身體活動權限（ACTIVITY_RECOGNITION） */
export function requestAndroidActivityPermission(): boolean {
  const fn = window.XiaolihuaNative?.requestActivityPermission;
  if (typeof fn !== "function") return false;
  return Boolean(fn.call(window.XiaolihuaNative));
}

/** 立即觸發原生計步快照並取回近 60 天步數歷史 map */
export function syncAndroidStepsNow(): StepSyncResult {
  const fn = window.XiaolihuaNative?.syncStepsNow;
  if (typeof fn !== "function") {
    return { available: false, ok: false, todayKey: "", todaySteps: 0, history: {}, error: null };
  }
  try {
    const parsed = JSON.parse(fn.call(window.XiaolihuaNative)) as Partial<StepSyncResult>;
    return {
      available: true,
      ok: Boolean(parsed.ok),
      todayKey: typeof parsed.todayKey === "string" ? parsed.todayKey : "",
      todaySteps: typeof parsed.todaySteps === "number" ? parsed.todaySteps : 0,
      baselineReady: Boolean(parsed.baselineReady),
      sensorType: typeof parsed.sensorType === "string" ? parsed.sensorType : undefined,
      history:
        parsed.history && typeof parsed.history === "object"
          ? (parsed.history as Record<string, number>)
          : {},
      error: parsed.error ?? null,
    };
  } catch (err) {
    return {
      available: true,
      ok: false,
      todayKey: "",
      todaySteps: 0,
      history: {},
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 透過 Android FileProvider 匯出檔案至私有 backups/ 並喚起系統分享（零額外權限） */
export function exportAndShareAndroidFile(
  filename: string,
  mimeType: string,
  content: string
): NativeShareExportResult {
  const fn = window.XiaolihuaNative?.exportAndShareFile;
  if (typeof fn !== "function") {
    return { available: false, ok: false, filename: null, error: null };
  }
  try {
    const parsed = JSON.parse(
      fn.call(window.XiaolihuaNative, filename, mimeType, content)
    ) as Partial<NativeShareExportResult>;
    return {
      available: true,
      ok: Boolean(parsed.ok),
      filename: parsed.filename ?? null,
      error: parsed.error ?? null,
    };
  } catch (err) {
    return {
      available: true,
      ok: false,
      filename: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 透過 Android CalendarContract ACTION_INSERT 開啟 Google／系統日曆預填行程（零額外權限） */
export function addEventToAndroidCalendar(params: {
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  note: string;
}): NativeCalendarInsertResult {
  const fn = window.XiaolihuaNative?.addEventToDeviceCalendar;
  if (typeof fn !== "function") {
    return { available: false, ok: false, reason: null };
  }
  try {
    const parsed = JSON.parse(
      fn.call(
        window.XiaolihuaNative,
        params.title,
        params.date,
        params.startTime ?? "",
        params.endTime ?? "",
        params.allDay,
        params.note
      )
    ) as Partial<NativeCalendarInsertResult>;
    return {
      available: true,
      ok: Boolean(parsed.ok),
      reason: parsed.reason ?? null,
    };
  } catch {
    return { available: true, ok: false, reason: "failed" };
  }
}

/** 行程寫入／變更／刪除後統一同步原生提醒與桌面小工具（對齊 docs/02 第 4 節） */
export function syncNativeAfterEventChange(): {
  reminders: ReminderRescheduleResult;
  widgets: WidgetBridgeResult;
} {
  const reminders = rescheduleAndroidReminders();
  const widgets = refreshAndroidWidgets();
  return { reminders, widgets };
}

/** 向 Rust 後端查詢 tauri-plugin-sql 預期之 SQLite 檔案路徑 */
export async function getRustSqlitePath(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string>("get_sqlite_db_path");
  } catch {
    return null;
  }
}
