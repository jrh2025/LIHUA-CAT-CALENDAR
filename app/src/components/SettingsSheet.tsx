// 設定底部抽屜元件（含 M2 提醒設定、M4 城市切換、M5 小工具診斷、M6 JSON 備份／Google 日曆 .ics／關於頁／PWA 降級說明）

import { useRef, useState, type ChangeEvent } from "react";
import {
  buildBackupFilename,
  buildBackupPayload,
  validateBackupText,
  type ValidatedBackup,
} from "../lib/backup";
import { APP_NAME, APP_VERSION, FONT_LABELS } from "../lib/constants";
import {
  deleteSpikeTestEvents,
  getAllEvents,
  getEventCount,
  insertSpikeTestEvent,
  mergeImportedEvents,
  replaceAllFromBackup,
} from "../lib/db";
import { REMINDER_OPTIONS } from "../lib/events";
import {
  buildIcsFilename,
  dedupeImportedEvents,
  exportEventsToIcs,
  parseIcsToEvents,
} from "../lib/ics";
import { WEATHER_CITIES } from "../lib/weather";
import {
  exportAndShareAndroidFile,
  getRustSqlitePath,
  inspectAndroidWidgetSqlite,
  openAndroidExactAlarmSettings,
  openAndroidNotificationSettings,
  requestAndroidNotificationPermission,
  syncNativeAfterEventChange,
  type NotificationStatusResult,
  type ReminderRescheduleResult,
  type WidgetBridgeResult,
} from "../lib/widgetBridge";
import type {
  AppSettings,
  CalendarEvent,
  FontSizeKey,
  ReminderMinutes,
  WeatherCity,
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
  const [spikeBusy, setSpikeBusy] = useState(false);
  const [rustDbPath, setRustDbPath] = useState<string | null>(null);
  const [bridgeResult, setBridgeResult] = useState<WidgetBridgeResult | null>(null);
  const [reminderResult, setReminderResult] = useState<ReminderRescheduleResult | null>(null);
  const [spikeHint, setSpikeHint] = useState<string | null>(null);

  // M6 JSON 備份狀態
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupErrors, setBackupErrors] = useState<string[]>([]);
  const [pendingJson, setPendingJson] = useState<PendingJsonImport | null>(null);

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

  // ---------- JSON 備份匯出／匯入 ----------
  const handleExportJson = async () => {
    setBackupBusy(true);
    setBackupErrors([]);
    try {
      const events = await getAllEvents();
      const payload = buildBackupPayload(events, settings);
      const filename = buildBackupFilename();
      const msg = exportFileCrossPlatform(
        filename,
        "application/json",
        JSON.stringify(payload, null, 2)
      );
      onShowToast(`${msg}（共 ${events.length} 筆）`);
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
      const nextSettings = await replaceAllFromBackup(data.events, data.settings);
      onSettingsReplaced(nextSettings);
      onEventsChanged();
      syncNativeAfterEventChange();
      onRefreshNotifStatus();
      onShowToast(`已還原 ${data.events.length} 筆行程與設定`);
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

  // ---------- M5 小工具診斷按鈕 ----------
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

          <div className="sheet-body">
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

            {/* M4 天氣城市 */}
            <div className="set-row set-row-stack">
              <div className="set-info">
                <div className="set-lab">天氣城市</div>
                <div className="set-desc">小狸花貓住台南，預設顯示台南天氣</div>
              </div>
              <select
                className="set-select"
                aria-label="天氣城市"
                value={settings.weather_city}
                onChange={(e) => onUpdateSetting("weather_city", e.target.value as WeatherCity)}
              >
                {WEATHER_CITIES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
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

            {/* M5 完整版：桌面小工具（2×2／4×2）同步與診斷 */}
            <div className="spike-card" aria-label="桌面小工具同步與診斷">
              <div className="spike-title">桌面小工具同步與診斷（2×2／4×2）</div>
              <div className="spike-desc">
                Android 原生 2×2 與 4×2 小工具會直接唯讀 Tauri SQLite 資料庫並於每日 00:05 自動更新。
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

            {/* M6 關於《小狸花陪你過日子》 */}
            <div className="about-card" aria-label="關於本應用程式">
              <div className="about-head">
                <span className="about-name">{APP_NAME}</span>
                <span className="about-ver">v{APP_VERSION}</span>
              </div>
              <dl className="about-list">
                <div className="about-item">
                  <dt>角色合作</dt>
                  <dd>小狸花貓原創角色合作企劃（簡門 × 簡簡瑞華）</dd>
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
                    免帳號、無廣告、資料存於裝置本機；僅索取網路、通知、選用粗略定位與開機重排，不存取聯絡人或精確位置。
                  </dd>
                </div>
              </dl>
            </div>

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
