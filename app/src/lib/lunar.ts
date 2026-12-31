// 農曆、二十四節氣與建除十二神宜忌演算法（1900–2100）
// 移植自原型演算法並修正原型 LUNAR_INFO 在 2074–2100（index 174–200）錯位重複的錯誤，
// 本檔嚴格收錄 201 筆（1900–2100）。超出支援範圍時 toLunar() 回傳 null，確保 UI 不 crash。

import type { LunarDate, YijiInfo } from "../types";
import { LUNAR_MAX_YEAR, LUNAR_MIN_YEAR } from "./constants";

/**
 * 1900–2100 農曆年編碼表（精確 201 筆）
 * 位元結構：
 * - bits 0–3 (0x0000f)：閏月月份（0 = 無閏月）
 * - bits 4–15 (0x0fff0)：正月至臘月大小（1 = 30 天，0 = 29 天）
 * - bit 16 (0x10000)：閏月大小（1 = 30 天，0 = 29 天）
 * index 0..173（1900–2073）保留原型表；index 174..200（2074–2100）依標準資料修正。
 */
export const LUNAR_INFO: readonly number[] = [
  // 1900–1909
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  // 1910–1919
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  // 1920–1929
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  // 1930–1939
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  // 1940–1949
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  // 1950–1959
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  // 1960–1969
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  // 1970–1979
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  // 1980–1989
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  // 1990–1999
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0,
  // 2000–2009
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  // 2010–2019
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  // 2020–2029
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  // 2030–2039
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  // 2040–2049
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  // 2050–2059
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06aa0, 0x1a6c4, 0x0aae0,
  // 2060–2069
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  // 2070–2073（保留原型）＋ 2074–2079（已修正）
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  // 2080–2089（已修正）
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  // 2090–2099（已修正）
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  // 2100（已修正）
  0x0d520,
];

const LUNAR_MONTHS = [
  "正月", "二月", "三月", "四月", "五月", "六月",
  "七月", "八月", "九月", "十月", "冬月", "臘月",
] as const;

const LUNAR_DAYS = [
  "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十",
] as const;

/** 24 節氣表：名稱、月份（1–12）、壽星公式 21 世紀係數 */
const SOLAR_TERMS: readonly (readonly [string, number, number])[] = [
  ["小寒", 1, 5.4055], ["大寒", 1, 20.12],
  ["立春", 2, 3.87], ["雨水", 2, 18.73],
  ["驚蟄", 3, 5.63], ["春分", 3, 20.646],
  ["清明", 4, 4.81], ["穀雨", 4, 20.1],
  ["立夏", 5, 5.52], ["小滿", 5, 21.04],
  ["芒種", 6, 5.678], ["夏至", 6, 21.37],
  ["小暑", 7, 7.108], ["大暑", 7, 22.83],
  ["立秋", 8, 7.5], ["處暑", 8, 23.13],
  ["白露", 9, 7.646], ["秋分", 9, 23.042],
  ["寒露", 10, 8.318], ["霜降", 10, 23.438],
  ["立冬", 11, 7.438], ["小雪", 11, 22.36],
  ["大雪", 12, 7.18], ["冬至", 12, 21.94],
];

/**
 * 節氣年度校正表插槽（鍵為 YYYY-MM-DD，值為節氣名稱）
 * 壽星公式在閏年邊界可能有 ±1 日誤差，日後可依中央氣象署公布日期填入微調。
 */
export const SOLAR_TERM_OVERRIDES: Record<string, string> = {
  // 2026 雨水交節為台灣時間 2026-02-18 23:52，壽星公式偏差 +1 日
  "2026-02-18": "雨水",
  "2026-02-19": "",
};

const STEMS = "甲乙丙丁戊己庚辛壬癸";
const BRANCHES = "子丑寅卯辰巳午未申酉戌亥";

const JIANCHU: readonly { n: string; yi: string; ji: string }[] = [
  { n: "建日", yi: "出行、會友、就職", ji: "開倉、動土" },
  { n: "除日", yi: "掃除、就醫、解除", ji: "嫁娶、遠行" },
  { n: "滿日", yi: "祭祀、祈福、開市", ji: "動土、安葬" },
  { n: "平日", yi: "修造、出行、平整", ji: "祭祀、嫁娶" },
  { n: "定日", yi: "嫁娶、訂盟、納采", ji: "訴訟、遠行" },
  { n: "執日", yi: "祭祀、修造、捕捉", ji: "開市、搬家" },
  { n: "破日", yi: "拆除、就醫、破屋", ji: "嫁娶、開市、出行" },
  { n: "危日", yi: "祭祀、祈福、安床", ji: "登高、動土、遠行" },
  { n: "成日", yi: "開市、嫁娶、出行、入學", ji: "訴訟" },
  { n: "收日", yi: "收穫、納財、入倉", ji: "出行、安葬" },
  { n: "開日", yi: "開市、出行、求職、嫁娶", ji: "安葬、動土" },
  { n: "閉日", yi: "祭祀、安葬、修補", ji: "開市、出行、嫁娶" },
];

const MS_PER_DAY = 86_400_000;
/** 農曆 1900 年正月初一對應的 UTC 日基準 */
const BASE_UTC_MS = Date.UTC(1900, 0, 31);
/** 支援上限 2100-12-31 的 UTC 日基準 */
const MAX_UTC_MS = Date.UTC(2100, 11, 31);

/** 將本地日期轉為 YYYY-MM-DD 字串 */
export function formatDateKey(date: Date): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 回傳增減 n 天後的新本地日期物件 */
export function addDays(date: Date, n: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
}

