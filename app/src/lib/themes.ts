// 12 個月主題與背景 SVG 靜態載入工具

import monthThemesJson from "../data/month-themes.json";
import type { MonthTheme } from "../types";

import month01 from "../assets/backgrounds/month-01.svg";
import month02 from "../assets/backgrounds/month-02.svg";
import month03 from "../assets/backgrounds/month-03.svg";
import month04 from "../assets/backgrounds/month-04.svg";
import month05 from "../assets/backgrounds/month-05.svg";
import month06 from "../assets/backgrounds/month-06.svg";
import month07 from "../assets/backgrounds/month-07.svg";
import month08 from "../assets/backgrounds/month-08.svg";
import month09 from "../assets/backgrounds/month-09.svg";
import month10 from "../assets/backgrounds/month-10.svg";
import month11 from "../assets/backgrounds/month-11.svg";
import month12 from "../assets/backgrounds/month-12.svg";

interface MonthThemesFile {
  months: MonthTheme[];
}

/** 1–12 月主題清單 */
export const MONTH_THEMES: readonly MonthTheme[] = (
  monthThemesJson as unknown as MonthThemesFile
).months;

/** 1–12 月背景 SVG URL 對應表 */
const MONTH_BG_URLS: readonly string[] = [
  month01,
  month02,
  month03,
  month04,
  month05,
  month06,
  month07,
  month08,
  month09,
  month10,
  month11,
  month12,
];

/** 依 0-based 月份索引（0 = 1 月）取得主題設定 */
export function getMonthTheme(monthIndex: number): MonthTheme {
  const idx = ((monthIndex % 12) + 12) % 12;
  return MONTH_THEMES[idx];
}

/** 依 0-based 月份索引（0 = 1 月）取得背景 SVG URL */
export function getMonthBackgroundUrl(monthIndex: number): string {
  const idx = ((monthIndex % 12) + 12) % 12;
  return MONTH_BG_URLS[idx];
}
