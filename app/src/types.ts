// 《小狸花陪你過日子》共用型別定義（v0.8.0）

/** 應用程式底部導覽列四大分頁識別碼 */
export type AppTabId = "calendar" | "clock" | "notes" | "steps";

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

/** 天氣地點名稱（支援台灣 368 鄉鎮市區、舊版縣市名、海外熱門城市與自訂搜尋地點） */
export type WeatherCity = string;

/** 線上搜尋的自訂全球天氣地點座標 */
export interface WeatherCustomLocation {
  name: string;
  lat: number;
  lon: number;
  country?: string;
}

/** 主頁可自訂排序與顯示／隱藏的區塊識別碼 */
export type HomeBlockId = "hero" | "weather" | "calendar" | "dayPanel";

/** 單一主頁區塊配置 */
export interface HomeBlockConfig {
  id: HomeBlockId;
  visible: boolean;
}

/** 國曆循環頻率 */
export type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly";

/** 國曆循環規則（存於 events.recurrence JSON 欄位） */
export interface RecurrenceRule {
  freq: RecurrenceFreq;
  /** 間隔（例如每 2 天、每 2 週），預設 1 */
  interval?: number;
  /** 每週循環指定的星期（0=週日 .. 6=週六） */
  byWeekday?: number[];
  /** 結束日期 YYYY-MM-DD（含當天），與 count 擇一 */
  until?: string | null;
  /** 總重複次數（從起始日計起），與 until 擇一 */
  count?: number | null;
}

/** 循環行程單日覆寫狀態 */
export type EventOverrideStatus = "normal" | "done" | "skipped";

/** 循環行程單日覆寫資料（對應 SQLite event_overrides 表） */
export interface EventOverride {
  event_id: string;
  /** 被覆寫的發生日期 YYYY-MM-DD */
  occurrence_date: string;
  status: EventOverrideStatus;
  title: string | null;
  start_time: string | null;
  end_time: string | null;
  all_day: number | null;
  reminder_minutes: ReminderMinutes | undefined;
  category: EventCategory | null;
  note: string | null;
  updated_at: string;
}

/** 行程資料表對應型別（對應 SQLite events 表） */
export interface CalendarEvent {
  id: string;
  title: string;
  /** 本地日期 YYYY-MM-DD（循環行程為起始日） */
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
  /** 國曆重複規則 JSON（null 代表單次行程） */
  recurrence: string | null;
  created_at: string;
  updated_at: string;
}

/** 展開後的單日行程實例（供月曆當日面板渲染與編輯刪除使用） */
export interface CalendarEventInstance extends CalendarEvent {
  /** 是否由循環行程展開而來 */
  is_recurring: boolean;
  /** 原始循環主筆行程的起始日（單次行程等於 date） */
  series_start_date: string;
  /** 是否有套用單日覆寫 */
  has_override: boolean;
}

/** 鬧鐘提示音模式 */
export type AlarmSoundMode = "default" | "meow" | "vibrate";

/** 鬧鐘類型（一般或吃藥專用模板） */
export type AlarmTemplateType = "general" | "medicine";

/** 鬧鐘資料表對應型別（對應 SQLite alarms 表） */
export interface AlarmRecord {
  id: string;
  label: string;
  /** 0–23 */
  hour: number;
  /** 0–59 */
  minute: number;
  /** 重複星期陣列 JSON 字串，如 "[1,2,3,4,5]"；空陣列 "[]" 代表單次 */
  days_of_week: string;
  /** 0 或 1 */
  enabled: number;
  /** 貪睡分鐘數（如 5、10、15） */
  snooze_minutes: number;
  sound_mode: AlarmSoundMode;
  template_type: AlarmTemplateType;
  created_at: string;
  updated_at: string;
}

/** 記事本柔和紙張色卡 */
export type NoteColor = "cream" | "rose" | "sage" | "sky" | "butter";

/** 記事本內容模式 */
export type NoteMode = "text" | "checklist";

/** 記事本待辦核取清單項目 */
export interface NoteChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

/** 記事本圖片附件（對應 SQLite note_attachments 表） */
export interface NoteAttachment {
  id: string;
  note_id: string;
  mime: string;
  /** Canvas 壓縮後的 data URL（jpeg） */
  data_url: string;
  width: number;
  height: number;
  created_at: string;
}

/** 記事本資料表對應型別（對應 SQLite notes 表） */
export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  mode: NoteMode;
  /** NoteChecklistItem[] 的 JSON 字串 */
  checklist_json: string;
  color: NoteColor;
  /** 0 或 1 */
  pinned: number;
  created_at: string;
  updated_at: string;
  /** 查詢時附帶的圖片附件陣列（不存於 notes 表本體） */
  attachments?: NoteAttachment[];
}

/** 每日計步紀錄（對應 SQLite daily_steps 表） */
export interface DailyStepRecord {
  /** YYYY-MM-DD */
  date: string;
  steps: number;
  goal: number;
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
  weather_custom_location: WeatherCustomLocation | null;
  muted: boolean;
  reduce_motion: boolean;
  default_reminder_minutes: ReminderMinutes;
  home_layout: HomeBlockConfig[];
  /** 每日步數目標（預設 6000 步） */
  step_goal: number;
  /** 世界時鐘顯示的 IANA 時區清單 */
  world_clocks: string[];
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
