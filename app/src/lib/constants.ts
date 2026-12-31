// 《小狸花陪你過日子》全域常數與規格校準值
// 本檔案集中管理規格書與原型之間的定案調整，供 M1–M6 共用

import type { AppSettings, FontSizeKey } from "../types";
import { cloneDefaultHomeLayout } from "./layout";

/** 正式 App 名稱（全 App 統一，對齊 README 決策紀錄） */
export const APP_NAME = "小狸花陪你過日子";

/** 英文副標 */
export const APP_SUBTITLE = "LIHUA CAT CALENDAR";

/** 應用程式語意化版本號（對齊 package.json 與 tauri.conf.json） */
export const APP_VERSION = "0.7.1";

/** SQLite 資料庫檔名 */
export const SQLITE_DB_NAME = "sqlite:xiaolihua.db";

/**
 * 字體三段縮放倍率
 * 依 docs/01-功能規格.md 第 4 節定案：標準 1.0×、大 1.15×、特大 1.3×
 * （取代原型暫用之 1 / 1.16 / 1.32）
 */
export const FONT_SCALES: Record<FontSizeKey, number> = {
  standard: 1.0,
  large: 1.15,
  xlarge: 1.3,
};

/** 字體三段中文顯示標籤 */
export const FONT_LABELS: Record<FontSizeKey, string> = {
  standard: "標準",
  large: "大",
  xlarge: "特大",
};

/**
 * 冷天貓咪反應溫度閾值（°C）
 * 依 docs/04-天氣模組.md 第 5 節定案：<= 12°C
 * （取代原型暫用之 <= 14°C，預留供 M4 天氣模組直接引用）
 */
export const COLD_TEMP_THRESHOLD_C = 12;

/**
 * 主題區地面帶與貓咪站位基準線（CSS px）
 * 依 docs/01-功能規格.md 第 9 節與 docs/05-貓動畫與美術.md 第 8 節定案：
 * 地面帶高 58px、貓腳步線離底 60px、固定按鈕頂離底 50px（保留 10px 間隙）
 */
export const HERO_HEIGHT_PX = 308;
export const GROUND_STRIP_PX = 58;
export const CAT_GROUND_PX = 60;

/** 水平滑動翻月門檻（px） */
export const SWIPE_THRESHOLD_PX = 56;

/** 預設設定值（對齊 docs/02-架構設計.md settings 表註解） */
export const DEFAULT_SETTINGS: AppSettings = {
  font_size: "standard",
  week_start: 0,
  show_yiji: true,
  show_lunar: true,
  show_terms: true,
  weather_city: "台南",
  muted: false,
  reduce_motion: false,
  default_reminder_minutes: 10,
  home_layout: cloneDefaultHomeLayout(),
};

/** 星期中文名稱（index 0 = 日） */
export const WEEK_LABELS = ["日", "一", "二", "三", "四", "五", "六"] as const;

/** 支援的農曆年份範圍 */
export const LUNAR_MIN_YEAR = 1900;
export const LUNAR_MAX_YEAR = 2100;
