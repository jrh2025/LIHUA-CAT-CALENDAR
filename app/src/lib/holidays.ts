// 台灣假日與民俗日查詢模組
// 優先查詢年度 JSON／SQLite holidays 表（含 2025 修法新增假日與公告補假／補班）；
// 若年份超出內建年度表，則回退計算固定假日、清明節氣與非閏月農曆節日（不推算補假）。

import holidays2026 from "../data/holidays-2026.json";
import holidays2027 from "../data/holidays-2027.json";
import type { HolidayRecord, HolidayType, LunarDate } from "../types";
import { addDays, formatDateKey, toLunar } from "./lunar";

interface RawHolidayEntry {
  date: string;
  weekday: string;
  name: string;
  type: string;
  is_holiday: boolean;
  note?: string;
}

interface RawHolidayFile {
  year: number;
  source: string;
  holidays: RawHolidayEntry[];
}

const BUNDLED_HOLIDAY_FILES: RawHolidayFile[] = [
  holidays2026 as RawHolidayFile,
  holidays2027 as RawHolidayFile,
];

/** 內建年度假日表涵蓋的年份集合 */
export const BUNDLED_HOLIDAY_YEARS: ReadonlySet<number> = new Set(
  BUNDLED_HOLIDAY_FILES.map((f) => f.year)
);

function normalizeHolidayType(raw: string): HolidayType {
  if (raw === "national" || raw === "folk" || raw === "makeup" || raw === "workday") {
    return raw;
  }
  return "folk";
}

/** 取得所有內建年度假日紀錄（供首次啟動寫入 SQLite holidays 表） */
export function getBundledHolidays(): HolidayRecord[] {
  const result: HolidayRecord[] = [];
  for (const file of BUNDLED_HOLIDAY_FILES) {
    for (const item of file.holidays) {
      result.push({
        date: item.date,
        name: item.name,
        type: normalizeHolidayType(item.type),
        is_holiday: item.is_holiday ? 1 : 0,
      });
    }
  }
  return result;
}

/** 建立預設假日 Map（供同步渲染或測試使用） */
export function createBundledHolidayMap(): Map<string, HolidayRecord> {
  const map = new Map<string, HolidayRecord>();
  for (const record of getBundledHolidays()) {
    map.set(record.date, record);
  }
  return map;
}

/** 固定國定假日（含 2025 年修法新增：教師節、光復節、行憲紀念日） */
const FIXED_NATIONAL_HOLIDAYS: Record<string, string> = {
  "1-1": "元旦",
  "2-28": "和平紀念日",
  "4-4": "兒童節",
  "5-1": "勞動節",
  "9-28": "教師節",
  "10-10": "國慶日",
  "10-25": "光復節",
  "12-25": "行憲紀念日",
};

/** 依農曆推算的國定假日（僅非閏月） */
const LUNAR_NATIONAL_HOLIDAYS: Record<string, string> = {
  "1-1": "春節",
  "1-2": "初二回娘家",
  "1-3": "春節初三",
  "5-5": "端午節",
  "8-15": "中秋節",
};

/** 依農曆推算的民俗節日（僅非閏月，對齊 docs/03 第 7 節） */
const LUNAR_FOLK_DAYS: Record<string, string> = {
  "1-15": "元宵節",
  "3-23": "媽祖生日",
  "7-7": "七夕",
  "7-15": "中元節",
  "9-9": "重陽節",
  "12-8": "臘八節",
  "12-24": "送神日",
};

/**
 * 查詢指定日期的假日／民俗日資訊
 * @param date 本地日期
 * @param lunar 農曆日期（超界為 null）
 * @param term 節氣名稱（無為 null）
 * @param holidayMap 來自 SQLite 或內建 JSON 的假日表
 * @param coveredYears 假日表涵蓋的年份（預設使用 BUNDLED_HOLIDAY_YEARS）
 */
export function getHolidayForDate(
  date: Date,
  lunar: LunarDate | null,
  term: string | null,
  holidayMap: ReadonlyMap<string, HolidayRecord>,
  coveredYears: ReadonlySet<number> = BUNDLED_HOLIDAY_YEARS
): HolidayRecord | null {
  const dateKey = formatDateKey(date);
  const year = date.getFullYear();

  // 年度資料表涵蓋該年份時，一律以資料表為準（支援補假／補班，避免誤判）
  if (coveredYears.has(year)) {
    return holidayMap.get(dateKey) ?? null;
  }

  // 若 DB 內已有該單日資料（例如未來擴充），亦優先採用
  const direct = holidayMap.get(dateKey);
  if (direct) return direct;

  // 非年度表年份：回退固定假日、清明節氣與非閏月農曆節日（不推算補假）
  const solarKey = `${date.getMonth() + 1}-${date.getDate()}`;
  const fixedName = FIXED_NATIONAL_HOLIDAYS[solarKey];
  if (fixedName) {
    return { date: dateKey, name: fixedName, type: "national", is_holiday: 1 };
  }

  if (term === "清明") {
    return { date: dateKey, name: "清明節", type: "national", is_holiday: 1 };
  }

  if (lunar && !lunar.isLeap) {
    const lunarKey = `${lunar.month}-${lunar.day}`;
    const lunarNational = LUNAR_NATIONAL_HOLIDAYS[lunarKey];
    if (lunarNational) {
      return { date: dateKey, name: lunarNational, type: "national", is_holiday: 1 };
    }
    const lunarFolk = LUNAR_FOLK_DAYS[lunarKey];
    if (lunarFolk) {
      return { date: dateKey, name: lunarFolk, type: "folk", is_holiday: 0 };
    }
  }

  // 除夕：隔天為非閏月農曆正月初一
  const nextLunar = toLunar(addDays(date, 1));
  if (nextLunar && nextLunar.month === 1 && nextLunar.day === 1 && !nextLunar.isLeap) {
    return { date: dateKey, name: "除夕", type: "national", is_holiday: 1 };
  }

  return null;
}
