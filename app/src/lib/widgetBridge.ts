// 原生 Android AppWidget 與 SQLite 診斷橋接模組（M5 前置 Spike）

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

interface XiaolihuaNativeInterface {
  refreshWidgets?: () => string;
  inspectSqliteForWidget?: () => string;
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

function unavailableResult(): WidgetBridgeResult {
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
    return unavailableResult();
  }
  return parseNativeResult(fn.call(window.XiaolihuaNative));
}

/** 僅檢查原生 Kotlin 端讀取 Tauri SQLite 的狀態（不修改資料） */
export function inspectAndroidWidgetSqlite(): WidgetBridgeResult {
  const fn = window.XiaolihuaNative?.inspectSqliteForWidget;
  if (typeof fn !== "function") {
    return unavailableResult();
  }
  return parseNativeResult(fn.call(window.XiaolihuaNative));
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
