// 《小狸花陪你過日子》主應用程式元件（M4 天氣模組＋貓天氣反應）

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarGrid } from "./components/CalendarGrid";
import type { CatActionSignal } from "./components/CatActor";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DayPanel } from "./components/DayPanel";
import { EventEditor } from "./components/EventEditor";
import { HeroScene, type HeroWeatherChip } from "./components/HeroScene";
import { GearIcon } from "./components/Icons";
import { SettingsSheet } from "./components/SettingsSheet";
import { WeatherCard } from "./components/WeatherCard";
import { unlockAudio } from "./lib/catAudio";
import type { CatStateName, WeatherReactionMode } from "./lib/catMachine";
import { APP_NAME, APP_SUBTITLE, DEFAULT_SETTINGS, FONT_SCALES } from "./lib/constants";
import {
  createEvent,
  deleteEvent,
  getEventCountsByRange,
  getEventsByDate,
  getHolidayMap,
  getSettings,
  getWeatherCache,
  initDatabase,
  isTauriRuntime,
  toggleEventDone,
  updateEvent,
  updateSetting,
} from "./lib/db";
import { isReminderInPast, isValidDateKey, type EventFormInput } from "./lib/events";
import { createBundledHolidayMap } from "./lib/holidays";
import { normalizeHomeLayout, splitLandscapeColumns } from "./lib/layout";
import { addDays, formatDateKey } from "./lib/lunar";
import {
  DEFAULT_WEATHER_CITY,
  WX_REACTION_LINES,
  fetchCityWeather,
  findNearestCity,
  isCacheFresh,
  isColdWeather,
  isValidWeatherCity,
  wxInfo,
  type CachedWeather,
} from "./lib/weather";
import {
  consumeAndroidLaunchDate,
  getAndroidNotificationStatus,
  refreshAndroidWidgets,
  requestAndroidCoarseLocation,
  requestAndroidNotificationPermission,
  syncNativeAfterEventChange,
  type NativeLocationEventDetail,
  type NotificationStatusResult,
} from "./lib/widgetBridge";
import type {
  AppSettings,
  CalendarEvent,
  DayEventCount,
  HolidayRecord,
  HomeBlockId,
  WeatherCity,
} from "./types";

/** 橫式／寬螢幕雙欄條件：橫向且寬度 >= 640px，或任意方向寬度 >= 768px */
const LANDSCAPE_DUAL_QUERY = "(orientation: landscape) and (min-width: 640px), (min-width: 768px)";

