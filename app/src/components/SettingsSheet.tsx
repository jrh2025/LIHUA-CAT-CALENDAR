// 設定底部抽屜元件（即時寫入 SQLite settings 表，並含 M5 Widget SQLite 前置驗證區）

import { useState } from "react";
import { APP_NAME, FONT_LABELS } from "../lib/constants";
import { deleteSpikeTestEvents, insertSpikeTestEvent } from "../lib/db";
import {
  getRustSqlitePath,
  inspectAndroidWidgetSqlite,
  refreshAndroidWidgets,
  type WidgetBridgeResult,
} from "../lib/widgetBridge";
import type { AppSettings, FontSizeKey } from "../types";

interface SettingsSheetProps {
  open: boolean;
  settings: AppSettings;
  isNative: boolean;
  todayKey: string;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onEventsChanged: () => void;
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
  onUpdateSetting,
  onEventsChanged,
  onClose,
}: SettingsSheetProps) {
  const [spikeBusy, setSpikeBusy] = useState(false);
  const [rustDbPath, setRustDbPath] = useState<string | null>(null);
  const [bridgeResult, setBridgeResult] = useState<WidgetBridgeResult | null>(null);
  const [spikeHint, setSpikeHint] = useState<string | null>(null);

  if (!open) return null;

  const handleWriteAndRefresh = async () => {
    setSpikeBusy(true);
    setSpikeHint(null);
    try {
      await insertSpikeTestEvent(todayKey, "小狸花小工具測試行程");
      onEventsChanged();
      const [rPath, res] = await Promise.all([
        getRustSqlitePath(),
        Promise.resolve(refreshAndroidWidgets()),
      ]);
      setRustDbPath(rPath);
      setBridgeResult(res);
      setSpikeHint("已寫入測試行程並觸發小工具更新");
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
      const res = refreshAndroidWidgets();
      setBridgeResult(res);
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
            id="opt-reduce-motion"
            label="降低動態"
            description="關閉貓咪與背景粒子動態效果，更加省電"
            checked={settings.reduce_motion}
            onToggle={(v) => onUpdateSetting("reduce_motion", v)}
          />

          {/* M5 前置 Spike：驗證原生 Kotlin AppWidget 直接讀取 Tauri SQLite */}
          <div className="spike-card" aria-label="桌面小工具連線驗證">
            <div className="spike-title">桌面小工具連線驗證（M5 Spike）</div>
            <div className="spike-desc">
              驗證 Android 原生小工具能否唯讀開啟 Tauri SQLite 資料庫並即時同步行程。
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
              目前為網頁預覽模式（資料暫存於瀏覽器本機）；桌面小工具與原生提醒需於 Android App 使用。
            </p>
          ) : (
            <p className="sheet-pwa-note">{APP_NAME}・M1＋M5 前置驗證版（離線優先、免帳號）</p>
          )}
        </div>

        <button type="button" className="sheet-close-btn" onClick={onClose}>
          完成
        </button>
      </div>
    </div>
  );
}
