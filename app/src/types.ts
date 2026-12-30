// 《小狸花陪你過日子》共用型別定義

/** 字體大小三段設定鍵值 */
export type FontSizeKey = "standard" | "large" | "xlarge";

/** 行程分類鍵值 */
export type EventCategory = "family" | "health" | "work" | "other";

/** 提醒提前分鐘數（null 表示不提醒，0 表示當時提醒） */
export type ReminderMinutes = null | 0 | 10 | 60 | 1440;

/** 假日／民俗日／補假／補班類型 */
export type HolidayType = "national" | "folk" | "makeup" | "workday";

/** 天氣地點分區 */
export type WeatherRegion = "北部" | "中部" | "南部" | "東部" | "離島" | "海外熱門";

/** 天氣地點名稱（執行期由 cities.json 與 isValidWeatherCity 校驗） */
export type WeatherCity = string;

/** 主頁可自訂排序與顯示／隱藏的區塊識別碼 */
export type HomeBlockId = "hero" | "weather" | "calendar" | "dayPanel";

/** 單一主頁區塊配置 */
export interface HomeBlockConfig {
  id: HomeBlockId;
  visible: boolean;
}

/** 行程資料表對應型別（對應 SQLite events 表） */
export interface CalendarEvent {
  id: string;
  title: string;
  /** 本地日期 YYYY-MM-DD */
  date: string;
  /** HH:mm，全天為 null */
  start_time: string | null;
  /** HH:mm，可為 null */
  end_time: string | null;
  /** 0 或 1 */
  all_day: number;
  reminder_minutes: ReminderMinutes;
  category: EventCategory;
  note: string;
  /** 0 或 1 */
  done: number;
  /** 第二期重複規則 JSON，第一期維持 null */
  recurrence: string | null;
  created_at: string;
  updated_at: string;
}

/** 應用程式設定（對應 SQLite settings 表） */
export interface AppSettings {
  font_size: FontSizeKey;
  /** 0 = 週日，1 = 週一 */
  week_start: 0 | 1;
  show_yiji: boolean;
  show_lunar: boolean;
  show_terms: boolean;
  weather_city: WeatherCity;
  muted: boolean;
  reduce_motion: boolean;
  default_reminder_minutes: ReminderMinutes;
  home_layout: HomeBlockConfig[];
}

/** 假日資料表對應型別（對應 SQLite holidays 表） */
export interface HolidayRecord {
  /** YYYY-MM-DD */
  date: string;
  name: string;
  type: HolidayType;
  /** 1 = 放假，0 = 非放假（如民俗日或補班日） */
  is_holiday: number;
}

/** 天氣快取對應型別（對應 SQLite weather_cache 表） */
export interface WeatherCacheRecord {
  city: string;
  payload: string;
  fetched_at: string;
}

/** 農曆換算結果 */
export interface LunarDate {
  year: number;
  /** 1–12 */
  month: number;
  /** 1–30 */
  day: number;
  isLeap: boolean;
}

/** 建除十二神宜忌推算結果 */
export interface YijiInfo {
  /** 干支日，如「甲子日」 */
  ganzhi: string;
  /** 建除十二神名稱，如「建日」 */
  name: string;
  /** 宜事項 */
  yi: string;
  /** 忌事項 */
  ji: string;
}

/** 月份主題設定（對應 data/month-themes.json） */
export interface MonthTheme {
  month: number;
  title: string;
  episode_ref: string;
  sky: [string, string];
  ground: string;
  particles: string;
  background: string;
}

/** 當日行程統計（供月曆格肉球點與無障礙朗讀使用） */
export interface DayEventCount {
  total: number;
  allDone: boolean;
}

/** 全域 Window 擴充（Tauri v2 執行環境偵測） */
declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}
