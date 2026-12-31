// 台灣假日與民俗日查詢測試

import { describe, expect, it } from "vitest";
import {
  createBundledHolidayMap,
  getHolidayForDate,
} from "../src/lib/holidays";
import { solarTermOf, toLunar } from "../src/lib/lunar";

describe("年度 JSON 假日表（2026、2027）", () => {
  const holidayMap = createBundledHolidayMap();

  it("包含 2025 修法新增國定假日（教師節、光復節、行憲紀念日）", () => {
    const teacher = getHolidayForDate(
      new Date(2026, 8, 28),
      toLunar(new Date(2026, 8, 28)),
      solarTermOf(new Date(2026, 8, 28)),
      holidayMap
    );
    expect(teacher?.name).toBe("教師節");
    expect(teacher?.type).toBe("national");
    expect(teacher?.is_holiday).toBe(1);

    const retro = getHolidayForDate(
      new Date(2026, 9, 25),
      toLunar(new Date(2026, 9, 25)),
      solarTermOf(new Date(2026, 9, 25)),
      holidayMap
    );
    expect(retro?.name).toBe("光復節");

    const constDay = getHolidayForDate(
      new Date(2026, 11, 25),
      toLunar(new Date(2026, 11, 25)),
      solarTermOf(new Date(2026, 11, 25)),
      holidayMap
    );
    expect(constDay?.name).toBe("行憲紀念日");
  });

  it("包含 2026 與 2027 行政院人事行政總處小年夜與全部補假日", () => {
    const checkHoliday = (y: number, m: number, d: number, expectedName: string, expectedType: string) => {
      const dt = new Date(y, m - 1, d);
      const rec = getHolidayForDate(dt, toLunar(dt), solarTermOf(dt), holidayMap);
      expect(rec?.name).toBe(expectedName);
      expect(rec?.type).toBe(expectedType);
      expect(rec?.is_holiday).toBe(1);
    };

    // 2026 年小年夜與補假
    checkHoliday(2026, 2, 15, "小年夜", "national");
    checkHoliday(2026, 2, 20, "小年夜補假", "makeup");
    checkHoliday(2026, 2, 27, "和平紀念日補假", "makeup");
    checkHoliday(2026, 4, 3, "兒童節補假", "makeup");
    checkHoliday(2026, 4, 6, "清明節補假", "makeup");
    checkHoliday(2026, 10, 9, "國慶日補假", "makeup");
    checkHoliday(2026, 10, 26, "光復節補假", "makeup");

    // 2027 年小年夜與補假
    checkHoliday(2027, 2, 4, "小年夜", "national");
    checkHoliday(2027, 2, 9, "春節補假", "makeup");
    checkHoliday(2027, 2, 10, "春節補假", "makeup");
    checkHoliday(2027, 3, 1, "和平紀念日補假", "makeup");
    checkHoliday(2027, 4, 6, "兒童節補假", "makeup");
    checkHoliday(2027, 4, 30, "勞動節補假", "makeup");
    checkHoliday(2027, 10, 11, "國慶日補假", "makeup");
    checkHoliday(2027, 12, 24, "行憲紀念日補假", "makeup");
    checkHoliday(2027, 12, 31, "元旦補假", "makeup");
  });

  it("包含民俗節日與除夕", () => {
    const eve = getHolidayForDate(
      new Date(2026, 1, 16),
      toLunar(new Date(2026, 1, 16)),
      null,
      holidayMap
    );
    expect(eve?.name).toBe("除夕");
    expect(eve?.is_holiday).toBe(1);

    const mazu = getHolidayForDate(
      new Date(2026, 4, 9),
      toLunar(new Date(2026, 4, 9)),
      null,
      holidayMap
    );
    expect(mazu?.name).toBe("媽祖生日");
    expect(mazu?.type).toBe("folk");
    expect(mazu?.is_holiday).toBe(0);
  });
});

describe("非內建年度（如 2028）回退計算", () => {
  const holidayMap = createBundledHolidayMap();

  it("正確回退固定假日、清明與農曆節日", () => {
    const newYear = getHolidayForDate(
      new Date(2028, 0, 1),
      toLunar(new Date(2028, 0, 1)),
      null,
      holidayMap
    );
    expect(newYear?.name).toBe("元旦");

    const cny = getHolidayForDate(
      new Date(2028, 0, 26),
      toLunar(new Date(2028, 0, 26)),
      null,
      holidayMap
    );
    expect(cny?.name).toBe("春節");

    // 2028 為閏年，4/4 同時為兒童節與清明，固定假日表優先顯示兒童節
    const childrenDay = getHolidayForDate(
      new Date(2028, 3, 4),
      toLunar(new Date(2028, 3, 4)),
      "清明",
      holidayMap
    );
    expect(childrenDay?.name).toBe("兒童節");

    // 2029-04-05 僅為清明節氣，回退應回傳清明節
    const qingming = getHolidayForDate(
      new Date(2029, 3, 5),
      toLunar(new Date(2029, 3, 5)),
      "清明",
      holidayMap
    );
    expect(qingming?.name).toBe("清明節");
  });

  it("閏月期間不誤觸農曆假日或民俗日", () => {
    // 2028-06-27 為閏五月初五，不應誤判為端午節
    const leapDate = new Date(2028, 5, 27);
    const lunar = toLunar(leapDate);
    expect(lunar).toEqual({ year: 2028, month: 5, day: 5, isLeap: true });
    expect(getHolidayForDate(leapDate, lunar, null, holidayMap)).toBeNull();
  });
});
