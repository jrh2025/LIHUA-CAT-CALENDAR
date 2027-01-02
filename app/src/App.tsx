// 《小狸花陪你過日子》主應用程式元件（v0.8.0 底部 4 分頁導覽：日曆／時間／記事／計步）

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarGrid } from "./components/CalendarGrid";
import type { CatActionSignal } from "./components/CatActor";
import { ClockTab } from "./components/ClockTab";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DayPanel } from "./components/DayPanel";
import { EventEditor, type EventEditorDraft } from "./components/EventEditor";
import { HeroScene, type HeroWeatherChip } from "./components/HeroScene";
import {
  CalendarTabIcon,
  ClockTabIcon,
  GearIcon,
  NotesTabIcon,
  StepsTabIcon,
} from "./components/Icons";
import { NotesTab } from "./components/NotesTab";
import {
  RecurrenceScopeDialog,
  type RecurrenceScope,
} from "./components/RecurrenceScopeDialog";
import { SettingsSheet } from "./components/SettingsSheet";
import { StepsTab } from "./components/StepsTab";
import { WeatherCard } from "./components/WeatherCard";
import { unlockAudio } from "./lib/catAudio";
import type { CatStateName, WeatherReactionMode } from "./lib/catMachine";
import { APP_NAME, APP_SUBTITLE, DEFAULT_SETTINGS, FONT_SCALES } from "./lib/constants";
import {
  createAlarm,
  createEvent,
  createNote,
  deleteAlarm,
  deleteEvent,
  deleteEventOverridesForEvent,
  deleteNote,
  getAllAlarms,
  getAllNotes,
  getDailyStepsRange,
  getEventById,
  getEventCountsByRange,
  getEventsByDate,
  getHolidayMap,
  getSettings,
  getWeatherCache,
  initDatabase,
  isTauriRuntime,
  toggleAlarmEnabled,
  toggleEventDone,
  toggleNotePinned,
  updateAlarm,
  updateEvent,
  updateEventRecurrenceRaw,
  updateNote,
  updateSetting,
  upsertDailySteps,
  upsertEventOverride,
  type AlarmInput,
  type NoteSaveInput,
} from "./lib/db";
import { isReminderInPast, isValidDateKey, type EventFormInput } from "./lib/events";
import { createBundledHolidayMap } from "./lib/holidays";
import { normalizeHomeLayout, splitLandscapeColumns } from "./lib/layout";
import { addDays, formatDateKey } from "./lib/lunar";
import { truncateRecurrenceBefore } from "./lib/recurrence";
import {
  DEFAULT_WEATHER_CITY,
  WX_REACTION_LINES,
  fetchCityWeather,
  findNearestCity,
  isCacheFresh,
  isColdWeather,
  isValidCustomLocation,
  isValidWeatherCity,
  wxInfo,
  type CachedWeather,
} from "./lib/weather";
import {
  clearAndroidFiredOneShotAlarmIds,
  consumeAndroidLaunchDate,
  consumeAndroidLaunchTab,
  getAndroidFiredOneShotAlarmIds,
  getAndroidNotificationStatus,
  getAndroidStepCounterStatus,
  refreshAndroidWidgets,
  requestAndroidActivityPermission,
  requestAndroidCoarseLocation,
  requestAndroidNotificationPermission,
  rescheduleAndroidAlarms,
  syncAndroidStepsNow,
  syncNativeAfterEventChange,
  type NativeLocationEventDetail,
  type NotificationStatusResult,
  type StepCounterStatusResult,
  type StepSyncResult,
} from "./lib/widgetBridge";
import type {
  AlarmRecord,
  AppSettings,
  AppTabId,
  CalendarEvent,
  CalendarEventInstance,
  DailyStepRecord,
  DayEventCount,
  HolidayRecord,
  HomeBlockId,
  NoteRecord,
  WeatherCity,
  WeatherCustomLocation,
} from "./types";

