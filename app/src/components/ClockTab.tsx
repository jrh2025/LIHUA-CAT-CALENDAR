// 時間工具分頁元件：鬧鐘（含吃藥提醒專用模板）、倒數計時器、碼表（含計圈）、世界時鐘

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { meowSound } from "../lib/catAudio";
import {
  ALARM_SOUND_LABELS,
  MEDICINE_TEMPLATES,
  MEDICINE_THREE_MEAL_BUNDLE,
  TIMER_PRESET_MINUTES,
  WORLD_CLOCK_CITIES,
  formatAlarmDaysLabel,
  formatAlarmTime,
  formatNextAlarmCountdown,
  formatStopwatchMs,
  formatTimerMs,
  formatWorldClockRow,
  isMedicineAlarm,
  parseAlarmDays,
  type MedicineTemplate,
} from "../lib/clock";
import { WEEK_LABELS } from "../lib/constants";
import type { AlarmInput } from "../lib/db";
import {
  cancelAndroidTimer,
  rescheduleAndroidAlarms,
  scheduleAndroidTimer,
  type NotificationStatusResult,
} from "../lib/widgetBridge";
import type { AlarmRecord, AlarmSoundMode, AlarmTemplateType } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { CloseIcon, EditIcon, PillIcon, TrashIcon } from "./Icons";

type ClockSubTab = "alarm" | "timer" | "stopwatch" | "world";

const LS_TIMER_KEY = "xiaolihua_v2_timer_state";

interface PersistedTimerState {
  label: string;
  totalMs: number;
  remainingMs: number;
  running: boolean;
  endAtMs: number | null;
}

interface ClockTabProps {
  alarms: readonly AlarmRecord[];
  worldClocks: readonly string[];
  muted: boolean;
  notifStatus: NotificationStatusResult;
  onCreateAlarm: (input: AlarmInput) => Promise<void>;
  onUpdateAlarm: (id: string, input: AlarmInput) => Promise<void>;
  onToggleAlarm: (id: string, enabled: boolean) => Promise<void>;
  onDeleteAlarm: (id: string) => Promise<void>;
  onUpdateWorldClocks: (next: string[]) => void;
  onRequestNotifPermission: () => void;
  onShowToast: (message: string) => void;
}

function loadTimerState(): PersistedTimerState {
  try {
    const raw = window.localStorage.getItem(LS_TIMER_KEY);
    if (!raw) {
      return { label: "倒數計時", totalMs: 5 * 60_000, remainingMs: 5 * 60_000, running: false, endAtMs: null };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
    const totalMs = typeof parsed.totalMs === "number" && parsed.totalMs > 0 ? parsed.totalMs : 5 * 60_000;
    const endAtMs = typeof parsed.endAtMs === "number" ? parsed.endAtMs : null;
    if (parsed.running && endAtMs !== null) {
      const rem = endAtMs - Date.now();
      if (rem > 0) {
        return {
          label: parsed.label || "倒數計時",
          totalMs,
          remainingMs: rem,
          running: true,
          endAtMs,
        };
      }
      return { label: parsed.label || "倒數計時", totalMs, remainingMs: 0, running: false, endAtMs: null };
    }
    return {
      label: parsed.label || "倒數計時",
      totalMs,
      remainingMs:
        typeof parsed.remainingMs === "number" && parsed.remainingMs >= 0 ? parsed.remainingMs : totalMs,
      running: false,
      endAtMs: null,
    };
  } catch {
    return { label: "倒數計時", totalMs: 5 * 60_000, remainingMs: 5 * 60_000, running: false, endAtMs: null };
  }
}

function saveTimerState(state: PersistedTimerState): void {
  try {
    window.localStorage.setItem(LS_TIMER_KEY, JSON.stringify(state));
  } catch {
    // 忽略儲存限制
  }
}

/** 播放柔和提示雙音（前景計時結束時使用） */
function playSoftBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.25].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.22);
    });
  } catch {
    // 忽略瀏覽器音訊限制
  }
}

