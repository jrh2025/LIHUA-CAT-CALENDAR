// 設定底部抽屜元件（含 M2 提醒設定、分區天氣地點、親切版桌面小工具、M6 JSON 備份／Google 日曆 .ics／關於頁／隱藏開發者除錯工具）

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  BACKUP_MAX_BYTES,
  buildBackupFilename,
  buildBackupPayload,
  validateBackupText,
  type ValidatedBackup,
} from "../lib/backup";
import { APP_NAME, APP_VERSION, FONT_LABELS } from "../lib/constants";
import {
  deleteSpikeTestEvents,
  getAllAlarms,
  getAllDailySteps,
  getAllEventOverrides,
  getAllEvents,
  getAllNoteAttachments,
  getAllNotes,
  getEventCount,
  insertSpikeTestEvent,
  mergeImportedEvents,
  replaceAllFromBackup,
} from "../lib/db";
import { REMINDER_OPTIONS } from "../lib/events";
import {
  ICS_MAX_BYTES,
  buildIcsFilename,
  dedupeImportedEvents,
  exportEventsToIcs,
  parseIcsToEvents,
} from "../lib/ics";
import {
  HOME_BLOCK_META,
  cloneDefaultHomeLayout,
  isDefaultHomeLayout,
  moveHomeBlock,
  normalizeHomeLayout,
  toggleHomeBlockVisible,
} from "../lib/layout";
import {
  OVERSEAS_CITIES,
  TW_COUNTY_GROUPS,
  filterLocalLocations,
  getCountyOfLocation,
  searchGlobalLocations,
} from "../lib/weather";
import {
  exportAndShareAndroidFile,
  getAndroidWidgetSummary,
  getRustSqlitePath,
  inspectAndroidWidgetSqlite,
  openAndroidExactAlarmSettings,
  openAndroidNotificationSettings,
  openExternalAndroidUrl,
  replaceAndroidStepsHistory,
  requestAndroidNotificationPermission,
  requestPinAndroidWidget,
  rescheduleAndroidAlarms,
  syncNativeAfterEventChange,
  type AndroidWidgetKind,
  type NotificationStatusResult,
  type ReminderRescheduleResult,
  type WidgetBridgeResult,
  type WidgetSummaryResult,
} from "../lib/widgetBridge";
import type {
  AppSettings,
  CalendarEvent,
  FontSizeKey,
  ReminderMinutes,
  WeatherCity,
  WeatherCustomLocation,
} from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface SettingsSheetProps {
  open: boolean;
  settings: AppSettings;
  isNative: boolean;
  todayKey: string;
  notifStatus: NotificationStatusResult;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onSettingsReplaced: (nextSettings: AppSettings) => void;
  onEventsChanged: () => void;
  onRefreshNotifStatus: () => void;
  onShowToast: (message: string) => void;
  onClose: () => void;
}

const FONT_KEYS: readonly FontSizeKey[] = ["standard", "large", "xlarge"];
const CAT_PARTNER_NAME = "小狸花貓 Tabby";
const CAT_PARTNER_URL = "https://www.facebook.com/share/1FGfMrHHH8/";

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}

function ToggleRow({ id, label, description, checked, onToggle }: ToggleRowProps) {
  return (
    <div className="set-row">
      <div className="set-info">
        <div className="set-lab" id={`${id}-label`}>
          {label}
        </div>
        <div className="set-desc">{description}</div>
      </div>
      <button
        type="button"
        className={`switch-btn${checked ? " is-on" : ""}`}
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        onClick={() => onToggle(!checked)}
      />
    </div>
  );
}

