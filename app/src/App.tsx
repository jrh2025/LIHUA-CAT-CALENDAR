// 《小狸花陪你過日子》主應用程式元件（M1 骨架版）

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarGrid } from "./components/CalendarGrid";
import { DayPanel } from "./components/DayPanel";
import { HeroScene } from "./components/HeroScene";
import { GearIcon } from "./components/Icons";
import { SettingsSheet } from "./components/SettingsSheet";
import { APP_NAME, APP_SUBTITLE, DEFAULT_SETTINGS, FONT_SCALES } from "./lib/constants";
import {
  getEventCountsByRange,
  getEventsByDate,
  getHolidayMap,
  getSettings,
  initDatabase,
  isTauriRuntime,
  updateSetting,
} from "./lib/db";
import { createBundledHolidayMap } from "./lib/holidays";
import { addDays, formatDateKey } from "./lib/lunar";
import type { AppSettings, CalendarEvent, DayEventCount, HolidayRecord } from "./types";

/** 取得目前本地零時日期物件 */
function getLocalToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function App() {
  const isNative = useMemo(() => isTauriRuntime(), []);

  const [today, setToday] = useState<Date>(() => getLocalToday());
  const [viewYear, setViewYear] = useState<number>(() => getLocalToday().getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => getLocalToday().getMonth());
  const [selectedDate, setSelectedDate] = useState<Date>(() => getLocalToday());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [holidayMap, setHolidayMap] = useState<Map<string, HolidayRecord>>(() =>
    createBundledHolidayMap()
  );
  const [eventCounts, setEventCounts] = useState<Map<string, DayEventCount>>(() => new Map());
  const [dayEvents, setDayEvents] = useState<CalendarEvent[]>([]);
  const [eventsVersion, setEventsVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  const handleEventsChanged = useCallback(() => {
    setEventsVersion((v) => v + 1);
  }, []);

  // 初始化 SQLite／本機資料並載入設定與假日表
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initDatabase();
        const [loadedSettings, loadedHolidays] = await Promise.all([
          getSettings(),
          getHolidayMap(),
        ]);
        if (!active) return;
        setSettings(loadedSettings);
        if (loadedHolidays.size > 0) {
          setHolidayMap(loadedHolidays);
        }
      } catch (err) {
        if (!active) return;
        setDbError(err instanceof Error ? err.message : "無法初始化本機資料庫");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // 即時同步字體縮放倍率至根元素 CSS 變數 --fs
  useEffect(() => {
    const scale = FONT_SCALES[settings.font_size] ?? 1.0;
    document.documentElement.style.setProperty("--fs", String(scale));
  }, [settings.font_size]);

  // 載入目前月曆 42 格日期區間的行程統計（肉球點）
  useEffect(() => {
    let active = true;
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() - settings.week_start + 7) % 7;
    const rangeStart = formatDateKey(addDays(firstOfMonth, -startOffset));
    const rangeEnd = formatDateKey(addDays(firstOfMonth, -startOffset + 41));

    getEventCountsByRange(rangeStart, rangeEnd)
      .then((counts) => {
        if (active) setEventCounts(counts);
      })
      .catch(() => {
        // 統計載入失敗時不阻擋月曆渲染
      });

    return () => {
      active = false;
    };
  }, [viewYear, viewMonth, settings.week_start, eventsVersion]);

  // 載入所選日期的行程列表
  useEffect(() => {
    let active = true;
    const key = formatDateKey(selectedDate);
    getEventsByDate(key)
      .then((list) => {
        if (active) setDayEvents(list);
      })
      .catch(() => {
        if (active) setDayEvents([]);
      });
    return () => {
      active = false;
    };
  }, [selectedDate, eventsVersion]);

  // 跨午夜日期檢查：每分鐘與 App 回到前景時重新核對本地日期
  useEffect(() => {
    const checkToday = () => {
      const nextToday = getLocalToday();
      setToday((prev) => (formatDateKey(prev) === formatDateKey(nextToday) ? prev : nextToday));
    };
    const timer = window.setInterval(checkToday, 60_000);
    const onVisibility = () => {
      if (!document.hidden) checkToday();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // 切換檢視月份（支援跨年）
  const handleShiftMonth = useCallback((delta: number) => {
    setViewMonth((prevMonth) => {
      const total = prevMonth + delta;
      const yearDelta = Math.floor(total / 12);
      const nextMonth = ((total % 12) + 12) % 12;
      if (yearDelta !== 0) {
        setViewYear((prevYear) => Math.max(1900, Math.min(2100, prevYear + yearDelta)));
      }
      return nextMonth;
    });
  }, []);

  // 鍵盤左右方向鍵翻月（輸入元件聚焦或設定抽屜開啟時略過）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen) {
        if (e.key === "Escape") setSettingsOpen(false);
        return;
      }
      const tag = document.activeElement?.tagName ?? "";
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
      if (e.key === "ArrowLeft") handleShiftMonth(-1);
      else if (e.key === "ArrowRight") handleShiftMonth(1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [handleShiftMonth, settingsOpen]);

  const handleJumpToMonth = useCallback((year: number, monthIndex: number) => {
    setViewYear(year);
    setViewMonth(monthIndex);
  }, []);

  const handleGoToday = useCallback(() => {
    const nowToday = getLocalToday();
    setToday(nowToday);
    setViewYear(nowToday.getFullYear());
    setViewMonth(nowToday.getMonth());
    setSelectedDate(nowToday);
  }, []);

  const handleSelectDate = useCallback(
    (date: Date) => {
      setSelectedDate(date);
      if (date.getFullYear() !== viewYear || date.getMonth() !== viewMonth) {
        setViewYear(date.getFullYear());
        setViewMonth(date.getMonth());
      }
    },
    [viewYear, viewMonth]
  );

  const handleUpdateSetting = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
      updateSetting(key, value).catch((err) => {
        setDbError(err instanceof Error ? err.message : "設定儲存失敗");
      });
    },
    []
  );

  const showTodayButton =
    viewYear !== today.getFullYear() ||
    viewMonth !== today.getMonth() ||
    formatDateKey(selectedDate) !== formatDateKey(today);

  return (
    <div className="app-shell">
      <header className="app-bar">
        <div className="app-brand">
          <h1 className="app-brand-title">{APP_NAME}</h1>
          <span className="app-brand-sub">{APP_SUBTITLE}</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="開啟設定"
          onClick={() => setSettingsOpen(true)}
        >
          <GearIcon />
        </button>
      </header>

      {dbError ? (
        <div className="db-banner" role="alert">
          資料庫異常：{dbError}
        </div>
      ) : null}

      <main className="app-main">
        <HeroScene
          monthIndex={viewMonth}
          showTodayButton={showTodayButton}
          muted={settings.muted}
          onShiftMonth={handleShiftMonth}
          onGoToday={handleGoToday}
          onToggleMute={() => handleUpdateSetting("muted", !settings.muted)}
        />

        <CalendarGrid
          viewYear={viewYear}
          viewMonth={viewMonth}
          today={today}
          selectedDate={selectedDate}
          settings={settings}
          holidayMap={holidayMap}
          eventCounts={eventCounts}
          onShiftMonth={handleShiftMonth}
          onJumpToMonth={handleJumpToMonth}
          onSelectDate={handleSelectDate}
        />

        <DayPanel
          selectedDate={selectedDate}
          settings={settings}
          holidayMap={holidayMap}
          dayEvents={dayEvents}
        />
      </main>

      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        isNative={isNative}
        todayKey={formatDateKey(today)}
        onUpdateSetting={handleUpdateSetting}
        onEventsChanged={handleEventsChanged}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}

export default App;