export function ClockTab({
  alarms,
  worldClocks,
  muted,
  notifStatus,
  onCreateAlarm,
  onUpdateAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onUpdateWorldClocks,
  onRequestNotifPermission,
  onShowToast,
}: ClockTabProps) {
  const [subTab, setSubTab] = useState<ClockSubTab>("alarm");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // 鬧鐘編輯抽屜狀態
  const [alarmEditorOpen, setAlarmEditorOpen] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<AlarmRecord | null>(null);
  const [deleteAlarmTarget, setDeleteAlarmTarget] = useState<AlarmRecord | null>(null);
  const [alarmForm, setAlarmForm] = useState<{
    timeStr: string;
    label: string;
    days: number[];
    snooze: number;
    sound: AlarmSoundMode;
    templateType: AlarmTemplateType;
  }>({
    timeStr: "07:30",
    label: "起床",
    days: [1, 2, 3, 4, 5],
    snooze: 10,
    sound: "default",
    templateType: "general",
  });

  // 倒數計時器狀態
  const [timer, setTimer] = useState<PersistedTimerState>(() => loadTimerState());
  const [customMin, setCustomMin] = useState("5");
  const [customSec, setCustomSec] = useState("0");
  const [timerFinishedBanner, setTimerFinishedBanner] = useState(false);

  // 碼表狀態
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const swStartRef = useRef<number | null>(null);
  const swAccumRef = useRef(0);
  const [laps, setLaps] = useState<{ index: number; splitMs: number; totalMs: number }[]>([]);

  // 世界時鐘新增彈窗
  const [addClockOpen, setAddClockOpen] = useState(false);

  // 鬧鐘與世界時鐘每秒更新時鐘（切至碼表時以 requestAnimationFrame 驅動）
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // 倒數計時器 ticking
  useEffect(() => {
    if (!timer.running || timer.endAtMs === null) return;
    const id = window.setInterval(() => {
      const rem = (timer.endAtMs ?? 0) - Date.now();
      if (rem <= 0) {
        const doneState: PersistedTimerState = {
          ...timer,
          remainingMs: 0,
          running: false,
          endAtMs: null,
        };
        setTimer(doneState);
        saveTimerState(doneState);
        setTimerFinishedBanner(true);
        if (!muted) {
          meowSound(1, false);
          playSoftBeep();
        }
        onShowToast(`「${timer.label}」時間到了！`);
      } else {
        setTimer((prev) => ({ ...prev, remainingMs: rem }));
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [timer, muted, onShowToast]);

  // 碼表高更新率計時（以 timestamp 差值計算避免背景漂移）
  useEffect(() => {
    if (!swRunning) return;
    let rafId = 0;
    const tick = () => {
      if (swStartRef.current !== null) {
        setSwElapsedMs(swAccumRef.current + (performance.now() - swStartRef.current));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [swRunning]);

  const ensureNotifPermission = () => {
    if (notifStatus.available && !notifStatus.granted) {
      onRequestNotifPermission();
    }
  };

  // ---------- 鬧鐘操作 ----------
  const openNewAlarm = (preset?: MedicineTemplate) => {
    setEditingAlarm(null);
    if (preset) {
      setAlarmForm({
        timeStr: formatAlarmTime(preset.hour, preset.minute),
        label: preset.label,
        days: [...preset.days_of_week],
        snooze: preset.snooze_minutes,
        sound: "default",
        templateType: "medicine",
      });
    } else {
      setAlarmForm({
        timeStr: "07:30",
        label: "起床",
        days: [1, 2, 3, 4, 5],
        snooze: 10,
        sound: "default",
        templateType: "general",
      });
    }
    setAlarmEditorOpen(true);
  };

  const openEditAlarm = (alarm: AlarmRecord) => {
    setEditingAlarm(alarm);
    setAlarmForm({
      timeStr: formatAlarmTime(alarm.hour, alarm.minute),
      label: alarm.label,
      days: parseAlarmDays(alarm.days_of_week),
      snooze: alarm.snooze_minutes,
      sound: alarm.sound_mode,
      templateType: alarm.template_type,
    });
    setAlarmEditorOpen(true);
  };

  const handleSaveAlarm = async (e: FormEvent) => {
    e.preventDefault();
    const [hh, mm] = alarmForm.timeStr.split(":").map(Number);
    if (!Number.isInteger(hh) || !Number.isInteger(mm)) {
      onShowToast("請選擇正確的鬧鐘時間");
      return;
    }
    ensureNotifPermission();
    const payload: AlarmInput = {
      label: alarmForm.label.trim() || "鬧鐘",
      hour: hh,
      minute: mm,
      days_of_week: alarmForm.days,
      enabled: true,
      snooze_minutes: alarmForm.snooze,
      sound_mode: alarmForm.sound,
      template_type: alarmForm.templateType,
    };
    if (editingAlarm) {
      await onUpdateAlarm(editingAlarm.id, payload);
      onShowToast("已更新鬧鐘");
    } else {
      await onCreateAlarm(payload);
      onShowToast("已新增鬧鐘");
    }
    rescheduleAndroidAlarms();
    setAlarmEditorOpen(false);
    setEditingAlarm(null);
  };

  const hasMedicineAlarmAt = (hour: number, minute: number) =>
    alarms.some(
      (a) => a.template_type === "medicine" && a.hour === hour && a.minute === minute
    );

  const handleQuickAddMedicine = async (tpl: MedicineTemplate) => {
    if (hasMedicineAlarmAt(tpl.hour, tpl.minute)) {
      onShowToast(`已有 ${formatAlarmTime(tpl.hour, tpl.minute)} 的吃藥提醒囉`);
      return;
    }
    ensureNotifPermission();
    await onCreateAlarm({
      label: tpl.label,
      hour: tpl.hour,
      minute: tpl.minute,
      days_of_week: [...tpl.days_of_week],
      enabled: true,
      snooze_minutes: tpl.snooze_minutes,
      sound_mode: "default",
      template_type: "medicine",
    });
    rescheduleAndroidAlarms();
    onShowToast(`已加入「${tpl.label}」（${tpl.description}）`);
  };

  const handleQuickAddThreeMeals = async () => {
    const missing = MEDICINE_THREE_MEAL_BUNDLE.filter(
      (tpl) => !hasMedicineAlarmAt(tpl.hour, tpl.minute)
    );
    if (missing.length === 0) {
      onShowToast("三餐飯後吃藥提醒都已經加入過囉");
      return;
    }
    ensureNotifPermission();
    for (const tpl of missing) {
      await onCreateAlarm({
        label: tpl.label,
        hour: tpl.hour,
        minute: tpl.minute,
        days_of_week: [...tpl.days_of_week],
        enabled: true,
        snooze_minutes: tpl.snooze_minutes,
        sound_mode: "default",
        template_type: "medicine",
      });
    }
    rescheduleAndroidAlarms();
    onShowToast(
      missing.length === MEDICINE_THREE_MEAL_BUNDLE.length
        ? "已一次加入早、中、晚三餐飯後吃藥鬧鐘！"
        : `已補齊 ${missing.length} 筆缺少的飯後吃藥鬧鐘！`
    );
  };

  const handleToggleDay = (dow: number) => {
    setAlarmForm((prev) => {
      const next = new Set(prev.days);
      if (next.has(dow)) next.delete(dow);
      else next.add(dow);
      return { ...prev, days: Array.from(next).sort((a, b) => a - b) };
    });
  };

  // ---------- 倒數計時器操作 ----------
  const applyTimerPreset = (minutes: number) => {
    cancelAndroidTimer();
    const ms = minutes * 60_000;
    const next: PersistedTimerState = {
      label: `${minutes} 分鐘計時`,
      totalMs: ms,
      remainingMs: ms,
      running: false,
      endAtMs: null,
    };
    setTimer(next);
    saveTimerState(next);
    setCustomMin(String(minutes));
    setCustomSec("0");
    setTimerFinishedBanner(false);
  };

  const applyCustomTimer = () => {
    const mins = Math.max(0, Math.min(999, Math.trunc(Number(customMin) || 0)));
    const secs = Math.max(0, Math.min(59, Math.trunc(Number(customSec) || 0)));
    const ms = (mins * 60 + secs) * 1000;
    if (ms <= 0) {
      onShowToast("請輸入大於 0 秒的計時長度");
      return;
    }
    cancelAndroidTimer();
    const next: PersistedTimerState = {
      label: "自訂計時",
      totalMs: ms,
      remainingMs: ms,
      running: false,
      endAtMs: null,
    };
    setTimer(next);
    saveTimerState(next);
    setTimerFinishedBanner(false);
  };

  const handleStartPauseTimer = () => {
    if (timer.running) {
      cancelAndroidTimer();
      const rem = Math.max(0, (timer.endAtMs ?? Date.now()) - Date.now());
      const next: PersistedTimerState = { ...timer, remainingMs: rem, running: false, endAtMs: null };
      setTimer(next);
      saveTimerState(next);
      return;
    }
    const baseMs = timer.remainingMs > 0 ? timer.remainingMs : timer.totalMs;
    if (baseMs <= 0) return;
    ensureNotifPermission();
    const endAtMs = Date.now() + baseMs;
    const next: PersistedTimerState = { ...timer, remainingMs: baseMs, running: true, endAtMs };
    setTimer(next);
    saveTimerState(next);
    setTimerFinishedBanner(false);
    scheduleAndroidTimer(endAtMs, timer.label);
  };

  const handleResetTimer = () => {
    cancelAndroidTimer();
    const next: PersistedTimerState = {
      ...timer,
      remainingMs: timer.totalMs,
      running: false,
      endAtMs: null,
    };
    setTimer(next);
    saveTimerState(next);
    setTimerFinishedBanner(false);
  };

  // ---------- 碼表操作 ----------
  const handleSwToggle = () => {
    if (swRunning) {
      if (swStartRef.current !== null) {
        swAccumRef.current += performance.now() - swStartRef.current;
      }
      swStartRef.current = null;
      setSwElapsedMs(swAccumRef.current);
      setSwRunning(false);
    } else {
      swStartRef.current = performance.now();
      setSwRunning(true);
    }
  };

  const handleSwLap = () => {
    if (!swRunning && swElapsedMs === 0) return;
    const totalMs = swRunning && swStartRef.current !== null
      ? swAccumRef.current + (performance.now() - swStartRef.current)
      : swElapsedMs;
    const prevTotal = laps.length > 0 ? laps[0].totalMs : 0;
    const splitMs = Math.max(0, totalMs - prevTotal);
    setLaps((prev) => [{ index: prev.length + 1, splitMs, totalMs }, ...prev]);
  };

  const handleSwReset = () => {
    swStartRef.current = null;
    swAccumRef.current = 0;
    setSwRunning(false);
    setSwElapsedMs(0);
    setLaps([]);
  };

  // ---------- 世界時鐘 ----------
  const worldRows = useMemo(
    () => worldClocks.map((tz) => formatWorldClockRow(tz, new Date(nowMs))),
    [worldClocks, nowMs]
  );

  const availableCities = useMemo(
    () => WORLD_CLOCK_CITIES.filter((c) => !worldClocks.includes(c.tz)),
    [worldClocks]
  );

  const timerProgress =
    timer.totalMs > 0 ? Math.max(0, Math.min(1, timer.remainingMs / timer.totalMs)) : 0;

  return (
    <section className="tab-page clock-page" aria-label="時間工具">
      <div className="sub-tabs" role="tablist" aria-label="時間功能切換">
        {(
          [
            ["alarm", "鬧鐘"],
            ["timer", "計時"],
            ["stopwatch", "碼表"],
            ["world", "世界時鐘"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className={`sub-tab-btn${subTab === key ? " is-active" : ""}`}
            onClick={() => setSubTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ---------- 鬧鐘（含吃藥提醒模板） ---------- */}
      {subTab === "alarm" ? (
        <div className="clock-section">
          <div className="section-card">
            <div className="section-card-head">
              <div>
                <h2 className="section-card-title">我的鬧鐘</h2>
                <p className="section-card-desc">高優先通知＋響鈴震動，支援貪睡與重複星期</p>
              </div>
              <button type="button" className="pill-primary-btn" onClick={() => openNewAlarm()}>
                ＋ 新增鬧鐘
              </button>
            </div>

            {alarms.length === 0 ? (
              <p className="empty-hint">還沒有鬧鐘，可以點上方「新增鬧鐘」或使用下方吃藥提醒模板。</p>
            ) : (
              <ul className="alarm-list">
                {alarms.map((alarm) => {
                  const isOn = alarm.enabled === 1;
                  const isMed = isMedicineAlarm(alarm.template_type);
                  return (
                    <li key={alarm.id} className={`alarm-item${isOn ? "" : " is-off"}`}>
                      <div className="alarm-main">
                        <div className="alarm-time-row">
                          <span className="alarm-time">{formatAlarmTime(alarm.hour, alarm.minute)}</span>
                          {isMed ? (
                            <span className="alarm-med-badge">
                              <PillIcon />
                              <span>吃藥</span>
                            </span>
                          ) : null}
                        </div>
                        <div className="alarm-label">{alarm.label}</div>
                        <div className="alarm-meta">
                          {formatAlarmDaysLabel(alarm.days_of_week)}・
                          {formatNextAlarmCountdown(alarm, nowMs)}・
                          {ALARM_SOUND_LABELS[alarm.sound_mode]}
                        </div>
                      </div>
                      <div className="alarm-actions">
                        <button
                          type="button"
                          className={`switch-btn${isOn ? " is-on" : ""}`}
                          role="switch"
                          aria-checked={isOn}
                          aria-label={`${isOn ? "關閉" : "開啟"}鬧鐘：${alarm.label}`}
                          onClick={async () => {
                            if (!isOn) ensureNotifPermission();
                            await onToggleAlarm(alarm.id, !isOn);
                            rescheduleAndroidAlarms();
                            onShowToast(isOn ? `已關閉「${alarm.label}」` : `已開啟「${alarm.label}」`);
                          }}
                        />
                        <div className="alarm-mini-btns">
                          <button
                            type="button"
                            className="event-act-btn is-edit-btn"
                            aria-label={`編輯鬧鐘：${alarm.label}`}
                            onClick={() => openEditAlarm(alarm)}
                          >
                            <EditIcon />
                          </button>
                          <button
                            type="button"
                            className="event-act-btn is-del-btn"
                            aria-label={`刪除鬧鐘：${alarm.label}`}
                            onClick={() => setDeleteAlarmTarget(alarm)}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* 吃藥提醒專用模板區 */}
          <div className="section-card med-template-card">
            <div className="section-card-head">
              <div>
                <h3 className="section-card-title med-title">
                  <PillIcon />
                  <span>吃藥提醒專用模板</span>
                </h3>
                <p className="section-card-desc">一鍵建立每日準時提醒，預設貪睡 10 分鐘</p>
              </div>
            </div>
            <button type="button" className="med-bundle-btn" onClick={handleQuickAddThreeMeals}>
              ＋ 一鍵加入「三餐飯後」套組（08:00 / 12:30 / 18:30）
            </button>
            <div className="med-grid">
              {MEDICINE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="med-chip"
                  onClick={() => handleQuickAddMedicine(tpl)}
                >
                  <strong>{tpl.label}</strong>
                  <span>{tpl.description}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------- 倒數計時器 ---------- */}
      {subTab === "timer" ? (
        <div className="clock-section">
          <div className="section-card timer-card">
            <h2 className="section-card-title">倒數計時器</h2>
            <p className="section-card-desc">泡茶、煮菜、午睡一鍵啟動，切到背景也會準時通知</p>

            <div className={`timer-display${timerFinishedBanner ? " is-done" : ""}`}>
              <div className="timer-digits">{formatTimerMs(timer.remainingMs)}</div>
              <div className="timer-label-text">
                {timerFinishedBanner ? "時間到了！小狸花提醒你" : timer.label}
              </div>
              <div className="timer-bar-track" aria-hidden="true">
                <div className="timer-bar-fill" style={{ width: `${timerProgress * 100}%` }} />
              </div>
            </div>

            <div className="timer-presets" aria-label="快速分鐘預設">
              {TIMER_PRESET_MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`preset-btn${timer.totalMs === m * 60_000 && !timer.running ? " is-active" : ""}`}
                  onClick={() => applyTimerPreset(m)}
                >
                  {m} 分
                </button>
              ))}
            </div>

            <div className="timer-custom-row">
              <label className="timer-custom-field">
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={customMin}
                  onChange={(e) => setCustomMin(e.target.value)}
                  aria-label="自訂分鐘"
                />
                <span>分</span>
              </label>
              <label className="timer-custom-field">
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={customSec}
                  onChange={(e) => setCustomSec(e.target.value)}
                  aria-label="自訂秒數"
                />
                <span>秒</span>
              </label>
              <button type="button" className="spike-btn" onClick={applyCustomTimer}>
                套用
              </button>
            </div>

            <div className="clock-ctrl-row">
              <button type="button" className="clock-primary-btn" onClick={handleStartPauseTimer}>
                {timer.running ? "暫停" : timer.remainingMs === 0 ? "重新開始" : "開始"}
              </button>
              <button type="button" className="clock-sec-btn" onClick={handleResetTimer}>
                重設
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------- 碼表 ---------- */}
      {subTab === "stopwatch" ? (
        <div className="clock-section">
          <div className="section-card sw-card">
            <h2 className="section-card-title">碼表</h2>
            <p className="section-card-desc">散步、運動或料理計時，支援計圈紀錄</p>
            <div className="sw-digits">{formatStopwatchMs(swElapsedMs)}</div>
            <div className="clock-ctrl-row">
              <button type="button" className="clock-primary-btn" onClick={handleSwToggle}>
                {swRunning ? "暫停" : swElapsedMs > 0 ? "繼續" : "開始"}
              </button>
              <button
                type="button"
                className="clock-sec-btn"
                disabled={!swRunning && swElapsedMs === 0}
                onClick={handleSwLap}
              >
                計圈
              </button>
              <button
                type="button"
                className="clock-sec-btn"
                disabled={swElapsedMs === 0 && laps.length === 0}
                onClick={handleSwReset}
              >
                重設
              </button>
            </div>

            {laps.length > 0 ? (
              <ul className="lap-list" aria-label="計圈紀錄">
                {laps.map((lap) => (
                  <li key={lap.index} className="lap-item">
                    <span className="lap-idx">第 {lap.index} 圈</span>
                    <span className="lap-split">+{formatStopwatchMs(lap.splitMs)}</span>
                    <span className="lap-total">{formatStopwatchMs(lap.totalMs)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ---------- 世界時鐘 ---------- */}
      {subTab === "world" ? (
        <div className="clock-section">
          <div className="section-card">
            <div className="section-card-head">
              <div>
                <h2 className="section-card-title">世界時鐘</h2>
                <p className="section-card-desc">與家人朋友跨時區聯絡一目瞭然</p>
              </div>
              <button
                type="button"
                className="pill-primary-btn"
                disabled={availableCities.length === 0}
                onClick={() => setAddClockOpen(true)}
              >
                ＋ 新增城市
              </button>
            </div>

            <ul className="world-list">
              {worldRows.map((row) => (
                <li key={row.tz} className="world-item">
                  <div className="world-left">
                    <div className="world-city-row">
                      <span className="world-city">{row.city}</span>
                      <span className="world-daynight" aria-hidden="true">
                        {row.isNight ? "🌙" : "☀️"}
                      </span>
                    </div>
                    <div className="world-meta">
                      {row.country ? `${row.country}・` : ""}
                      {row.dateText}・{row.diffText}
                    </div>
                  </div>
                  <div className="world-right">
                    <span className="world-time">{row.timeText}</span>
                    {worldClocks.length > 1 ? (
                      <button
                        type="button"
                        className="event-act-btn is-del-btn"
                        aria-label={`移除${row.city}時鐘`}
                        onClick={() =>
                          onUpdateWorldClocks(worldClocks.filter((tz) => tz !== row.tz))
                        }
                      >
                        <CloseIcon />
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {/* 鬧鐘新增／編輯抽屜 */}
      {alarmEditorOpen ? (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingAlarm ? "編輯鬧鐘" : "新增鬧鐘"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setAlarmEditorOpen(false);
          }}
        >
          <form className="sheet-card editor-card" onSubmit={handleSaveAlarm}>
            <div className="sheet-grab" aria-hidden="true" />
            <div className="editor-header">
              <h2 className="sheet-title">{editingAlarm ? "編輯鬧鐘" : "新增鬧鐘"}</h2>
              <button
                type="button"
                className="editor-cancel-btn"
                onClick={() => setAlarmEditorOpen(false)}
              >
                取消
              </button>
            </div>
            <div className="sheet-body">
              <div className="field-group">
                <label className="field-label" htmlFor="alarm-time">
                  鬧鐘時間
                </label>
                <input
                  id="alarm-time"
                  type="time"
                  className="field-input alarm-time-input"
                  value={alarmForm.timeStr}
                  onChange={(e) => setAlarmForm((p) => ({ ...p, timeStr: e.target.value }))}
                  required
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="alarm-label">
                  名稱
                </label>
                <input
                  id="alarm-label"
                  type="text"
                  maxLength={60}
                  className="field-input"
                  placeholder="例如：起床、早餐飯後吃藥"
                  value={alarmForm.label}
                  onChange={(e) => setAlarmForm((p) => ({ ...p, label: e.target.value }))}
                />
              </div>

              <div className="field-group">
                <span className="field-label">重複星期（全不選＝僅響一次）</span>
                <div className="rec-weekday-row" role="group" aria-label="鬧鐘重複星期">
                  {WEEK_LABELS.map((label, dow) => {
                    const active = alarmForm.days.includes(dow);
                    return (
                      <button
                        key={dow}
                        type="button"
                        className={`rec-dow-btn${active ? " is-active" : ""}`}
                        aria-pressed={active}
                        onClick={() => handleToggleDay(dow)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="field-time-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="alarm-snooze">
                    貪睡間隔
                  </label>
                  <select
                    id="alarm-snooze"
                    className="field-input"
                    value={alarmForm.snooze}
                    onChange={(e) => setAlarmForm((p) => ({ ...p, snooze: Number(e.target.value) }))}
                  >
                    <option value={5}>5 分鐘</option>
                    <option value={10}>10 分鐘</option>
                    <option value={15}>15 分鐘</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="alarm-sound">
                    提示音
                  </label>
                  <select
                    id="alarm-sound"
                    className="field-input"
                    value={alarmForm.sound}
                    onChange={(e) =>
                      setAlarmForm((p) => ({ ...p, sound: e.target.value as AlarmSoundMode }))
                    }
                  >
                    <option value="default">系統鬧鐘鈴聲</option>
                    <option value="meow">小狸花喵叫</option>
                    <option value="vibrate">僅震動</option>
                  </select>
                </div>
              </div>

              <div className="field-toggle-row">
                <span className="field-label" id="alarm-med-label">
                  標記為吃藥提醒
                </span>
                <button
                  type="button"
                  className={`switch-btn${alarmForm.templateType === "medicine" ? " is-on" : ""}`}
                  role="switch"
                  aria-checked={alarmForm.templateType === "medicine"}
                  aria-labelledby="alarm-med-label"
                  onClick={() =>
                    setAlarmForm((p) => ({
                      ...p,
                      templateType: p.templateType === "medicine" ? "general" : "medicine",
                    }))
                  }
                />
              </div>
            </div>
            <div className="editor-footer-actions">
              <button type="submit" className="editor-submit-btn">
                {editingAlarm ? "儲存鬧鐘" : "新增鬧鐘"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* 世界時鐘城市挑選彈窗 */}
      {addClockOpen ? (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="新增世界時鐘城市"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddClockOpen(false);
          }}
        >
          <div className="sheet-card">
            <div className="sheet-grab" aria-hidden="true" />
            <div className="editor-header">
              <h2 className="sheet-title">選擇城市</h2>
              <button
                type="button"
                className="editor-cancel-btn"
                onClick={() => setAddClockOpen(false)}
              >
                關閉
              </button>
            </div>
            <div className="sheet-body">
              <div className="world-picker-grid">
                {availableCities.map((c) => (
                  <button
                    key={c.tz}
                    type="button"
                    className="world-pick-btn"
                    onClick={() => {
                      onUpdateWorldClocks([...worldClocks, c.tz]);
                      setAddClockOpen(false);
                      onShowToast(`已加入「${c.city}」`);
                    }}
                  >
                    <strong>{c.city}</strong>
                    <span>{c.country}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteAlarmTarget !== null}
        title="確定要刪除這個鬧鐘嗎？"
        description={
          deleteAlarmTarget
            ? `即將刪除「${deleteAlarmTarget.label}」（${formatAlarmTime(deleteAlarmTarget.hour, deleteAlarmTarget.minute)}）。`
            : ""
        }
        confirmLabel="刪除鬧鐘"
        danger
        onConfirm={async () => {
          if (!deleteAlarmTarget) return;
          const target = deleteAlarmTarget;
          setDeleteAlarmTarget(null);
          await onDeleteAlarm(target.id);
          rescheduleAndroidAlarms();
          onShowToast("已刪除鬧鐘");
        }}
        onCancel={() => setDeleteAlarmTarget(null)}
      />
    </section>
  );
}