/** 偵測目前視窗是否應啟用橫式雙欄桌曆版面 */
function useIsLandscapeDual(): boolean {
  const [isDual, setIsDual] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(LANDSCAPE_DUAL_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(LANDSCAPE_DUAL_QUERY);
    const onChange = (ev: MediaQueryListEvent) => setIsDual(ev.matches);
    setIsDual(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isDual;
}

/** 取得目前本地零時日期物件 */
function getLocalToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** 將 YYYY-MM-DD 轉為本地零時 Date 物件 */
function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function App() {
  const isNative = useMemo(() => isTauriRuntime(), []);
  const isLandscapeDual = useIsLandscapeDual();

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

  // M2 行程編輯器、刪除確認、蓋印動畫、通知權限與 Toast 狀態
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEvent | null>(null);
  const [recentlyStampedId, setRecentlyStampedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<NotificationStatusResult>(() =>
    getAndroidNotificationStatus()
  );
  // M4 天氣狀態（預設台南，支援 stale-while-revalidate 快取）
  const [weatherData, setWeatherData] = useState<CachedWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const weatherCardRef = useRef<HTMLElement>(null);
  const weatherReqSeqRef = useRef(0);
  const activeCityRef = useRef<WeatherCity>(DEFAULT_WEATHER_CITY);
  const shouldReactWeatherRef = useRef(false);

  // M3 貓咪互動訊號（翻月追光點、完成蓋印、解除靜音、天氣反應）
  const [catActionSignal, setCatActionSignal] = useState<CatActionSignal | null>(null);
  const actionSeqRef = useRef(0);
  const emitCatAction = useCallback(
    (
      type: CatActionSignal["type"],
      extra?: { dir?: 1 | -1; bubbleText?: string; reactState?: CatStateName }
    ) => {
      actionSeqRef.current += 1;
      setCatActionSignal({
        seq: actionSeqRef.current,
        type,
        dir: extra?.dir,
        bubbleText: extra?.bubbleText,
        reactState: extra?.reactState,
      });
    },
    []
  );

  const triggerCatWeatherReaction = useCallback(
    (cached: CachedWeather) => {
      const info = wxInfo(cached.payload.current.code);
      const cold = isColdWeather(cached.payload.current.temp);
      const bubbleText = WX_REACTION_LINES[cold ? "cold" : info.mode];
      const reactState: CatStateName = cold
        ? "curl"
        : info.mode === "sun"
          ? "stretch"
          : info.mode === "snow"
            ? "jump"
            : "sit";
      emitCatAction("weather-react", { bubbleText, reactState });
    },
    [emitCatAction]
  );

  const toastTimerRef = useRef<number | null>(null);
  const stampTimerRef = useRef<number | null>(null);

  // 全域首次指標互動時解鎖 WebAudio 音訊（未互動前絕不自動喵叫）
  useEffect(() => {
    const onPointerDown = () => unlockAudio();
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const refreshNotifStatus = useCallback(() => {
    setNotifStatus(getAndroidNotificationStatus());
  }, []);

  const handleEventsChanged = useCallback(() => {
    setEventsVersion((v) => v + 1);
  }, []);

  const navigateToDateKey = useCallback((dateKey: string) => {
    if (!isValidDateKey(dateKey)) return;
    const target = parseDateKey(dateKey);
    setSelectedDate(target);
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
  }, []);

  // 初始化 SQLite／本機資料並載入設定、假日表與通知點擊日期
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
        refreshNotifStatus();
        const launchDate = consumeAndroidLaunchDate();
        if (launchDate) {
          navigateToDateKey(launchDate);
        }
      } catch (err) {
        if (!active) return;
        setDbError(err instanceof Error ? err.message : "無法初始化本機資料庫");
      }
    })();
    return () => {
      active = false;
    };
  }, [navigateToDateKey, refreshNotifStatus]);

  // 監聽原生通知權限變更與通知點擊跳轉日期事件
  useEffect(() => {
    const onPermissionChanged = () => refreshNotifStatus();
    const onNavigateDate = (ev: Event) => {
      const custom = ev as CustomEvent<string>;
      if (typeof custom.detail === "string") {
        navigateToDateKey(custom.detail);
      }
    };
    window.addEventListener("lihua:permission-changed", onPermissionChanged);
    window.addEventListener("lihua:navigate-date", onNavigateDate);
    return () => {
      window.removeEventListener("lihua:permission-changed", onPermissionChanged);
      window.removeEventListener("lihua:navigate-date", onNavigateDate);
    };
  }, [navigateToDateKey, refreshNotifStatus]);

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

  // 跨午夜日期檢查：每分鐘與 App 回到前景時重新核對本地日期與通知權限狀態
  useEffect(() => {
    const checkToday = () => {
      const nextToday = getLocalToday();
      setToday((prev) => {
        if (formatDateKey(prev) === formatDateKey(nextToday)) return prev;
        refreshAndroidWidgets();
        return nextToday;
      });
    };
    const timer = window.setInterval(checkToday, 60_000);
    const onVisibility = () => {
      if (!document.hidden) {
        checkToday();
        refreshNotifStatus();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshNotifStatus]);

  // 清除計時器避免記憶體洩漏
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (stampTimerRef.current !== null) window.clearTimeout(stampTimerRef.current);
    };
  }, []);

  // 載入指定城市天氣（stale-while-revalidate：先顯示快取，過期或強制更新時背景抓 API）
  const loadWeatherForCity = useCallback(
    async (city: WeatherCity, options?: { force?: boolean; react?: boolean }) => {
      const reqId = ++weatherReqSeqRef.current;
      activeCityRef.current = city;
      setWeatherError(null);

      const cached = await getWeatherCache(city).catch(() => null);
      if (reqId !== weatherReqSeqRef.current) return;

      if (cached) {
        setWeatherData(cached);
        if (options?.react) {
          shouldReactWeatherRef.current = false;
          triggerCatWeatherReaction(cached);
        }
        if (!options?.force && isCacheFresh(cached.fetchedAt)) {
          setWeatherLoading(false);
          return;
        }
      } else {
        setWeatherData(null);
      }

      setWeatherLoading(true);
      try {
        const fresh = await fetchCityWeather(city);
        if (reqId !== weatherReqSeqRef.current) return;
        setWeatherData(fresh);
        setWeatherError(null);
        if (options?.react || shouldReactWeatherRef.current) {
          shouldReactWeatherRef.current = false;
          triggerCatWeatherReaction(fresh);
        }
        refreshAndroidWidgets();
      } catch (err) {
        if (reqId !== weatherReqSeqRef.current) return;
        const msg = err instanceof Error ? err.message : "暫時無法更新天氣";
        setWeatherError(cached ? `${msg}（顯示先前快取）` : msg);
      } finally {
        if (reqId === weatherReqSeqRef.current) {
          setWeatherLoading(false);
        }
      }
    },
    [triggerCatWeatherReaction]
  );

  // 初始化時與切換城市時自動載入天氣
  useEffect(() => {
    const city: WeatherCity = isValidWeatherCity(settings.weather_city)
      ? settings.weather_city
      : DEFAULT_WEATHER_CITY;
    loadWeatherForCity(city, { react: shouldReactWeatherRef.current });
  }, [loadWeatherForCity, settings.weather_city]);

  // 切換檢視月份（支援跨年）並觸發貓咪追光點動畫
  const handleShiftMonth = useCallback(
    (delta: number) => {
      setViewMonth((prevMonth) => {
        const total = prevMonth + delta;
        const yearDelta = Math.floor(total / 12);
        const nextMonth = ((total % 12) + 12) % 12;
        if (yearDelta !== 0) {
          setViewYear((prevYear) => Math.max(1900, Math.min(2100, prevYear + yearDelta)));
        }
        return nextMonth;
      });
      emitCatAction("month-shift", { dir: delta >= 0 ? 1 : -1 });
    },
    [emitCatAction]
  );

  // 鍵盤左右方向鍵翻月（輸入元件聚焦或彈窗開啟時略過）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editorOpen || deleteTarget) return;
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
  }, [handleShiftMonth, settingsOpen, editorOpen, deleteTarget]);

  const handleJumpToMonth = useCallback(
    (year: number, monthIndex: number) => {
      const dir: 1 | -1 =
        year > viewYear || (year === viewYear && monthIndex >= viewMonth) ? 1 : -1;
      setViewYear(year);
      setViewMonth(monthIndex);
      emitCatAction("month-shift", { dir });
    },
    [emitCatAction, viewMonth, viewYear]
  );

  const handleGoToday = useCallback(() => {
    const nowToday = getLocalToday();
    setToday(nowToday);
    setViewYear(nowToday.getFullYear());
    setViewMonth(nowToday.getMonth());
    setSelectedDate(nowToday);
    emitCatAction("month-shift", { dir: 1 });
  }, [emitCatAction]);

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
      if (key === "weather_city") {
        shouldReactWeatherRef.current = true;
      }
      setSettings((prev) => ({ ...prev, [key]: value }));
      updateSetting(key, value).catch((err) => {
        setDbError(err instanceof Error ? err.message : "設定儲存失敗");
      });
      // 由靜音切回有聲時播放一聲輕喵回饋
      if (key === "muted" && value === false) {
        emitCatAction("unmute");
      }
    },
    [emitCatAction]
  );

  // 處理定位座標回傳（Android 原生事件與 Web Geolocation 共用）
  const applyLocatedCoords = useCallback(
    (detail: NativeLocationEventDetail) => {
      setLocating(false);
      if (detail.ok && typeof detail.lat === "number" && typeof detail.lon === "number") {
        const nearest = findNearestCity(detail.lat, detail.lon);
        shouldReactWeatherRef.current = true;
        handleUpdateSetting("weather_city", nearest);
        showToast(`已定位，顯示最近城市：${nearest}`);
      } else {
        shouldReactWeatherRef.current = true;
        handleUpdateSetting("weather_city", DEFAULT_WEATHER_CITY);
        showToast("定位不到，先看台南天氣（小狸花貓的家）");
      }
    },
    [handleUpdateSetting, showToast]
  );

  useEffect(() => {
    const onLocationResult = (ev: Event) => {
      const custom = ev as CustomEvent<NativeLocationEventDetail>;
      if (custom.detail) {
        applyLocatedCoords(custom.detail);
      }
    };
    window.addEventListener("lihua:location-result", onLocationResult);
    return () => window.removeEventListener("lihua:location-result", onLocationResult);
  }, [applyLocatedCoords]);

  // 點按定位按鈕：僅於此刻請求粗略位置（拒絕或失敗一律回台南）
  const handleLocateWeather = useCallback(() => {
    if (locating) return;
    setLocating(true);
    showToast("定位中，找離你最近的城市…");

    if (requestAndroidCoarseLocation()) {
      return;
    }

    if (!navigator.geolocation) {
      applyLocatedCoords({ ok: false, reason: "unsupported" });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyLocatedCoords({
          ok: true,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
      },
      () => {
        applyLocatedCoords({ ok: false, reason: "denied" });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 }
    );
  }, [applyLocatedCoords, locating, showToast]);

  // 開啟新增／編輯行程抽屜
  const handleOpenAdd = useCallback(() => {
    setEditingEvent(null);
    setEditorOpen(true);
  }, []);

  const handleOpenEdit = useCallback((ev: CalendarEvent) => {
    setEditingEvent(ev);
    setEditorOpen(true);
  }, []);

  // 儲存行程（新增或更新）：首次設定提醒時才請求 Android 13+ 通知權限
  const handleSaveEvent = useCallback(
    async (input: EventFormInput, editingId: string | null) => {
      const saved = editingId
        ? await updateEvent(editingId, input)
        : await createEvent(input);

      // 若本次有設定提醒且尚未取得通知權限，且提醒時間尚未過去，請求權限
      if (
        saved.reminder_minutes !== null &&
        !isReminderInPast(saved) &&
        notifStatus.available &&
        !notifStatus.granted
      ) {
        requestAndroidNotificationPermission();
      }

      const synced = syncNativeAfterEventChange();
      refreshNotifStatus();
      setEditorOpen(false);
      setEditingEvent(null);
      navigateToDateKey(saved.date);
      handleEventsChanged();

      if (saved.reminder_minutes === null) {
        showToast(editingId ? "行程已更新" : "已新增行程");
      } else if (isReminderInPast(saved)) {
        showToast(editingId ? "已更新（提醒時間已過，不發通知）" : "已新增（提醒時間已過，不發通知）");
      } else if (synced.reminders.available && !synced.reminders.notificationsGranted) {
        showToast("已儲存，提醒需開啟通知權限");
      } else {
        showToast(editingId ? "已更新行程與提醒" : "已新增行程，鈴鐺會提醒你");
      }
    },
    [handleEventsChanged, navigateToDateKey, notifStatus, refreshNotifStatus, showToast]
  );

  // 切換行程完成狀態（完成時播放肉球蓋印動畫）
  const handleToggleDone = useCallback(
    async (ev: CalendarEvent) => {
      const nextDone = ev.done !== 1;
      try {
        await toggleEventDone(ev.id, nextDone);
        syncNativeAfterEventChange();
        handleEventsChanged();
        if (nextDone) {
          setRecentlyStampedId(ev.id);
          if (stampTimerRef.current !== null) window.clearTimeout(stampTimerRef.current);
          stampTimerRef.current = window.setTimeout(() => {
            setRecentlyStampedId(null);
            stampTimerRef.current = null;
          }, 900);
          emitCatAction("event-done");
          showToast("完成！肉球印章蓋好了");
        } else {
          setRecentlyStampedId((prev) => (prev === ev.id ? null : prev));
          showToast("已取消完成");
        }
      } catch (err) {
        showToast(`更新失敗：${err instanceof Error ? err.message : "請再試一次"}`);
      }
    },
    [emitCatAction, handleEventsChanged, showToast]
  );

  // 確認刪除行程
  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await deleteEvent(target.id);
      syncNativeAfterEventChange();
      handleEventsChanged();
      showToast("行程已刪除");
    } catch (err) {
      showToast(`刪除失敗：${err instanceof Error ? err.message : "請再試一次"}`);
    }
  }, [deleteTarget, handleEventsChanged, showToast]);

  const activeCity: WeatherCity = isValidWeatherCity(settings.weather_city)
    ? settings.weather_city
    : DEFAULT_WEATHER_CITY;

  const liveWeatherInfo = weatherData ? wxInfo(weatherData.payload.current.code) : null;
  const wxMode: WeatherReactionMode = liveWeatherInfo ? liveWeatherInfo.mode : "default";
  const wxCold = weatherData ? isColdWeather(weatherData.payload.current.temp) : false;

  const homeLayout = useMemo(
    () => normalizeHomeLayout(settings.home_layout),
    [settings.home_layout]
  );
  const isWeatherCardVisible = homeLayout.some((b) => b.id === "weather" && b.visible);
  const landscapeColumns = useMemo(
    () => splitLandscapeColumns(homeLayout),
    [homeLayout]
  );

  const weatherChip: HeroWeatherChip | null =
    weatherData && liveWeatherInfo
      ? {
          city: weatherData.payload.city,
          temp: weatherData.payload.current.temp,
          label: liveWeatherInfo.label,
          icon: liveWeatherInfo.icon,
          onClick: () => {
            if (isWeatherCardVisible) {
              weatherCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            } else {
              const cur = weatherData.payload.current;
              showToast(
                `${weatherData.payload.city} ${Math.round(cur.temp)}°C ${liveWeatherInfo.label}・體感 ${Math.round(cur.apparentTemp)}°・濕度 ${cur.humidity}%`
              );
            }
          },
        }
      : null;

  const showTodayButton =
    viewYear !== today.getFullYear() ||
    viewMonth !== today.getMonth() ||
    formatDateKey(selectedDate) !== formatDateKey(today);

  const renderHomeBlock = (id: HomeBlockId) => {
    switch (id) {
      case "hero":
        return (
          <HeroScene
            key="hero"
            monthIndex={viewMonth}
            showTodayButton={showTodayButton}
            muted={settings.muted}
            reduceMotion={settings.reduce_motion}
            wxMode={wxMode}
            isCold={wxCold}
            weatherChip={weatherChip}
            actionSignal={catActionSignal}
            onShiftMonth={handleShiftMonth}
            onGoToday={handleGoToday}
            onToggleMute={() => handleUpdateSetting("muted", !settings.muted)}
          />
        );
      case "weather":
        return (
          <WeatherCard
            key="weather"
            ref={weatherCardRef}
            city={activeCity}
            weather={weatherData}
            loading={weatherLoading}
            locating={locating}
            errorMsg={weatherError}
            onLocate={handleLocateWeather}
            onRefresh={() => loadWeatherForCity(activeCity, { force: true, react: true })}
          />
        );
      case "calendar":
        return (
          <CalendarGrid
            key="calendar"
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
        );
      case "dayPanel":
        return (
          <DayPanel
            key="dayPanel"
            selectedDate={selectedDate}
            settings={settings}
            holidayMap={holidayMap}
            dayEvents={dayEvents}
            showNotifDisabledTag={notifStatus.available && !notifStatus.granted}
            recentlyStampedId={recentlyStampedId}
            onAddEvent={handleOpenAdd}
            onEditEvent={handleOpenEdit}
            onToggleDone={handleToggleDone}
            onRequestDelete={setDeleteTarget}
          />
        );
    }
  };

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
          onClick={() => {
            refreshNotifStatus();
            setSettingsOpen(true);
          }}
        >
          <GearIcon />
        </button>
      </header>

      {dbError ? (
        <div className="db-banner" role="alert">
          資料庫異常：{dbError}
        </div>
      ) : null}

      <main className={`app-main${isLandscapeDual ? " is-dual" : ""}`}>
        {isLandscapeDual ? (
          landscapeColumns.left.length > 0 && landscapeColumns.right.length > 0 ? (
            <div className="app-columns">
              <div className="app-col app-col-left">
                {landscapeColumns.left.map((id) => renderHomeBlock(id))}
              </div>
              <div className="app-col app-col-right">
                {landscapeColumns.right.map((id) => renderHomeBlock(id))}
              </div>
            </div>
          ) : (
            <div className="app-col-single">
              {[...landscapeColumns.left, ...landscapeColumns.right].map((id) =>
                renderHomeBlock(id)
              )}
            </div>
          )
        ) : (
          homeLayout.filter((b) => b.visible).map((b) => renderHomeBlock(b.id))
        )}

        {!isNative ? (
          <p className="app-pwa-footer" role="note">
            網頁預覽模式：小工具與原生提醒需使用 Android App
          </p>
        ) : null}
      </main>

      <EventEditor
        open={editorOpen}
        initialDate={formatDateKey(selectedDate)}
        defaultReminderMinutes={settings.default_reminder_minutes}
        editingEvent={editingEvent}
        onSave={handleSaveEvent}
        onShowToast={showToast}
        onClose={() => {
          setEditorOpen(false);
          setEditingEvent(null);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="確定要刪除這筆行程嗎？"
        description={
          deleteTarget ? `刪除「${deleteTarget.title}」後無法復原，對應的提醒也會一併取消。` : ""
        }
        confirmLabel="刪除行程"
        cancelLabel="保留"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        isNative={isNative}
        todayKey={formatDateKey(today)}
        notifStatus={notifStatus}
        onUpdateSetting={handleUpdateSetting}
        onSettingsReplaced={(nextSettings) => {
          setSettings(nextSettings);
          if (isValidWeatherCity(nextSettings.weather_city)) {
            activeCityRef.current = nextSettings.weather_city;
          }
        }}
        onEventsChanged={handleEventsChanged}
        onRefreshNotifStatus={refreshNotifStatus}
        onShowToast={showToast}
        onClose={() => setSettingsOpen(false)}
      />

      {toastMsg ? (
        <div className="toast-bar" role="status" aria-live="polite">
          {toastMsg}
        </div>
      ) : null}
    </div>
  );
}

export default App;