/** 取得某農曆年的閏月月份（1–12），無閏月回傳 0 */
export function leapMonth(year: number): number {
  if (year < LUNAR_MIN_YEAR || year > LUNAR_MAX_YEAR) return 0;
  return LUNAR_INFO[year - LUNAR_MIN_YEAR] & 0xf;
}

/** 取得某農曆年閏月天數（29 或 30），無閏月回傳 0 */
export function leapDays(year: number): number {
  if (!leapMonth(year)) return 0;
  return LUNAR_INFO[year - LUNAR_MIN_YEAR] & 0x10000 ? 30 : 29;
}

/** 取得某農曆年非閏月 m（1–12）的天數（29 或 30） */
export function lunarMonthDays(year: number, month: number): number {
  if (year < LUNAR_MIN_YEAR || year > LUNAR_MAX_YEAR) return 29;
  return LUNAR_INFO[year - LUNAR_MIN_YEAR] & (0x10000 >> month) ? 30 : 29;
}

/** 取得某農曆年的總天數 */
export function lunarYearDays(year: number): number {
  if (year < LUNAR_MIN_YEAR || year > LUNAR_MAX_YEAR) return 0;
  const info = LUNAR_INFO[year - LUNAR_MIN_YEAR];
  let sum = 348;
  for (let mask = 0x8000; mask > 0x8; mask >>= 1) {
    sum += info & mask ? 1 : 0;
  }
  return sum + leapDays(year);
}

/**
 * 將本地國曆日期換算為農曆日期
 * 使用 Date.UTC(y, m, d) 計算日差，避免裝置時區與日光節約時間造成偏移。
 * 超出 1900-01-31 ～ 2100-12-31 範圍時回傳 null，不拋錯。
 */
export function toLunar(date: Date): LunarDate | null {
  const targetUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  if (targetUtc < BASE_UTC_MS || targetUtc > MAX_UTC_MS) {
    return null;
  }

  let offset = Math.floor((targetUtc - BASE_UTC_MS) / MS_PER_DAY);
  let y = LUNAR_MIN_YEAR;
  let temp = 0;

  for (; y <= LUNAR_MAX_YEAR && offset > 0; y++) {
    temp = lunarYearDays(y);
    offset -= temp;
  }
  if (offset < 0) {
    offset += temp;
    y--;
  }

  const lm = leapMonth(y);
  let isLeap = false;
  let m = 1;

  for (; m < 13 && offset > 0; m++) {
    if (lm > 0 && m === lm + 1 && !isLeap) {
      --m;
      isLeap = true;
      temp = leapDays(y);
    } else {
      temp = lunarMonthDays(y, m);
    }
    if (isLeap && m === lm + 1) {
      isLeap = false;
    }
    offset -= temp;
  }

  if (offset === 0 && lm > 0 && m === lm + 1) {
    if (isLeap) {
      isLeap = false;
    } else {
      isLeap = true;
      --m;
    }
  }
  if (offset < 0) {
    offset += temp;
    --m;
  }

  return { year: y, month: m, day: offset + 1, isLeap };
}

/** 完整農曆標籤，如「冬月廿一」、「閏六月初一」 */
export function lunarLabel(lunar: LunarDate): string {
  return `${lunar.isLeap ? "閏" : ""}${LUNAR_MONTHS[lunar.month - 1]}${LUNAR_DAYS[lunar.day - 1]}`;
}

/** 月曆格內精簡農曆標籤：初一顯示月份名（如「冬月」／「閏六月」），其餘顯示日名 */
export function lunarCellLabel(lunar: LunarDate): string {
  if (lunar.day === 1) {
    return `${lunar.isLeap ? "閏" : ""}${LUNAR_MONTHS[lunar.month - 1]}`;
  }
  return LUNAR_DAYS[lunar.day - 1];
}

/**
 * 查詢二十四節氣名稱（壽星公式 21 世紀係數＋校正表覆寫）
 * @param overrides 可選校正表（預設使用 SOLAR_TERM_OVERRIDES）
 */
export function solarTermOf(
  date: Date,
  overrides: Readonly<Record<string, string>> = SOLAR_TERM_OVERRIDES
): string | null {
  const key = formatDateKey(date);
  if (Object.prototype.hasOwnProperty.call(overrides, key)) {
    return overrides[key] || null;
  }

  const fullYear = date.getFullYear();
  if (fullYear < 2000 || fullYear > 2099) {
    return null;
  }

  const y = fullYear % 100;
  const m = date.getMonth() + 1;
  const d = date.getDate();

  for (const [name, termMonth, coeff] of SOLAR_TERMS) {
    if (termMonth !== m) continue;
    const day = Math.floor(y * 0.2422 + coeff) - Math.floor(y / 4);
    if (day === d) return name;
  }
  return null;
}

/** 計算干支日（以 1949-10-01 為甲子日基準取 60 循環） */
export function ganzhiDay(date: Date): {
  stem: string;
  branch: string;
  branchIdx: number;
  label: string;
} {
  const diff = Math.floor(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(1949, 9, 1)) /
      MS_PER_DAY
  );
  const idx = ((diff % 60) + 60) % 60;
  const stem = STEMS[idx % 10];
  const branch = BRANCHES[idx % 12];
  return {
    stem,
    branch,
    branchIdx: idx % 12,
    label: `${stem}${branch}日`,
  };
}

/** 依建除十二神推算簡化版宜忌（民俗參考） */
export function yijiOf(date: Date, lunar: LunarDate | null): YijiInfo | null {
  if (!lunar) return null;
  const gz = ganzhiDay(date);
  // 正月建寅（index 2）
  const monthBranch = (lunar.month + 1) % 12;
  const jc = JIANCHU[((gz.branchIdx - monthBranch) % 12 + 12) % 12];
  return {
    ganzhi: gz.label,
    name: jc.n,
    yi: jc.yi,
    ji: jc.ji,
  };
}
