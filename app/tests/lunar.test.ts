// 農曆、節氣與建除十二神宜忌單元測試（對齊 docs/03 基準表與 2074–2100 修正驗證）

import { describe, expect, it } from "vitest";
import {
  LUNAR_INFO,
  ganzhiDay,
  leapMonth,
  lunarCellLabel,
  lunarLabel,
  solarTermOf,
  toLunar,
  yijiOf,
} from "../src/lib/lunar";

describe("LUNAR_INFO 資料表完整性", () => {
  it("精確收錄 201 筆（1900–2100），無原型多餘重複項目", () => {
    expect(LUNAR_INFO.length).toBe(201);
  });

  it("2074–2100 修正後閏月編碼正確", () => {
    expect(LUNAR_INFO[2074 - 1900]).toBe(0x0b6a6);
    expect(leapMonth(2074)).toBe(6);
    expect(LUNAR_INFO[2085 - 1900]).toBe(0x14b55);
    expect(leapMonth(2085)).toBe(5);
    expect(LUNAR_INFO[2100 - 1900]).toBe(0x0d520);
    expect(leapMonth(2100)).toBe(0);
  });
});

describe("docs/03 驗證基準表", () => {
  it("2026-02-17 為正月初一（春節）", () => {
    const l = toLunar(new Date(2026, 1, 17));
    expect(l).toEqual({ year: 2026, month: 1, day: 1, isLeap: false });
    expect(lunarLabel(l!)).toBe("正月初一");
    expect(lunarCellLabel(l!)).toBe("正月");
  });

  it("2026-06-19 為五月初五（端午節）", () => {
    const l = toLunar(new Date(2026, 5, 19));
    expect(l).toEqual({ year: 2026, month: 5, day: 5, isLeap: false });
    expect(lunarLabel(l!)).toBe("五月初五");
  });

  it("2026-09-25 為八月十五（中秋節）", () => {
    const l = toLunar(new Date(2026, 8, 25));
    expect(l).toEqual({ year: 2026, month: 8, day: 15, isLeap: false });
    expect(lunarLabel(l!)).toBe("八月十五");
  });

  it("2026-12-29 為冬月廿一（原型當日）", () => {
    const l = toLunar(new Date(2026, 11, 29));
    expect(l).toEqual({ year: 2026, month: 11, day: 21, isLeap: false });
    expect(lunarLabel(l!)).toBe("冬月廿一");
    expect(lunarCellLabel(l!)).toBe("廿一");
  });

  it("2027-01-01 為 2026 年冬月廿四（跨年農曆年未換）", () => {
    const l = toLunar(new Date(2027, 0, 1));
    expect(l).toEqual({ year: 2026, month: 11, day: 24, isLeap: false });
  });

  it("2027-02-06 為 2027 年正月初一（春節）", () => {
    const l = toLunar(new Date(2027, 1, 6));
    expect(l).toEqual({ year: 2027, month: 1, day: 1, isLeap: false });
  });
});

describe("閏月、除夕與邊界情況", () => {
  it("2025 閏六月前後日正確", () => {
    expect(toLunar(new Date(2025, 6, 24))).toEqual({
      year: 2025,
      month: 6,
      day: 30,
      isLeap: false,
    });
    const leapFirst = toLunar(new Date(2025, 6, 25));
    expect(leapFirst).toEqual({
      year: 2025,
      month: 6,
      day: 1,
      isLeap: true,
    });
    expect(lunarCellLabel(leapFirst!)).toBe("閏六月");
  });

  it("2028 閏五月初一正確", () => {
    expect(toLunar(new Date(2028, 5, 23))).toEqual({
      year: 2028,
      month: 5,
      day: 1,
      isLeap: true,
    });
  });

  it("2026 與 2027 除夕（農曆臘月廿九）正確", () => {
    expect(toLunar(new Date(2026, 1, 16))).toEqual({
      year: 2025,
      month: 12,
      day: 29,
      isLeap: false,
    });
    expect(toLunar(new Date(2027, 1, 5))).toEqual({
      year: 2026,
      month: 12,
      day: 29,
      isLeap: false,
    });
  });

  it("1900 基準與 2100 上界正常，超出範圍回傳 null 不拋錯", () => {
    expect(toLunar(new Date(1900, 0, 31))).toEqual({
      year: 1900,
      month: 1,
      day: 1,
      isLeap: false,
    });
    expect(toLunar(new Date(1899, 11, 31))).toBeNull();
    const end2100 = toLunar(new Date(2100, 11, 31));
    expect(end2100).not.toBeNull();
    expect(end2100!.year).toBe(2100);
    expect(toLunar(new Date(2101, 4, 1))).toBeNull();
  });

  it("2074–2100 區間換算與連續日遞增一致", () => {
    const d1 = toLunar(new Date(2074, 6, 24));
    const d2 = toLunar(new Date(2074, 6, 25));
    expect(d1).not.toBeNull();
    expect(d2).not.toBeNull();
    // 2074-07-24 為閏六月初一（0x0b6a6 閏六月）
    expect(d1).toEqual({ year: 2074, month: 6, day: 1, isLeap: true });
    expect(d2).toEqual({ year: 2074, month: 6, day: 2, isLeap: true });
  });
});

describe("節氣與建除十二神宜忌", () => {
  it("2026 清明、夏至、冬至節氣正確", () => {
    expect(solarTermOf(new Date(2026, 3, 5))).toBe("清明");
    expect(solarTermOf(new Date(2026, 5, 21))).toBe("夏至");
    expect(solarTermOf(new Date(2026, 11, 22))).toBe("冬至");
  });

  it("2026 雨水已依台灣交節時刻校正為 2/18（2/19 不重複）", () => {
    expect(solarTermOf(new Date(2026, 1, 18))).toBe("雨水");
    expect(solarTermOf(new Date(2026, 1, 19))).toBeNull();
  });

  it("節氣校正表 overrides 優先於公式", () => {
    expect(solarTermOf(new Date(2026, 3, 4), { "2026-04-04": "清明" })).toBe("清明");
    expect(solarTermOf(new Date(2026, 3, 5), { "2026-04-05": "" })).toBeNull();
  });

  it("1949-10-01 為甲子日，宜忌回傳完整欄位", () => {
    expect(ganzhiDay(new Date(1949, 9, 1)).label).toBe("甲子日");
    const sampleDate = new Date(2026, 11, 29);
    const lunar = toLunar(sampleDate);
    const yiji = yijiOf(sampleDate, lunar);
    expect(yiji).not.toBeNull();
    expect(yiji!.yi.length).toBeGreaterThan(0);
    expect(yiji!.ji.length).toBeGreaterThan(0);
    expect(yijiOf(sampleDate, null)).toBeNull();
  });
});
