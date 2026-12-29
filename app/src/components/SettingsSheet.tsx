// 設定底部抽屜元件（含 M2 預設提醒與通知狀態引導＋M5 Widget SQLite 前置驗證區）

import { useState } from "react";
import { APP_NAME, FONT_LABELS } from "../lib/constants";
import { deleteSpikeTestEvents, insertSpikeTestEvent } from "../lib/db";
import { REMINDER_OPTIONS } from "../lib/events";
import { WEATHER_CITIES } from "../lib/weather";
import {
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
import type { AppSettings, FontSizeKey, ReminderMinutes, WeatherCity } from "../types";

interface SettingsSheetProps {
  open: boolean;
  settings: AppSettings;
  isNative: boolean;
  todayKey: string;
  notifStatus: NotificationStatusResult;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onEventsChanged: () => void;
  onRefreshNotifStatus: () => void;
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

export function SettingsSheet({
  open,
  settings,
  isNative,
  todayKey,
  notifStatus,
  onUpdateSetting,
  onEventsChanged,
  onRefreshNotifStatus,
  onClose,
}: SettingsSheetProps) {
  const [spikeBusy, setSpikeBusy] = useState(false);
  const [rustDbPath, setRustDbPath] = useState<string | null>(null);
  const [bridgeResult, setBridgeResult] = useState<WidgetBridgeResult | null>(null);
  const [reminderResult, setReminderResult] = useState<ReminderRescheduleResult | null>(null);
  const [spikeHint, setSpikeHint] = useState<string | null>(null);

  if (!open) return null;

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

          {/* M2 Android 通知與精確鬧鐘狀態引導（對齊 docs/06 2.2 與 2.3） */}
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

          {!isNative ? (
            <p className="sheet-pwa-note">
              目前為網頁預覽模式（資料暫存於瀏覽器本機）；桌面小工具與原生提醒需於 Android App 使用。天氣資料來源：Open-Meteo。
            </p>
          ) : (
            <p className="sheet-pwa-note">
              {APP_NAME}・M5 完整小工具版（離線優先、免帳號）・天氣資料來源：Open-Meteo
            </p>
          )}
        </div>

        <button type="button" className="sheet-close-btn" onClick={onClose}>
          完成
        </button>
      </div>
    </div>
  );
}