const LANDSCAPE_DUAL_QUERY = "(orientation: landscape) and (min-width: 640px), (min-width: 768px)";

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

function getLocalToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d);
}

const VALID_TABS: readonly AppTabId[] = ["calendar", "clock", "notes", "steps"];

export function App() {
  const isNative = useMemo(() => isTauriRuntime(), []);
  const isLandscapeDual = useIsLandscapeDual();

  const [activeTab, setActiveTab] = useState<AppTabId>("calendar");
  const [today, setToday] = useState<Date>(() => getLocalToday());
  const [viewYear, setViewYear] = useState<number>(() => getLocalToday().getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => getLocalToday().getMonth());
  const [selectedDate, setSelectedDate] = useState<Date>(() => getLocalToday());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [holidayMap, setHolidayMap] = useState<Map<string, HolidayRecord>>(() =>
    createBundledHolidayMap()
  );
  const [eventCounts, setEventCounts] = useState<Map<string, DayEventCount>>(() => new Map());
  const [dayEvents, setDayEvents] = useState<CalendarEventInstance[]>([]);
  const [eventsVersion, setEventsVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  // 鬧鐘、記事本、計步器狀態
  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [stepRecords, setStepRecords] = useState<DailyStepRecord[]>([]);
  const [stepSensorStatus, setStepSensorStatus] = useState<StepCounterStatusResult>(() =>
    getAndroidStepCounterStatus()
  );

  // 行程編輯器、草稿、循環範圍彈窗、刪除確認、蓋印動畫、通知權限與 Toast 狀態
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [editorDraft, setEditorDraft] = useState<EventEditorDraft | null>(null);
  const [editorScope, setEditorScope] = useState<{
    scope: RecurrenceScope;
    occurrenceDate: string;
    seriesEventId: string;
  } | null>(null);

  const [scopeDialogState, setScopeDialogState] = useState<{
    mode: "edit" | "delete";
    instance: CalendarEventInstance;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<CalendarEventInstance | null>(null);
  const [recentlyStampedId, setRecentlyStampedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<NotificationStatusResult>(() =>
    getAndroidNotificationStatus()
  );

  // 天氣狀態
  const [weatherData, setWeatherData] = useState<CachedWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const weatherCardRef = useRef<HTMLElement>(null);
  const weatherReqSeqRef = useRef(0);
  const activeCityRef = useRef<WeatherCity>(DEFAULT_WEATHER_CITY);
  const shouldReactWeatherRef = useRef(false);

  // 貓咪互動訊號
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
    setActiveTab("calendar");
  }, []);

  const reloadAlarms = useCallback(async () => {
    const list = await getAllAlarms().catch(() => []);
    setAlarms(list);
  }, []);

  /** 將原生已觸發的單次鬧鐘同步關閉於 SQLite，避免重複響鈴與狀態不一致 */
  const syncFiredOneShotAlarms = useCallback(async () => {
    const firedIds = getAndroidFiredOneShotAlarmIds();
    if (firedIds.length === 0) return;
    let updated = false;
    for (const id of firedIds) {
      await toggleAlarmEnabled(id, false).catch(() => {});
      updated = true;
    }
    clearAndroidFiredOneShotAlarmIds();
    if (updated) {
      await reloadAlarms();
      rescheduleAndroidAlarms();
      refreshAndroidWidgets();
    }
  }, [reloadAlarms]);

  const reloadNotes = useCallback(async () => {
    const list = await getAllNotes().catch(() => []);
    setNotes(list);
  }, []);

  const reloadSteps = useCallback(async (anchorToday: Date = today) => {
    const endKey = formatDateKey(anchorToday);
    const startKey = formatDateKey(addDays(anchorToday, -60));
    const list = await getDailyStepsRange(startKey, endKey).catch(() => []);
    setStepRecords(list);
  }, [today]);

  const persistNativeStepsHistory = useCallback(
    async (payload: StepSyncResult, goal: number) => {
      const entries = Object.entries(payload.history ?? {});
      for (const [dateKey, steps] of entries) {
        if (isValidDateKey(dateKey) && typeof steps === "number" && Number.isFinite(steps)) {
          // 歷史日期保留各自原本的目標值，僅今日套用目前設定目標
          await upsertDailySteps(dateKey, steps, goal, {
            preserveExistingGoal: dateKey !== payload.todayKey,
          }).catch(() => {});
        }
      }
      if (payload.todayKey && isValidDateKey(payload.todayKey)) {
        await upsertDailySteps(payload.todayKey, payload.todaySteps, goal, {
          preserveExistingGoal: false,
        }).catch(() => {});
      }
      await reloadSteps();
    },
    [reloadSteps]
  );

  // 初始化 SQLite／本機資料
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initDatabase();
        const [loadedSettings, loadedHolidays, loadedAlarms, loadedNotes] = await Promise.all([
          getSettings(),
          getHolidayMap(),
          getAllAlarms(),
          getAllNotes(),
        ]);
        if (!active) return;
        setSettings(loadedSettings);
        if (loadedHolidays.size > 0) setHolidayMap(loadedHolidays);
        setAlarms(loadedAlarms);
        setNotes(loadedNotes);
        await syncFiredOneShotAlarms();
        refreshNotifStatus();
        setStepSensorStatus(getAndroidStepCounterStatus());

        // 啟動時同步原生步數快取至 SQLite daily_steps
        const nativeSteps = syncAndroidStepsNow();
        if (nativeSteps.available && nativeSteps.ok) {
          await persistNativeStepsHistory(nativeSteps, loadedSettings.step_goal);
        } else {
          await reloadSteps(getLocalToday());
        }

        const launchDate = consumeAndroidLaunchDate();
        if (launchDate) {
          navigateToDateKey(launchDate);
        }
        const launchTab = consumeAndroidLaunchTab();
        if (launchTab && VALID_TABS.includes(launchTab as AppTabId)) {
          setActiveTab(launchTab as AppTabId);
        }
      } catch (err) {
        if (!active) return;
        setDbError(err instanceof Error ? err.message : "無法初始化本機資料庫");
      }
    })();
    return () => {
      active = false;
    };
  }, [navigateToDateKey, persistNativeStepsHistory, refreshNotifStatus, reloadSteps]);

  // 監聽原生通知權限、日期導覽、分頁導覽與步數更新事件
  useEffect(() => {
    const onPermissionChanged = () => {
      refreshNotifStatus();
      setStepSensorStatus(getAndroidStepCounterStatus());
    };
    const onNavigateDate = (ev: Event) => {
      const custom = ev as CustomEvent<string>;
      if (typeof custom.detail === "string") navigateToDateKey(custom.detail);
    };
    const onNavigateTab = (ev: Event) => {
      const custom = ev as CustomEvent<string>;
      if (typeof custom.detail === "string" && VALID_TABS.includes(custom.detail as AppTabId)) {
        setActiveTab(custom.detail as AppTabId);
      }
    };
    const onStepsUpdated = (ev: Event) => {
      const custom = ev as CustomEvent<Partial<StepSyncResult>>;
      if (custom.detail && custom.detail.ok) {
        const res: StepSyncResult = {
          available: true,
          ok: true,
          todayKey: custom.detail.todayKey ?? formatDateKey(getLocalToday()),
          todaySteps: typeof custom.detail.todaySteps === "number" ? custom.detail.todaySteps : 0,
          history: custom.detail.history ?? {},
          error: null,
        };
        setStepSensorStatus((prev) => ({
          ...prev,
          todaySteps: res.todaySteps,
          baselineReady:
            custom.detail.baselineReady !== undefined
              ? Boolean(custom.detail.baselineReady)
              : prev.baselineReady,
          sensorType:
            typeof custom.detail.sensorType === "string"
              ? custom.detail.sensorType
              : prev.sensorType,
        }));
        persistNativeStepsHistory(res, settings.step_goal);
      }
    };

    window.addEventListener("lihua:permission-changed", onPermissionChanged);
    window.addEventListener("lihua:navigate-date", onNavigateDate);
    window.addEventListener("lihua:navigate-tab", onNavigateTab);
    window.addEventListener("lihua:steps-updated", onStepsUpdated);
    return () => {
      window.removeEventListener("lihua:permission-changed", onPermissionChanged);
      window.removeEventListener("lihua:navigate-date", onNavigateDate);
      window.removeEventListener("lihua:navigate-tab", onNavigateTab);
      window.removeEventListener("lihua:steps-updated", onStepsUpdated);
    };
  }, [navigateToDateKey, persistNativeStepsHistory, refreshNotifStatus, settings.step_goal]);

  // 字體縮放同步
  useEffect(() => {
    const scale = FONT_SCALES[settings.font_size] ?? 1.0;
    document.documentElement.style.setProperty("--fs", String(scale));
  }, [settings.font_size]);

  // 載入月曆 42 格行程統計（已展開循環）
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
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [viewYear, viewMonth, settings.week_start, eventsVersion]);

  // 載入所選日期行程列表（已展開循環＋套用單日覆寫）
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

  // 跨午夜日期檢查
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
        syncFiredOneShotAlarms();
        setStepSensorStatus(getAndroidStepCounterStatus());
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshNotifStatus, syncFiredOneShotAlarms]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (stampTimerRef.current !== null) window.clearTimeout(stampTimerRef.current);
    };
  }, []);

  // 天氣載入（支援 368 鄉鎮市區、舊版縣市名與自訂全球搜尋座標）
  const loadWeatherForCity = useCallback(
    async (
      city: WeatherCity,
      customLoc: WeatherCustomLocation | null,
      options?: { force?: boolean; react?: boolean }
    ) => {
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
          refreshAndroidWidgets();
          return;
        }
      } else {
        setWeatherData(null);
      }

      setWeatherLoading(true);
      try {
        const fresh = await fetchCityWeather(city, customLoc);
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

  const activeCustomLocation =
    settings.weather_custom_location &&
    isValidCustomLocation(settings.weather_custom_location) &&
    settings.weather_custom_location.name === settings.weather_city
      ? settings.weather_custom_location
      : null;

  const activeCity: WeatherCity =
    activeCustomLocation || isValidWeatherCity(settings.weather_city)
      ? settings.weather_city
      : DEFAULT_WEATHER_CITY;

  useEffect(() => {
    loadWeatherForCity(activeCity, activeCustomLocation, { react: shouldReactWeatherRef.current });
  }, [loadWeatherForCity, activeCity, activeCustomLocation]);

  // 翻月與鍵盤操作（僅日曆分頁）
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== "calendar" || editorOpen || deleteTarget || scopeDialogState) return;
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
  }, [activeTab, handleShiftMonth, settingsOpen, editorOpen, deleteTarget, scopeDialogState]);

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
      updateSetting(key, value)
        .then(() => {
          if (key === "step_goal") {
            refreshAndroidWidgets();
          }
        })
        .catch((err) => {
          setDbError(err instanceof Error ? err.message : "設定儲存失敗");
        });
      if (key === "muted" && value === false) {
        emitCatAction("unmute");
      }
    },
    [emitCatAction]
  );

  // 定位（比對台灣 368 鄉鎮市區）
  const applyLocatedCoords = useCallback(
    (detail: NativeLocationEventDetail) => {
      setLocating(false);
      if (detail.ok && typeof detail.lat === "number" && typeof detail.lon === "number") {
        const nearest = findNearestCity(detail.lat, detail.lon);
        shouldReactWeatherRef.current = true;
        handleUpdateSetting("weather_custom_location", null);
        handleUpdateSetting("weather_city", nearest);
        showToast(`已定位，顯示最近地點：${nearest}`);
      } else {
        showToast(`暫時無法定位，維持目前地點：${activeCityRef.current}`);
      }
    },
    [handleUpdateSetting, showToast]
  );

  useEffect(() => {
    const onLocationResult = (ev: Event) => {
      const custom = ev as CustomEvent<NativeLocationEventDetail>;
      if (custom.detail) applyLocatedCoords(custom.detail);
    };
    window.addEventListener("lihua:location-result", onLocationResult);
    return () => window.removeEventListener("lihua:location-result", onLocationResult);
  }, [applyLocatedCoords]);

  const handleLocateWeather = useCallback(() => {
    if (locating) return;
    setLocating(true);
    showToast("定位中，找離你最近的鄉鎮市區…");

    if (requestAndroidCoarseLocation()) return;

    if (!navigator.geolocation) {
      applyLocatedCoords({ ok: false, reason: "unsupported" });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyLocatedCoords({ ok: true, lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      () => {
        applyLocatedCoords({ ok: false, reason: "denied" });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 }
    );
  }, [applyLocatedCoords, locating, showToast]);

  // ---------- 行程新增／編輯／循環範圍／完成／刪除 ----------
  const handleOpenAdd = useCallback(() => {
    setEditorDraft(null);
    setEditingEvent(null);
    setEditorScope(null);
    setEditorOpen(true);
  }, []);

  const handleOpenEdit = useCallback((ev: CalendarEventInstance) => {
    if (ev.is_recurring) {
      setScopeDialogState({ mode: "edit", instance: ev });
      return;
    }
    setEditorDraft(null);
    setEditorScope(null);
    setEditingEvent(ev);
    setEditorOpen(true);
  }, []);

  const handleRequestDelete = useCallback((ev: CalendarEventInstance) => {
    if (ev.is_recurring) {
      setScopeDialogState({ mode: "delete", instance: ev });
      return;
    }
    setDeleteTarget(ev);
  }, []);

  const handleScopeSelected = useCallback(
    async (scope: RecurrenceScope) => {
      if (!scopeDialogState) return;
      const { mode, instance } = scopeDialogState;
      setScopeDialogState(null);

      if (mode === "edit") {
        setEditorDraft(null);
        if (scope === "all") {
          const master = (await getEventById(instance.id)) ?? instance;
          setEditingEvent(master);
          setEditorScope({ scope: "all", occurrenceDate: instance.date, seriesEventId: instance.id });
        } else if (scope === "single") {
          setEditingEvent(instance);
          setEditorScope({
            scope: "single",
            occurrenceDate: instance.date,
            seriesEventId: instance.id,
          });
        } else {
          // future：以當天為新系列起始日
          setEditingEvent({ ...instance, date: instance.date });
          setEditorScope({
            scope: "future",
            occurrenceDate: instance.date,
            seriesEventId: instance.id,
          });
        }
        setEditorOpen(true);
        return;
      }

      // delete 範圍處理
      try {
        if (scope === "single") {
          await upsertEventOverride(instance.id, instance.date, { status: "skipped" });
          showToast(`已略過 ${instance.date.replace(/-/g, "/")} 這一天`);
        } else if (scope === "future") {
          const master = await getEventById(instance.id);
          if (master) {
            const cut = truncateRecurrenceBefore(master, instance.date);
            if (cut.shouldDeleteOriginal) {
              await deleteEvent(master.id);
            } else {
              await updateEventRecurrenceRaw(master.id, cut.updatedRecurrence);
              await deleteEventOverridesForEvent(master.id, instance.date);
            }
          }
          showToast("已停止這天及之後的循環行程");
        } else {
          await deleteEvent(instance.id);
          showToast("已刪除全部循環行程");
        }
        syncNativeAfterEventChange();
        handleEventsChanged();
      } catch (err) {
        showToast(`刪除失敗：${err instanceof Error ? err.message : "請再試一次"}`);
      }
    },
    [handleEventsChanged, scopeDialogState, showToast]
  );

  const handleSaveEvent = useCallback(
    async (input: EventFormInput, editingId: string | null) => {
      let saved: CalendarEvent;

      if (editorScope && editorScope.scope === "single") {
        await upsertEventOverride(editorScope.seriesEventId, editorScope.occurrenceDate, {
          title: input.title,
          start_time: input.all_day ? null : input.start_time,
          end_time: input.all_day || !input.end_time ? null : input.end_time,
          all_day: input.all_day ? 1 : 0,
          reminder_minutes: input.reminder_minutes,
          category: input.category,
          note: input.note,
        });
        saved = {
          ...(editingEvent as CalendarEvent),
          title: input.title,
          start_time: input.all_day ? null : input.start_time,
          end_time: input.all_day || !input.end_time ? null : input.end_time,
          all_day: input.all_day ? 1 : 0,
          reminder_minutes: input.reminder_minutes,
          category: input.category,
          note: input.note,
          date: editorScope.occurrenceDate,
        };
      } else if (editorScope && editorScope.scope === "future") {
        const master = await getEventById(editorScope.seriesEventId);
        if (master) {
          const cut = truncateRecurrenceBefore(master, editorScope.occurrenceDate);
          if (cut.shouldDeleteOriginal) {
            await deleteEvent(master.id);
          } else {
            await updateEventRecurrenceRaw(master.id, cut.updatedRecurrence);
            await deleteEventOverridesForEvent(master.id, editorScope.occurrenceDate);
          }
        }
        saved = await createEvent(input);
      } else if (editingId) {
        saved = await updateEvent(editingId, input);
      } else {
        saved = await createEvent(input);
      }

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
      setEditorDraft(null);
      setEditorScope(null);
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
    [
      editingEvent,
      editorScope,
      handleEventsChanged,
      navigateToDateKey,
      notifStatus,
      refreshNotifStatus,
      showToast,
    ]
  );

  const handleToggleDone = useCallback(
    async (ev: CalendarEventInstance) => {
      const nextDone = ev.done !== 1;
      const stampKey = `${ev.id}@${ev.date}`;
      try {
        if (ev.is_recurring) {
          await upsertEventOverride(ev.id, ev.date, { status: nextDone ? "done" : "normal" });
        } else {
          await toggleEventDone(ev.id, nextDone);
        }
        syncNativeAfterEventChange();
        handleEventsChanged();
        if (nextDone) {
          setRecentlyStampedId(stampKey);
          if (stampTimerRef.current !== null) window.clearTimeout(stampTimerRef.current);
          stampTimerRef.current = window.setTimeout(() => {
            setRecentlyStampedId(null);
            stampTimerRef.current = null;
          }, 900);
          emitCatAction("event-done");
          showToast("完成！肉球印章蓋好了");
        } else {
          setRecentlyStampedId((prev) => (prev === stampKey ? null : prev));
          showToast("已取消完成");
        }
      } catch (err) {
        showToast(`更新失敗：${err instanceof Error ? err.message : "請再試一次"}`);
      }
    },
    [emitCatAction, handleEventsChanged, showToast]
  );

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

  // 記事一鍵轉行程
  const handleConvertNoteToEvent = useCallback((draft: { title: string; note: string }) => {
    setEditingEvent(null);
    setEditorScope(null);
    setEditorDraft(draft);
    setActiveTab("calendar");
    setEditorOpen(true);
  }, []);

  // 鬧鐘 CRUD wrappers（同步刷新時間小工具）
  const handleCreateAlarm = useCallback(
    async (input: AlarmInput) => {
      await createAlarm(input);
      await reloadAlarms();
      refreshAndroidWidgets();
    },
    [reloadAlarms]
  );
  const handleUpdateAlarm = useCallback(
    async (id: string, input: AlarmInput) => {
      await updateAlarm(id, input);
      await reloadAlarms();
      refreshAndroidWidgets();
    },
    [reloadAlarms]
  );
  const handleToggleAlarm = useCallback(
    async (id: string, enabled: boolean) => {
      await toggleAlarmEnabled(id, enabled);
      await reloadAlarms();
      refreshAndroidWidgets();
    },
    [reloadAlarms]
  );
  const handleDeleteAlarm = useCallback(
    async (id: string) => {
      await deleteAlarm(id);
      await reloadAlarms();
      refreshAndroidWidgets();
    },
    [reloadAlarms]
  );

  // 記事 CRUD wrappers（同步刷新記事小工具）
  const handleCreateNote = useCallback(
    async (input: NoteSaveInput) => {
      await createNote(input);
      await reloadNotes();
      refreshAndroidWidgets();
    },
    [reloadNotes]
  );
  const handleUpdateNote = useCallback(
    async (id: string, input: NoteSaveInput) => {
      await updateNote(id, input);
      await reloadNotes();
      refreshAndroidWidgets();
    },
    [reloadNotes]
  );
  const handleToggleNotePin = useCallback(
    async (id: string, pinned: boolean) => {
      await toggleNotePinned(id, pinned);
      await reloadNotes();
      refreshAndroidWidgets();
    },
    [reloadNotes]
  );
  const handleDeleteNote = useCallback(
    async (id: string) => {
      await deleteNote(id);
      await reloadNotes();
      refreshAndroidWidgets();
    },
    [reloadNotes]
  );

  // 計步器同步與預覽模擬（同步刷新計步小工具）
  const handleSyncStepsNow = useCallback(async () => {
    const res = syncAndroidStepsNow();
    if (res.available && res.ok) {
      await persistNativeStepsHistory(res, settings.step_goal);
      refreshAndroidWidgets();
      const nextStatus = getAndroidStepCounterStatus();
      setStepSensorStatus(nextStatus);
      if (nextStatus.sensorSupported && !nextStatus.baselineReady && res.todaySteps === 0) {
        showToast("計步感測器已待命，拿著手機走動幾步後就會即時更新！");
      } else {
        showToast(`已同步最新步數：${res.todaySteps.toLocaleString()} 步`);
      }
    } else {
      await reloadSteps();
      refreshAndroidWidgets();
      showToast("已重新讀取本機步數紀錄");
    }
  }, [persistNativeStepsHistory, reloadSteps, settings.step_goal, showToast]);

  const handleAddDemoSteps = useCallback(
    async (delta: number) => {
      const todayKey = formatDateKey(today);
      const cur = stepRecords.find((r) => r.date === todayKey)?.steps ?? 0;
      await upsertDailySteps(todayKey, cur + delta, settings.step_goal);
      await reloadSteps(today);
      showToast(`已模擬新增 ${delta} 步`);
    },
    [reloadSteps, settings.step_goal, stepRecords, today, showToast]
  );

  const liveWeatherInfo = weatherData ? wxInfo(weatherData.payload.current.code) : null;
  const wxMode: WeatherReactionMode = liveWeatherInfo ? liveWeatherInfo.mode : "default";
  const wxCold = weatherData ? isColdWeather(weatherData.payload.current.temp) : false;

  const homeLayout = useMemo(
    () => normalizeHomeLayout(settings.home_layout),
    [settings.home_layout]
  );
  const isWeatherCardVisible = homeLayout.some((b) => b.id === "weather" && b.visible);
  const landscapeColumns = useMemo(() => splitLandscapeColumns(homeLayout), [homeLayout]);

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
            onRefresh={() =>
              loadWeatherForCity(activeCity, activeCustomLocation, { force: true, react: true })
            }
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
            onRequestDelete={handleRequestDelete}
          />
        );
    }
  };

  return (
    <div className="app-shell has-bottom-nav">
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

      <main className={`app-main${activeTab === "calendar" && isLandscapeDual ? " is-dual" : ""}`}>
        {activeTab === "calendar" ? (
          isLandscapeDual ? (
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
          )
        ) : null}

        {activeTab === "clock" ? (
          <ClockTab
            alarms={alarms}
            worldClocks={settings.world_clocks}
            muted={settings.muted}
            notifStatus={notifStatus}
            onCreateAlarm={handleCreateAlarm}
            onUpdateAlarm={handleUpdateAlarm}
            onToggleAlarm={handleToggleAlarm}
            onDeleteAlarm={handleDeleteAlarm}
            onUpdateWorldClocks={(next) => handleUpdateSetting("world_clocks", next)}
            onRequestNotifPermission={() => {
              requestAndroidNotificationPermission();
              window.setTimeout(refreshNotifStatus, 500);
            }}
            onShowToast={showToast}
          />
        ) : null}

        {activeTab === "notes" ? (
          <NotesTab
            notes={notes}
            onCreateNote={handleCreateNote}
            onUpdateNote={handleUpdateNote}
            onTogglePin={handleToggleNotePin}
            onDeleteNote={handleDeleteNote}
            onConvertToEvent={handleConvertNoteToEvent}
            onShowToast={showToast}
          />
        ) : null}

        {activeTab === "steps" ? (
          <StepsTab
            isNative={isNative}
            todayKey={formatDateKey(today)}
            stepGoal={settings.step_goal}
            records={stepRecords}
            sensorStatus={stepSensorStatus}
            onSyncNow={handleSyncStepsNow}
            onRequestPermission={() => {
              requestAndroidActivityPermission();
              window.setTimeout(() => {
                setStepSensorStatus(getAndroidStepCounterStatus());
              }, 800);
            }}
            onUpdateGoal={(goal) => handleUpdateSetting("step_goal", goal)}
            onAddDemoSteps={handleAddDemoSteps}
            onShowToast={showToast}
          />
        ) : null}

        {!isNative ? (
          <p className="app-pwa-footer" role="note">
            網頁預覽模式：小工具、背景鬧鐘與硬體計步需使用 Android App
          </p>
        ) : null}
      </main>

      {/* 固定底部 4 分頁導覽列 */}
      <nav className="bottom-nav" aria-label="主要功能導覽">
        {(
          [
            ["calendar", "日曆", CalendarTabIcon],
            ["clock", "時間", ClockTabIcon],
            ["notes", "記事", NotesTabIcon],
            ["steps", "計步", StepsTabIcon],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              className={`bottom-nav-btn${active ? " is-active" : ""}`}
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveTab(id)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <EventEditor
        open={editorOpen}
        initialDate={formatDateKey(selectedDate)}
        defaultReminderMinutes={settings.default_reminder_minutes}
        editingEvent={editingEvent}
        draft={editorDraft}
        singleOverrideOnly={editorScope?.scope === "single"}
        onSave={handleSaveEvent}
        onShowToast={showToast}
        onClose={() => {
          setEditorOpen(false);
          setEditingEvent(null);
          setEditorDraft(null);
          setEditorScope(null);
        }}
      />

      <RecurrenceScopeDialog
        open={scopeDialogState !== null}
        mode={scopeDialogState?.mode ?? "edit"}
        eventTitle={scopeDialogState?.instance.title ?? ""}
        occurrenceDate={scopeDialogState?.instance.date ?? ""}
        onSelect={handleScopeSelected}
        onCancel={() => setScopeDialogState(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="確定要刪除這筆行程嗎？"
        description={
          deleteTarget
            ? `即將刪除「${deleteTarget.title}」（${deleteTarget.date.replace(/-/g, "/")}），刪除後無法復原。`
            : ""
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
          reloadAlarms();
          reloadNotes();
          reloadSteps();
          rescheduleAndroidAlarms();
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
