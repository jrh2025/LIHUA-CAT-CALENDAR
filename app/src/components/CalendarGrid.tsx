// 月曆主網格元件（含翻月導覽列、跳月選單、7 欄星期列與 42 格日期）

import { useMemo, useRef, useState, type TouchEvent } from "react";
import { SWIPE_THRESHOLD_PX, WEEK_LABELS } from "../lib/constants";
import { getHolidayForDate } from "../lib/holidays";
import {
  addDays,
  formatDateKey,
  lunarCellLabel,
  lunarLabel,
  solarTermOf,
  toLunar,
} from "../lib/lunar";
import { MONTH_THEMES } from "../lib/themes";
import type { AppSettings, DayEventCount, HolidayRecord } from "../types";
import { BellIcon, PawIcon } from "./Icons";

interface CalendarGridProps {
  viewYear: number;
  viewMonth: number;
  today: Date;
  selectedDate: Date;
  settings: AppSettings;
  holidayMap: ReadonlyMap<string, HolidayRecord>;
  eventCounts: ReadonlyMap<string, DayEventCount>;
  onShiftMonth: (delta: number) => void;
  onJumpToMonth: (year: number, monthIndex: number) => void;
  onSelectDate: (date: Date) => void;
}

export function CalendarGrid({
  viewYear,
  viewMonth,
  today,
  selectedDate,
  settings,
  holidayMap,
  eventCounts,
  onShiftMonth,
  onJumpToMonth,
  onSelectDate,
}: CalendarGridProps) {
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpYear, setJumpYear] = useState(viewYear);
  const touchStartX = useRef<number | null>(null);

  const todayKey = formatDateKey(today);
  const selectedKey = formatDateKey(selectedDate);

  // 星期列依週起始日排列
  const weekdayOrder = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => (settings.week_start + i) % 7);
  }, [settings.week_start]);

  // 產生當月 42 格（6 週）日期資料
  const cells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() - settings.week_start + 7) % 7;
    const gridStart = addDays(firstOfMonth, -startOffset);

    return Array.from({ length: 42 }, (_, idx) => {
      const date = addDays(gridStart, idx);
      const key = formatDateKey(date);
      const lunar = toLunar(date);
      const term = solarTermOf(date);
      const holiday = getHolidayForDate(date, lunar, term, holidayMap);
      const evCount = eventCounts.get(key);
      return {
        date,
        key,
        lunar,
        term,
        holiday,
        evCount,
        isCurrentMonth: date.getMonth() === viewMonth,
        isToday: key === todayKey,
        isSelected: key === selectedKey,
        weekday: date.getDay(),
      };
    });
  }, [viewYear, viewMonth, settings.week_start, holidayMap, eventCounts, todayKey, selectedKey]);

  const handleToggleJump = () => {
    if (!jumpOpen) {
      setJumpYear(viewYear);
    }
    setJumpOpen((prev) => !prev);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX === "number") {
      const dx = endX - touchStartX.current;
      if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
        onShiftMonth(dx < 0 ? 1 : -1);
      }
    }
    touchStartX.current = null;
  };

  return (
    <section className="cal-section" aria-label="月曆檢視">
      {/* 月份導覽列 */}
      <div className="month-nav">
        <button
          type="button"
          className="nav-circle-btn"
          aria-label="上個月"
          onClick={() => onShiftMonth(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="ym-btn"
          aria-expanded={jumpOpen}
          aria-label={`目前顯示 ${viewYear} 年 ${viewMonth + 1} 月，點擊快速跳月`}
          onClick={handleToggleJump}
        >
          {viewYear} 年 {viewMonth + 1} 月
          <span className="ym-caret" aria-hidden="true">
            {jumpOpen ? "▴" : "▾"}
          </span>
        </button>
        <button
          type="button"
          className="nav-circle-btn"
          aria-label="下個月"
          onClick={() => onShiftMonth(1)}
        >
          ›
        </button>
      </div>

      {/* 跳月快速選單 */}
      {jumpOpen ? (
        <div className="jump-panel" role="region" aria-label="快速跳轉年份與月份">
          <div className="jump-year-row">
            <button
              type="button"
              className="jump-year-btn"
              aria-label="前一年"
              onClick={() => setJumpYear((y) => Math.max(1900, y - 1))}
            >
              ‹
            </button>
            <span className="jump-year-label">{jumpYear} 年</span>
            <button
              type="button"
              className="jump-year-btn"
              aria-label="下一年"
              onClick={() => setJumpYear((y) => Math.min(2100, y + 1))}
            >
              ›
            </button>
          </div>
          <div className="jump-month-grid">
            {MONTH_THEMES.map((theme, idx) => {
              const shortTheme = theme.title.split(" · ")[0];
              const isActive = jumpYear === viewYear && idx === viewMonth;
              return (
                <button
                  key={theme.month}
                  type="button"
                  className={`jump-month-btn${isActive ? " is-active" : ""}`}
                  onClick={() => {
                    onJumpToMonth(jumpYear, idx);
                    setJumpOpen(false);
                  }}
                >
                  <span className="jm-num">{theme.month}月</span>
                  <span className="jm-theme">{shortTheme}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 星期列 */}
      <div className="week-row" role="row">
        {weekdayOrder.map((wd) => (
          <div
            key={wd}
            role="columnheader"
            className={`week-cell${wd === 0 ? " is-sun" : wd === 6 ? " is-sat" : ""}`}
          >
            週{WEEK_LABELS[wd]}
          </div>
        ))}
      </div>

      {/* 42 格日期 */}
      <div
        className="cal-grid"
        role="grid"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {cells.map((cell) => {
          const isNationalHoliday =
            cell.holiday !== null &&
            (cell.holiday.type === "national" || cell.holiday.type === "makeup");

          // 格內副標優先序：假日／補班／民俗日 > 節氣 > 農曆
          let subLabel = "";
          let subClass = "cell-sub";
          if (cell.holiday) {
            subLabel = cell.holiday.name;
            if (cell.holiday.type === "national" || cell.holiday.type === "makeup") {
              subClass += " is-hol";
            } else if (cell.holiday.type === "workday") {
              subClass += " is-workday";
            } else {
              subClass += " is-folk";
            }
          } else if (settings.show_terms && cell.term) {
            subLabel = cell.term;
            subClass += " is-term";
          } else if (settings.show_lunar && cell.lunar) {
            subLabel = lunarCellLabel(cell.lunar);
            subClass += " is-lunar";
          }

          // 螢幕閱讀器完整朗讀文字（對齊 docs/01 第 4 節）
          const ariaParts = [
            `${cell.date.getMonth() + 1}月${cell.date.getDate()}日 週${WEEK_LABELS[cell.weekday]}`,
          ];
          if (cell.lunar) ariaParts.push(`農曆${lunarLabel(cell.lunar)}`);
          if (cell.holiday) ariaParts.push(cell.holiday.name);
          if (cell.term) ariaParts.push(`節氣${cell.term}`);
          if (cell.evCount && cell.evCount.total > 0) {
            ariaParts.push(`有 ${cell.evCount.total} 筆行程`);
          }

          const cellClasses = [
            "cal-cell",
            !cell.isCurrentMonth && "is-other",
            cell.weekday === 0 && "is-sun",
            cell.weekday === 6 && "is-sat",
            isNationalHoliday && "is-holiday",
            cell.isToday && "is-today",
            cell.isSelected && "is-selected",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <button
              key={cell.key}
              type="button"
              className={cellClasses}
              aria-label={ariaParts.join(" ")}
              aria-pressed={cell.isSelected}
              onClick={() => onSelectDate(cell.date)}
            >
              <span className="cell-day">
                {cell.isToday ? <BellIcon className="cell-bell" /> : null}
                <span>{cell.date.getDate()}</span>
              </span>
              {subLabel ? <span className={subClass}>{subLabel}</span> : null}
              {cell.evCount && cell.evCount.total > 0 ? (
                <PawIcon
                  className={`cell-paw${cell.evCount.allDone ? " is-done" : ""}`}
                />
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