/** 瀏覽器／PWA 下載文字檔 */
function triggerBrowserDownload(filename: string, mimeType: string, content: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface PendingJsonImport {
  data: ValidatedBackup;
  currentCount: number;
}

interface PendingIcsImport {
  events: CalendarEvent[];
  toAddCount: number;
  skippedDupCount: number;
  skippedInvalid: number;
  warnings: string[];
}

export function SettingsSheet({
  open,
  settings,
  isNative,
  todayKey,
  notifStatus,
  onUpdateSetting,
  onSettingsReplaced,
  onEventsChanged,
  onRefreshNotifStatus,
  onShowToast,
  onClose,
}: SettingsSheetProps) {
  const [widgetSummary, setWidgetSummary] = useState<WidgetSummaryResult>(() =>
    getAndroidWidgetSummary()
  );
  const [widgetSyncBusy, setWidgetSyncBusy] = useState(false);

  // 隱藏開發者除錯工具（在「關於」區塊連續點擊版本號 5 下開啟）
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const verTapCountRef = useRef(0);
  const verTapTimeRef = useRef(0);

  const [spikeBusy, setSpikeBusy] = useState(false);
  const [rustDbPath, setRustDbPath] = useState<string | null>(null);
  const [bridgeResult, setBridgeResult] = useState<WidgetBridgeResult | null>(null);
  const [reminderResult, setReminderResult] = useState<ReminderRescheduleResult | null>(null);
  const [spikeHint, setSpikeHint] = useState<string | null>(null);

  const sheetBodyRef = useRef<HTMLDivElement>(null);

  // 每次開啟設定頁時刷新桌面小工具放置狀態並回到頂端
  useEffect(() => {
    if (open) {
      setWidgetSummary(getAndroidWidgetSummary());
      if (sheetBodyRef.current) {
        sheetBodyRef.current.scrollTop = 0;
      }
    }
  }, [open]);

  // M6 JSON 備份狀態
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupErrors, setBackupErrors] = useState<string[]>([]);
  const [pendingJson, setPendingJson] = useState<PendingJsonImport | null>(null);

  // 天氣 368 鄉鎮市區兩段式選擇與全球城鎮搜尋狀態
  const [selectedCounty, setSelectedCounty] = useState<string>(
    () => getCountyOfLocation(settings.weather_city) || "台南市"
  );
  const [localFilterQuery, setLocalFilterQuery] = useState("");
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalResults, setGlobalResults] = useState<WeatherCustomLocation[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState<string | null>(null);

  useEffect(() => {
    const county = getCountyOfLocation(settings.weather_city);
    if (county) setSelectedCounty(county);
  }, [settings.weather_city]);

  // M6 Google 日曆 .ics 互通狀態
  const icsInputRef = useRef<HTMLInputElement>(null);
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsErrors, setIcsErrors] = useState<string[]>([]);
  const [pendingIcs, setPendingIcs] = useState<PendingIcsImport | null>(null);

  if (!open) return null;

  const exportFileCrossPlatform = (filename: string, mimeType: string, content: string): string => {
    if (isNative) {
      const res = exportAndShareAndroidFile(filename, mimeType, content);
      if (res.available && res.ok) {
        return `已開啟分享：${res.filename ?? filename}`;
      }
      if (res.available && !res.ok) {
        throw new Error(res.error ?? "無法開啟系統分享");
      }
    }
    triggerBrowserDownload(filename, mimeType, content);
    return `已下載：${filename}`;
  };

  // ---------- JSON 備份匯出／匯入（v2 完整資料） ----------
  const handleExportJson = async () => {
    setBackupBusy(true);
    setBackupErrors([]);
    try {
      const [events, eventOverrides, alarms, notes, noteAttachments, dailySteps] =
        await Promise.all([
          getAllEvents(),
          getAllEventOverrides(),
          getAllAlarms(),
          getAllNotes(),
          getAllNoteAttachments(),
          getAllDailySteps(),
        ]);
      const payload = buildBackupPayload(events, settings, new Date(), {
        event_overrides: eventOverrides,
        alarms,
        notes,
        note_attachments: noteAttachments,
        daily_steps: dailySteps,
      });
      const filename = buildBackupFilename();
      const msg = exportFileCrossPlatform(
        filename,
        "application/json",
        JSON.stringify(payload, null, 2)
      );
      onShowToast(
        `${msg}（行程 ${events.length}／鬧鐘 ${alarms.length}／記事 ${notes.length}）`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBackupErrors([`匯出失敗：${msg}`]);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleJsonFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setBackupBusy(true);
    setBackupErrors([]);
    try {
      if (file.size > BACKUP_MAX_BYTES) {
        const maxMb = Math.round(BACKUP_MAX_BYTES / (1024 * 1024));
        setBackupErrors([
          `備份檔案過大（上限 ${maxMb} MB，目前約 ${(file.size / (1024 * 1024)).toFixed(1)} MB）`,
        ]);
        return;
      }
      const text = await file.text();
      const validated = validateBackupText(text, file.size, Date.now());
      if (!validated.ok) {
        setBackupErrors(validated.errors);
        return;
      }
      const currentCount = await getEventCount();
      setPendingJson({ data: validated.data, currentCount });
    } catch (err) {
      setBackupErrors([`讀取備份檔失敗：${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleConfirmJsonImport = async () => {
    if (!pendingJson) return;
    const { data } = pendingJson;
    setPendingJson(null);
    setBackupBusy(true);
    setBackupErrors([]);
    try {
      const nextSettings = await replaceAllFromBackup(data.events, data.settings, {
        event_overrides: data.event_overrides,
        alarms: data.alarms,
        notes: data.notes,
        note_attachments: data.note_attachments,
        daily_steps: data.daily_steps,
      });
      if (data.daily_steps !== undefined) {
        replaceAndroidStepsHistory(data.daily_steps);
      }
      onSettingsReplaced(nextSettings);
      onEventsChanged();
      syncNativeAfterEventChange();
      rescheduleAndroidAlarms();
      onRefreshNotifStatus();
      onShowToast(`已還原 ${data.events.length} 筆行程與完整備份（v${data.version}）`);
    } catch (err) {
      setBackupErrors([`還原失敗：${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setBackupBusy(false);
    }
  };

  // ---------- Google 日曆 .ics 匯出／匯入（零權限） ----------
  const handleExportIcs = async () => {
    setIcsBusy(true);
    setIcsErrors([]);
    try {
      const events = await getAllEvents();
      if (events.length === 0) {
        setIcsErrors(["目前沒有可匯出的行程，先新增一筆行程吧"]);
        return;
      }
      const icsContent = exportEventsToIcs(events);
      const filename = buildIcsFilename();
      const msg = exportFileCrossPlatform(filename, "text/calendar", icsContent);
      onShowToast(`${msg}（可匯入 Google 日曆）`);
    } catch (err) {
      setIcsErrors([`匯出 .ics 失敗：${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setIcsBusy(false);
    }
  };

  const handleIcsFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIcsBusy(true);
    setIcsErrors([]);
    try {
      if (file.size > ICS_MAX_BYTES) {
        setIcsErrors([
          `檔案過大（上限 10 MB，目前約 ${(file.size / (1024 * 1024)).toFixed(1)} MB）`,
        ]);
        return;
      }
      const text = await file.text();
      const parsed = parseIcsToEvents(text, file.size);
      if (!parsed.ok) {
        setIcsErrors(parsed.errors);
        return;
      }
      const existing = await getAllEvents();
      const { toInsert, skipped } = dedupeImportedEvents(existing, parsed.events);
      setPendingIcs({
        events: parsed.events,
        toAddCount: toInsert.length,
        skippedDupCount: skipped,
        skippedInvalid: parsed.skippedInvalid,
        warnings: parsed.warnings,
      });
    } catch (err) {
      setIcsErrors([`讀取 .ics 檔失敗：${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setIcsBusy(false);
    }
  };

  const handleConfirmIcsImport = async () => {
    if (!pendingIcs) return;
    const target = pendingIcs;
    setPendingIcs(null);
    setIcsBusy(true);
    setIcsErrors([]);
    try {
      const res = await mergeImportedEvents(target.events);
      onEventsChanged();
      syncNativeAfterEventChange();
      onRefreshNotifStatus();
      onShowToast(
        res.skipped > 0
          ? `已匯入 ${res.added} 筆，略過重複 ${res.skipped} 筆`
          : `已從 .ics 匯入 ${res.added} 筆行程`
      );
    } catch (err) {
      setIcsErrors([`合併匯入失敗：${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setIcsBusy(false);
    }
  };

  // ---------- 親切版桌面小工具操作（不寫入假行程） ----------
  const handleSyncWidgetsNow = () => {
    setWidgetSyncBusy(true);
    try {
      const synced = syncNativeAfterEventChange();
      const summary = getAndroidWidgetSummary();
      setWidgetSummary(summary);
      onRefreshNotifStatus();
      const count =
        typeof synced.widgets.updatedCount === "number"
          ? synced.widgets.updatedCount
          : summary.placedCount;
      if (count > 0) {
        onShowToast(`已更新 ${count} 個桌面小工具`);
      } else {
        onShowToast("已同步最新資料，目前桌面尚未放置小工具");
      }
    } finally {
      setWidgetSyncBusy(false);
    }
  };

  const handlePinWidget = (size: AndroidWidgetKind) => {
    const labelMap: Record<AndroidWidgetKind, string> = {
      "2x2": "2×2 日曆",
      "4x2": "4×2 日曆",
      "5x3": "5×3 大字日曆",
      clock: "時間（鬧鐘）",
      notes: "記事本",
      steps: "計步器",
    };
    const label = labelMap[size];
    const res = requestPinAndroidWidget(size);
    if (res.ok) {
      onShowToast(`請在系統提示中確認加入${label}小工具`);
    } else if (!res.supported) {
      onShowToast("目前桌面啟動器不支援一鍵加入，請參考下方手動方式");
    } else {
      onShowToast("無法開啟加入視窗，請試著長按桌面手動加入");
    }
  };

  // ---------- 關於區塊版本號連點 5 下開啟除錯工具 ----------
  const handleVersionTap = () => {
    const now = Date.now();
    if (now - verTapTimeRef.current > 2000) {
      verTapCountRef.current = 1;
    } else {
      verTapCountRef.current += 1;
    }
    verTapTimeRef.current = now;

    if (verTapCountRef.current >= 5) {
      verTapCountRef.current = 0;
      setDevToolsOpen((prev) => {
        if (!prev) {
          onShowToast("已開啟開發者除錯工具");
        }
        return true;
      });
    }
  };

  // ---------- 隱藏開發者除錯按鈕（原 M5 診斷） ----------
  const handleWriteAndRefresh = async () => {
    setSpikeBusy(true);
    setSpikeHint(null);
    try {
      await insertSpikeTestEvent(todayKey, "小狸花小工具測試行程");
      onEventsChanged();
      const rPath = await getRustSqlitePath();
      const synced = syncNativeAfterEventChange();
      setRustDbPath(rPath);
      setBridgeResult(synced.widgets);
      setReminderResult(synced.reminders);
      onRefreshNotifStatus();
      setSpikeHint("已寫入測試行程並同步小工具與提醒排程");
    } catch (err) {
      setSpikeHint(`寫入失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSpikeBusy(false);
    }
  };

  const handleInspect = async () => {
    setSpikeBusy(true);
    setSpikeHint(null);
    try {
      const [rPath, res] = await Promise.all([
        getRustSqlitePath(),
        Promise.resolve(inspectAndroidWidgetSqlite()),
      ]);
      setRustDbPath(rPath);
      setBridgeResult(res);
      onRefreshNotifStatus();
    } finally {
      setSpikeBusy(false);
    }
  };

  const handleClearSpike = async () => {
    setSpikeBusy(true);
    setSpikeHint(null);
    try {
      const removed = await deleteSpikeTestEvents();
      onEventsChanged();
      const synced = syncNativeAfterEventChange();
      setBridgeResult(synced.widgets);
      setReminderResult(synced.reminders);
      setSpikeHint(`已清除 ${removed} 筆測試行程`);
    } catch (err) {
      setSpikeHint(`清除失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSpikeBusy(false);
    }
  };

  const homeLayout = normalizeHomeLayout(settings.home_layout);
  const homeLayoutIsDefault = isDefaultHomeLayout(homeLayout);

  const handleMoveBlock = (id: (typeof homeLayout)[number]["id"], delta: -1 | 1) => {
    onUpdateSetting("home_layout", moveHomeBlock(homeLayout, id, delta));
  };

  const handleToggleBlockVisible = (id: (typeof homeLayout)[number]["id"]) => {
    const res = toggleHomeBlockVisible(homeLayout, id);
    if (res.blockedLastVisible) {
      onShowToast("至少需保留一個主頁區塊");
      return;
    }
    onUpdateSetting("home_layout", res.layout);
  };

  const handleResetHomeLayout = () => {
    onUpdateSetting("home_layout", cloneDefaultHomeLayout());
    onShowToast("已恢復預設版面");
  };

  return (
    <>
      <div
        className="sheet-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="設定"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="sheet-card">
          <div className="sheet-grab" aria-hidden="true" />
          <h2 className="sheet-title">設定</h2>

          <div ref={sheetBodyRef} className="sheet-body">
            {/* 字體三段大小 */}
            <div className="set-row set-row-stack">
              <div className="set-info">
                <div className="set-lab">字體大小</div>
                <div className="set-desc">標準 1.0×／大 1.15×／特大 1.3×，小螢幕不切字</div>
              </div>
              <div className="seg-group" role="radiogroup" aria-label="字體大小">
                {FONT_KEYS.map((key) => {
                  const active = settings.font_size === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`seg-btn${active ? " is-active" : ""}`}
                      onClick={() => onUpdateSetting("font_size", key)}
                    >
                      {FONT_LABELS[key]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 每週起始日 */}
            <div className="set-row set-row-stack">
              <div className="set-info">
                <div className="set-lab">每週從哪天開始</div>
                <div className="set-desc">月曆第一欄顯示的星期</div>
              </div>
              <div className="seg-group" role="radiogroup" aria-label="每週起始日">
                {([0, 1] as const).map((day) => {
                  const active = settings.week_start === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`seg-btn${active ? " is-active" : ""}`}
                      onClick={() => onUpdateSetting("week_start", day)}
                    >
                      {day === 0 ? "週日" : "週一"}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 主頁版面配置（排序與顯示／隱藏，支援橫式雙欄方案 A） */}
            <div className="layout-card" aria-label="主頁版面配置">
              <div className="spike-title">主頁版面配置</div>
              <div className="spike-desc">
                調整主頁區塊上下順序或隱藏不需要的區塊；手機橫放時會自動排成「左：場景＋天氣｜右：月曆＋行程」雙欄桌曆。
              </div>
              <ul className="layout-list">
                {homeLayout.map((item, idx) => {
                  const meta = HOME_BLOCK_META[item.id];
                  return (
                    <li
                      key={item.id}
                      className={`layout-item${item.visible ? "" : " is-hidden"}`}
                    >
                      <div className="layout-info">
                        <div className="layout-name" id={`layout-${item.id}-label`}>
                          {meta.label}
                        </div>
                        <div className="layout-desc">{meta.description}</div>
                      </div>
                      <div className="layout-controls">
                        <button
                          type="button"
                          className="layout-move-btn"
                          aria-label={`將${meta.label}上移`}
                          disabled={idx === 0}
                          onClick={() => handleMoveBlock(item.id, -1)}
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          className="layout-move-btn"
                          aria-label={`將${meta.label}下移`}
                          disabled={idx === homeLayout.length - 1}
                          onClick={() => handleMoveBlock(item.id, 1)}
                        >
                          ▼
                        </button>
                        <button
                          type="button"
                          className={`switch-btn${item.visible ? " is-on" : ""}`}
                          role="switch"
                          aria-checked={item.visible}
                          aria-labelledby={`layout-${item.id}-label`}
                          onClick={() => handleToggleBlockVisible(item.id)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                className="spike-btn layout-reset-btn"
                disabled={homeLayoutIsDefault}
                onClick={handleResetHomeLayout}
              >
                恢復預設版面
              </button>
            </div>

            <ToggleRow
              id="opt-lunar"
              label="農曆日期"
              description="月曆格下方的農曆小字"
              checked={settings.show_lunar}
              onToggle={(v) => onUpdateSetting("show_lunar", v)}
            />

            <ToggleRow
              id="opt-terms"
              label="二十四節氣"
              description="月曆格內顯示節氣標籤"
              checked={settings.show_terms}
              onToggle={(v) => onUpdateSetting("show_terms", v)}
            />

            <ToggleRow
              id="opt-yiji"
              label="農曆宜忌"
              description="預設開啟，顯示於當日面板（民俗參考）"
              checked={settings.show_yiji}
              onToggle={(v) => onUpdateSetting("show_yiji", v)}
            />

            <ToggleRow
              id="opt-cat-sound"
              label="貓咪叫聲"
              description="點小狸花貓會喵一聲，也會偶爾自己喵"
              checked={!settings.muted}
              onToggle={(enabled) => onUpdateSetting("muted", !enabled)}
            />

            <ToggleRow
              id="opt-reduce-motion"
              label="降低動態"
              description="關閉貓咪與背景粒子動態效果，更加省電"
              checked={settings.reduce_motion}
              onToggle={(v) => onUpdateSetting("reduce_motion", v)}
            />

            {/* 天氣地點：台灣 368 鄉鎮市區＋海外熱門＋選用全球小鎮線上搜尋 */}
            <div className="set-row set-row-stack wx-picker-card">
              <div className="set-info">
                <div className="set-lab">天氣地點（目前：{settings.weather_city}）</div>
                <div className="set-desc">
                  內建台灣 368 鄉鎮市區與海外熱門城市，也可線上搜尋全球小鎮
                </div>
              </div>

              <input
                type="search"
                className="field-input"
                placeholder="快篩台灣鄉鎮或海外城市（如：永康、淡水、東京）"
                aria-label="快篩台灣鄉鎮或海外城市"
                value={localFilterQuery}
                onChange={(e) => setLocalFilterQuery(e.target.value)}
              />
              {localFilterQuery.trim() ? (
                <div className="wx-search-results">
                  {filterLocalLocations(localFilterQuery).length === 0 ? (
                    <div className="wx-search-empty">找不到符合的內建地點，可試試下方全球搜尋</div>
                  ) : (
                    filterLocalLocations(localFilterQuery).map((item) => (
                      <button
                        key={item.name}
                        type="button"
                        className="wx-search-chip"
                        onClick={() => {
                          onUpdateSetting("weather_custom_location", null);
                          onUpdateSetting("weather_city", item.name);
                          setLocalFilterQuery("");
                          onShowToast(`已切換天氣地點：${item.label}`);
                        }}
                      >
                        {item.label}
                      </button>
                    ))
                  )}
                </div>
              ) : null}

              <div className="wx-two-col">
                <select
                  className="set-select"
                  aria-label="選擇台灣縣市"
                  value={selectedCounty}
                  onChange={(e) => {
                    const county = e.target.value;
                    setSelectedCounty(county);
                    const first = TW_COUNTY_GROUPS.find((g) => g.county === county)?.districts[0];
                    if (first) {
                      onUpdateSetting("weather_custom_location", null);
                      onUpdateSetting("weather_city", first.name);
                    }
                  }}
                >
                  {TW_COUNTY_GROUPS.map((g) => (
                    <option key={g.county} value={g.county}>
                      {g.county}
                    </option>
                  ))}
                </select>
                <select
                  className="set-select"
                  aria-label="選擇鄉鎮市區"
                  value={
                    TW_COUNTY_GROUPS.find((g) => g.county === selectedCounty)?.districts.some(
                      (d) => d.name === settings.weather_city
                    )
                      ? settings.weather_city
                      : ""
                  }
                  onChange={(e) => {
                    if (!e.target.value) return;
                    onUpdateSetting("weather_custom_location", null);
                    onUpdateSetting("weather_city", e.target.value as WeatherCity);
                  }}
                >
                  <option value="">選擇鄉鎮市區</option>
                  {(TW_COUNTY_GROUPS.find((g) => g.county === selectedCounty)?.districts ?? []).map(
                    (d) => (
                      <option key={d.name} value={d.name}>
                        {d.district}
                      </option>
                    )
                  )}
                </select>
              </div>

              <select
                className="set-select"
                aria-label="選擇海外熱門城市"
                value={
                  OVERSEAS_CITIES.some((c) => c.name === settings.weather_city)
                    ? settings.weather_city
                    : ""
                }
                onChange={(e) => {
                  if (!e.target.value) return;
                  onUpdateSetting("weather_custom_location", null);
                  onUpdateSetting("weather_city", e.target.value as WeatherCity);
                }}
              >
                <option value="">或選擇海外熱門城市…</option>
                {OVERSEAS_CITIES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>

              <div className="wx-global-search-row">
                <input
                  type="search"
                  className="field-input"
                  placeholder="選用：線上搜尋全球任意小鎮…"
                  aria-label="線上搜尋全球任意小鎮"
                  value={globalSearchQuery}
                  onChange={(e) => setGlobalSearchQuery(e.target.value)}
                />
                <button
                  type="button"
                  className="spike-btn"
                  disabled={globalSearching || globalSearchQuery.trim().length < 2}
                  onClick={async () => {
                    setGlobalSearching(true);
                    setGlobalSearchError(null);
                    try {
                      const res = await searchGlobalLocations(globalSearchQuery);
                      setGlobalResults(res);
                      if (res.length === 0) {
                        setGlobalSearchError("找不到相符的全球地點");
                      }
                    } catch (err) {
                      setGlobalSearchError(
                        err instanceof Error ? err.message : "線上搜尋暫時無法使用"
                      );
                    } finally {
                      setGlobalSearching(false);
                    }
                  }}
                >
                  {globalSearching ? "搜尋中…" : "搜尋"}
                </button>
              </div>
              {globalSearchError ? (
                <div className="wx-search-empty">{globalSearchError}</div>
              ) : null}
              {globalResults.length > 0 ? (
                <div className="wx-search-results">
                  {globalResults.map((loc) => (
                    <button
                      key={`${loc.name}-${loc.lat}-${loc.lon}`}
                      type="button"
                      className="wx-search-chip"
                      onClick={() => {
                        onUpdateSetting("weather_custom_location", loc);
                        onUpdateSetting("weather_city", loc.name);
                        setGlobalResults([]);
                        setGlobalSearchQuery("");
                        onShowToast(`已切換天氣地點：${loc.name}`);
                      }}
                    >
                      {loc.name}
                      {loc.country ? `（${loc.country}）` : ""}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* M2 預設提醒時間 */}
            <div className="set-row set-row-stack">
              <div className="set-info">
                <div className="set-lab">預設提醒時間</div>
                <div className="set-desc">新增行程時自動帶入的提醒選項</div>
              </div>
              <select
                className="set-select"
                aria-label="預設提醒時間"
                value={
                  settings.default_reminder_minutes === null
                    ? "none"
                    : String(settings.default_reminder_minutes)
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  const next: ReminderMinutes =
                    raw === "none" ? null : (Number(raw) as ReminderMinutes);
                  onUpdateSetting("default_reminder_minutes", next);
                }}
              >
                {REMINDER_OPTIONS.map((opt) => (
                  <option
                    key={opt.value === null ? "none" : opt.value}
                    value={opt.value === null ? "none" : String(opt.value)}
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* M2 Android 通知與精確鬧鐘狀態引導 */}
            {notifStatus.available ? (
              <div className="notif-card" aria-label="通知與提醒狀態">
                <div className="spike-title">通知與提醒權限</div>
                <div className="notif-status-line">
                  <span>通知權限：</span>
                  <strong className={notifStatus.granted ? "is-ok" : "is-warn"}>
                    {notifStatus.granted ? "已開啟" : "未開啟（提醒不會跳出）"}
                  </strong>
                </div>
                {notifStatus.apiLevel >= 31 ? (
                  <div className="notif-status-line">
                    <span>精確鬧鐘：</span>
                    <strong className={notifStatus.exactAlarmAllowed ? "is-ok" : "is-warn"}>
                      {notifStatus.exactAlarmAllowed ? "已開啟" : "未開啟（可能延遲數分鐘）"}
                    </strong>
                  </div>
                ) : null}
                <div className="spike-actions">
                  {!notifStatus.granted ? (
                    <>
                      <button
                        type="button"
                        className="spike-btn is-primary"
                        onClick={() => {
                          requestAndroidNotificationPermission();
                          window.setTimeout(onRefreshNotifStatus, 500);
                        }}
                      >
                        開啟通知權限
                      </button>
                      <button
                        type="button"
                        className="spike-btn"
                        onClick={() => openAndroidNotificationSettings()}
                      >
                        前往系統通知設定
                      </button>
                    </>
                  ) : null}
                  {notifStatus.apiLevel >= 31 && !notifStatus.exactAlarmAllowed ? (
                    <button
                      type="button"
                      className="spike-btn"
                      onClick={() => openAndroidExactAlarmSettings()}
                    >
                      前往開啟精確鬧鐘
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* M6 JSON 資料備份與還原（含嚴格 Schema 校驗） */}
            <div className="m6-card" aria-label="資料備份與還原">
              <div className="spike-title">資料備份與還原（JSON）</div>
              <div className="spike-desc">
                完整備份所有行程與設定。匯入前會自動校驗格式與匯出時間，失敗時整包拒絕不覆寫。
              </div>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                className="sr-only-input"
                aria-label="選擇 JSON 備份檔案"
                onChange={handleJsonFileSelected}
              />
              <div className="spike-actions">
                <button
                  type="button"
                  className="spike-btn is-primary"
                  disabled={backupBusy}
                  onClick={handleExportJson}
                >
                  匯出備份檔（.json）
                </button>
                <button
                  type="button"
                  className="spike-btn"
                  disabled={backupBusy}
                  onClick={() => jsonInputRef.current?.click()}
                >
                  匯入備份檔（.json）
                </button>
              </div>
              {backupErrors.length > 0 ? (
                <div className="backup-error-box" role="alert">
                  <div className="backup-error-title">備份驗證未通過，已拒絕匯入：</div>
                  <ul className="backup-error-list">
                    {backupErrors.map((msg, idx) => (
                      <li key={idx}>{msg}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {/* M6 方案 A：Google 日曆輕量互通（.ics，零額外權限） */}
            <div className="m6-card is-ics" aria-label="與 Google 日曆互通">
              <div className="spike-title">與 Google 日曆互通（.ics）</div>
              <div className="spike-desc">
                免帳號、零日曆權限。支援標準 .ics 匯出與匯入，編輯行程也可一鍵加到 Google 或系統日曆。
              </div>
              <input
                ref={icsInputRef}
                type="file"
                accept=".ics,text/calendar"
                className="sr-only-input"
                aria-label="選擇 ICS 行事曆檔案"
                onChange={handleIcsFileSelected}
              />
              <div className="spike-actions">
                <button
                  type="button"
                  className="spike-btn is-primary"
                  disabled={icsBusy}
                  onClick={handleExportIcs}
                >
                  匯出給 Google 日曆（.ics）
                </button>
                <button
                  type="button"
                  className="spike-btn"
                  disabled={icsBusy}
                  onClick={() => icsInputRef.current?.click()}
                >
                  從 Google 日曆匯入（.ics）
                </button>
              </div>
              {icsErrors.length > 0 ? (
                <div className="backup-error-box" role="alert">
                  <div className="backup-error-title">無法匯入 .ics 行事曆：</div>
                  <ul className="backup-error-list">
                    {icsErrors.map((msg, idx) => (
                      <li key={idx}>{msg}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {/* 親切版桌面小工具卡片（一般使用者專用，不含工程診斷術語） */}
            <div className="widget-guide-card" aria-label="桌面小工具">
              <div className="spike-title">桌面小工具</div>
              <div className="spike-desc">
                把小狸花放到手機桌面，隨時查看日曆（2×2／4×2／5×3 大字版），以及專屬的「時間、記事、計步」三款功能小工具。
              </div>
              {widgetSummary.available ? (
                <>
                  <div className="widget-guide-status">
                    {widgetSummary.placedCount > 0
                      ? `目前桌面已放置 ${widgetSummary.placedCount} 個小工具`
                      : "尚未將小工具加到桌面"}
                  </div>
                  <div className="spike-actions">
                    {widgetSummary.pinSupported ? (
                      <div className="widget-pin-grid">
                        <div className="widget-pin-row">
                          <button
                            type="button"
                            className="spike-btn"
                            onClick={() => handlePinWidget("2x2")}
                          >
                            加入 2×2 日曆
                          </button>
                          <button
                            type="button"
                            className="spike-btn"
                            onClick={() => handlePinWidget("4x2")}
                          >
                            加入 4×2 日曆
                          </button>
                        </div>
                        <button
                          type="button"
                          className="spike-btn"
                          onClick={() => handlePinWidget("5x3")}
                        >
                          加入 5×3 大字日曆
                        </button>
                        <div className="widget-pin-row">
                          <button
                            type="button"
                            className="spike-btn"
                            onClick={() => handlePinWidget("clock")}
                          >
                            加入時間小工具
                          </button>
                          <button
                            type="button"
                            className="spike-btn"
                            onClick={() => handlePinWidget("notes")}
                          >
                            加入記事小工具
                          </button>
                        </div>
                        <button
                          type="button"
                          className="spike-btn"
                          onClick={() => handlePinWidget("steps")}
                        >
                          加入計步小工具
                        </button>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      className="spike-btn is-primary"
                      disabled={widgetSyncBusy}
                      onClick={handleSyncWidgetsNow}
                    >
                      立即更新桌面小工具
                    </button>
                  </div>
                  <div className="widget-guide-tip">
                    手動加入方式：長按手機桌面空白處 → 選擇「小工具」→ 找到「小狸花陪你過日子」。
                  </div>
                </>
              ) : (
                <div className="widget-guide-status">桌面小工具為 Android App 專屬功能</div>
              )}
            </div>

            {/* M6 關於《小狸花陪你過日子》（連續點擊版本號 5 下可開啟隱藏除錯工具） */}
            <div className="about-card" aria-label="關於本應用程式">
              <div className="about-head">
                <span className="about-name">{APP_NAME}</span>
                <button
                  type="button"
                  className="about-ver about-ver-btn"
                  aria-label={`版本 ${APP_VERSION}`}
                  onClick={handleVersionTap}
                >
                  v{APP_VERSION}
                </button>
              </div>
              <dl className="about-list">
                <div className="about-item">
                  <dt>角色合作</dt>
                  <dd>
                    <div>{CAT_PARTNER_NAME}</div>
                    <a
                      href={CAT_PARTNER_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="about-link"
                      onClick={(e) => {
                        if (isNative && openExternalAndroidUrl(CAT_PARTNER_URL)) {
                          e.preventDefault();
                        }
                      }}
                    >
                      {CAT_PARTNER_URL}
                    </a>
                  </dd>
                </div>
                <div className="about-item">
                  <dt>農曆與宜忌</dt>
                  <dd>支援 1900–2100 換算；建除十二神宜忌僅供民俗參考</dd>
                </div>
                <div className="about-item">
                  <dt>天氣來源</dt>
                  <dd>Open-Meteo 免金鑰即時 API（預設台南）</dd>
                </div>
                <div className="about-item">
                  <dt>隱私原則</dt>
                  <dd>
                    免帳號、無廣告、資料存於裝置本機；僅索取網路、通知、選用粗略定位、身體活動計步與開機重排，不存取聯絡人、精確位置或常駐背景定位。
                  </dd>
                </div>
              </dl>
            </div>

            {/* 隱藏開發者除錯工具（預設關閉，連點版本號 5 下才顯示） */}
            {devToolsOpen ? (
              <div className="spike-card" aria-label="開發者除錯：小工具與 SQLite 診斷">
                <div className="spike-title">開發者除錯：小工具與 SQLite 診斷</div>
                <div className="spike-desc">
                  僅供檢修用：Android 原生 2×2 與 4×2 小工具會唯讀 Tauri SQLite 資料庫並於每日 00:05 自動更新。
                </div>
                <div className="spike-actions">
                  <button
                    type="button"
                    className="spike-btn is-primary"
                    disabled={spikeBusy}
                    onClick={handleWriteAndRefresh}
                  >
                    寫入測試行程並更新小工具
                  </button>
                  <button
                    type="button"
                    className="spike-btn"
                    disabled={spikeBusy}
                    onClick={handleInspect}
                  >
                    檢查 Kotlin 讀取狀態
                  </button>
                  <button
                    type="button"
                    className="spike-btn is-danger"
                    disabled={spikeBusy}
                    onClick={handleClearSpike}
                  >
                    清除測試行程
                  </button>
                  <button
                    type="button"
                    className="spike-btn"
                    onClick={() => setDevToolsOpen(false)}
                  >
                    隱藏除錯工具
                  </button>
                </div>
                {spikeHint ? <div className="spike-hint">{spikeHint}</div> : null}
                {bridgeResult ? (
                  <div className="spike-result">
                    <div>狀態：{bridgeResult.statusMessage}</div>
                    {typeof bridgeResult.updatedCount === "number" ? (
                      <div>已更新桌面小工具數量：{bridgeResult.updatedCount}</div>
                    ) : null}
                    {reminderResult && reminderResult.available ? (
                      <div>
                        提醒已排程：{reminderResult.scheduledCount} 筆（略過過期：
                        {reminderResult.skippedPastCount} 筆）
                      </div>
                    ) : null}
                    <div>
                      未完成筆數：{bridgeResult.eventCount}
                      {bridgeResult.nextEventTitle ? `｜讀到：${bridgeResult.nextEventTitle}` : ""}
                    </div>
                    {rustDbPath ? <div className="spike-path">Rust 路徑：{rustDbPath}</div> : null}
                    {bridgeResult.dbPath ? (
                      <div className="spike-path">Kotlin 路徑：{bridgeResult.dbPath}</div>
                    ) : null}
                    {bridgeResult.error ? (
                      <div className="spike-error">錯誤：{bridgeResult.error}</div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* M6 PWA／網頁預覽降級說明 */}
            {!isNative ? (
              <div className="pwa-downgrade-card" role="note" aria-label="網頁預覽模式說明">
                <div className="pwa-downgrade-title">目前為網頁／PWA 預覽模式</div>
                <div className="pwa-downgrade-desc">
                  資料暫存於瀏覽器本機；桌面小工具（2×2／4×2）與背景鬧鐘提醒需於 Android App 使用。換機或移轉前，請先透過上方「匯出備份檔（.json）」保存資料。
                </div>
              </div>
            ) : (
              <p className="sheet-pwa-note">
                {APP_NAME} v{APP_VERSION}・離線優先、免帳號・天氣資料來源：Open-Meteo
              </p>
            )}
          </div>

          <button type="button" className="sheet-close-btn" onClick={onClose}>
            完成
          </button>
        </div>
      </div>

      {/* JSON 備份匯入確認彈窗 */}
      <ConfirmDialog
        open={pendingJson !== null}
        title="確認取代現有行程並還原備份？"
        description={
          pendingJson
            ? `這將取代目前 ${pendingJson.currentCount} 筆行程，改為匯入 ${pendingJson.data.events.length} 筆行程${
                pendingJson.data.settings ? "與備份設定" : ""
              }（匯出時間：${pendingJson.data.exportedAt.slice(0, 10)}）。`
            : ""
        }
        confirmLabel="確定取代還原"
        cancelLabel="取消"
        danger
        onConfirm={handleConfirmJsonImport}
        onCancel={() => setPendingJson(null)}
      />

      {/* Google 日曆 .ics 合併匯入確認彈窗 */}
      <ConfirmDialog
        open={pendingIcs !== null}
        title="確認從 .ics 合併匯入行程？"
        description={
          pendingIcs
            ? `偵測到 ${pendingIcs.events.length} 筆行程：將新增 ${pendingIcs.toAddCount} 筆` +
              (pendingIcs.skippedDupCount > 0 ? `，略過重複 ${pendingIcs.skippedDupCount} 筆` : "") +
              (pendingIcs.skippedInvalid > 0 ? `，忽略無效項目 ${pendingIcs.skippedInvalid} 筆` : "") +
              (pendingIcs.warnings.length > 0 ? `。提醒：${pendingIcs.warnings.join("；")}` : "") +
              "。現有行程不會被刪除。"
            : ""
        }
        confirmLabel="確認匯入"
        cancelLabel="取消"
        onConfirm={handleConfirmIcsImport}
        onCancel={() => setPendingIcs(null)}
      />
    </>
  );
}
