// 計步器分頁元件（省電無常駐通知版：硬體計步晶片＋定時快照、大字進度環、近 7 日長條圖）

import { useMemo, useState } from "react";
import catJump from "../assets/cat-poses/cat-jump.png";
import catSitWave from "../assets/cat-poses/cat-sit-wave.png";
import {
  STEP_GOAL_PRESETS,
  buildLast7DaysChart,
  computeGoalPercent,
  computeGoalStreak,
  estimateCaloriesKcal,
  estimateDistanceKm,
} from "../lib/steps";
import type { StepCounterStatusResult } from "../lib/widgetBridge";
import type { DailyStepRecord } from "../types";
import { PawIcon } from "./Icons";

interface StepsTabProps {
  isNative: boolean;
  todayKey: string;
  stepGoal: number;
  records: readonly DailyStepRecord[];
  sensorStatus: StepCounterStatusResult;
  onSyncNow: () => Promise<void>;
  onRequestPermission: () => void;
  onUpdateGoal: (goal: number) => void;
  onAddDemoSteps: (delta: number) => Promise<void>;
  onShowToast: (message: string) => void;
}

export function StepsTab({
  isNative,
  todayKey,
  stepGoal,
  records,
  sensorStatus,
  onSyncNow,
  onRequestPermission,
  onUpdateGoal,
  onAddDemoSteps,
  onShowToast,
}: StepsTabProps) {
  const [syncing, setSyncing] = useState(false);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(todayKey);
  const [customGoalInput, setCustomGoalInput] = useState<string>(String(stepGoal));

  const chartDays = useMemo(
    () => buildLast7DaysChart(records, todayKey, stepGoal),
    [records, todayKey, stepGoal]
  );

  const todayRecord = chartDays[chartDays.length - 1];
  const todaySteps = todayRecord?.steps ?? 0;
  const pct = computeGoalPercent(todaySteps, stepGoal);
  const reached = todaySteps >= stepGoal && stepGoal > 0;
  const streak = useMemo(
    () => computeGoalStreak(records, todayKey, stepGoal),
    [records, todayKey, stepGoal]
  );

  const selectedDay =
    chartDays.find((d) => d.date === selectedDayKey) ?? chartDays[chartDays.length - 1];

  const maxChartSteps = Math.max(stepGoal, ...chartDays.map((d) => d.steps), 100);

  // SVG 進度環計算
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct / 100);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  };

  const handleApplyCustomGoal = () => {
    const val = Math.trunc(Number(customGoalInput) || 0);
    if (val < 500 || val > 100_000) {
      onShowToast("每日目標請設定在 500 到 100,000 步之間");
      return;
    }
    onUpdateGoal(val);
    onShowToast(`每日步數目標已更新為 ${val.toLocaleString()} 步`);
  };

  // Android 端若硬體不支援感測器
  if (isNative && sensorStatus.available && !sensorStatus.sensorSupported) {
    return (
      <section className="tab-page steps-page" aria-label="計步器">
        <div className="section-card steps-notice-card">
          <img src={catSitWave} alt="" className="steps-cat-mini" aria-hidden="true" />
          <h2 className="section-card-title">此裝置沒有硬體計步晶片</h2>
          <p className="section-card-desc">
            為了省電與準確性，本計步器使用手機內建低功耗硬體感測器（TYPE_STEP_COUNTER）。您的裝置未回報此感測器，但日曆、鬧鐘與記事本功能皆可正常使用。
          </p>
        </div>
      </section>
    );
  }

  // Android 端尚未授權 ACTIVITY_RECOGNITION
  if (isNative && sensorStatus.available && !sensorStatus.permissionGranted) {
    return (
      <section className="tab-page steps-page" aria-label="計步器">
        <div className="section-card steps-notice-card">
          <img src={catSitWave} alt="" className="steps-cat-mini" aria-hidden="true" />
          <h2 className="section-card-title">開啟小狸花省電計步器</h2>
          <p className="section-card-desc">
            我們採用手機硬體晶片計數＋定時快照，<strong>不會常駐通知列、極低耗電</strong>，且所有步數僅儲存在您的手機本機，絕不上傳雲端。
          </p>
          <button type="button" className="clock-primary-btn" onClick={onRequestPermission}>
            開啟計步器並允許身體活動權限
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="tab-page steps-page" aria-label="計步器">
      <div className="section-card steps-hero-card">
        <div className="steps-ring-wrap">
          <svg className="steps-ring-svg" viewBox="0 0 190 190" aria-hidden="true">
            <circle className="steps-ring-track" cx="95" cy="95" r={radius} strokeWidth="14" fill="none" />
            <circle
              className={`steps-ring-fill${reached ? " is-reached" : ""}`}
              cx="95"
              cy="95"
              r={radius}
              strokeWidth="14"
              fill="none"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 95 95)"
            />
          </svg>
          <div className="steps-ring-center">
            <span className="steps-big-num">{todaySteps.toLocaleString()}</span>
            <span className="steps-sub-label">今日步數</span>
            <span className="steps-goal-label">
              目標 {stepGoal.toLocaleString()} 步・{pct}%
            </span>
          </div>
        </div>

        {reached ? (
          <div className="steps-reached-banner">
            <img src={catJump} alt="" className="steps-banner-cat" aria-hidden="true" />
            <div>
              <strong>今日達標！小狸花蓋上肉球印章</strong>
              <span>散步有益健康，明天也要繼續加油喔</span>
            </div>
            <PawIcon className="steps-banner-paw" />
          </div>
        ) : null}

        <div className="steps-metrics">
          <div className="steps-metric-box">
            <strong>{estimateDistanceKm(todaySteps)} km</strong>
            <span>估算距離</span>
          </div>
          <div className="steps-metric-box">
            <strong>{estimateCaloriesKcal(todaySteps)} kcal</strong>
            <span>估算熱量</span>
          </div>
          <div className="steps-metric-box">
            <strong>{streak} 天</strong>
            <span>連續達標</span>
          </div>
        </div>

        <div className="steps-actions">
          {isNative ? (
            <button
              type="button"
              className="clock-primary-btn"
              disabled={syncing}
              onClick={handleSync}
            >
              {syncing ? "同步中…" : "立即同步步數"}
            </button>
          ) : (
            <button
              type="button"
              className="clock-primary-btn"
              onClick={() => onAddDemoSteps(500)}
            >
              預覽模擬 ＋500 步
            </button>
          )}
        </div>
        <p className="steps-privacy-hint">
          {isNative
            ? sensorStatus.baselineReady === false && todaySteps === 0
              ? "計步感測器已就緒！拿著手機走動幾步就會自動建立基準並即時更新（省電模式・無常駐通知）。"
              : "省電模式：硬體晶片背景計數＋前景即時監聽與定時快照，無常駐通知列；資料僅存本機。若多日未開啟 App，期間累計步數將於下次同步時歸入當日。"
            : "網頁預覽模式：真實硬體計步需於 Android App 使用。"}
        </p>
      </div>

      {/* 近 7 日長條圖 */}
      <div className="section-card">
        <div className="section-card-head">
          <div>
            <h3 className="section-card-title">近 7 日步數紀錄</h3>
            <p className="section-card-desc">
              {selectedDay
                ? `${selectedDay.shortDate}（${selectedDay.label}）：${selectedDay.steps.toLocaleString()} 步${selectedDay.reached ? "（已達標）" : ""}`
                : ""}
            </p>
          </div>
        </div>

        <div className="steps-chart" role="group" aria-label="近 7 日步數長條圖">
          {chartDays.map((day) => {
            const hPct = Math.max(4, Math.round((day.steps / maxChartSteps) * 100));
            const selected = day.date === selectedDay?.date;
            return (
              <button
                key={day.date}
                type="button"
                className={`steps-bar-col${selected ? " is-selected" : ""}`}
                aria-label={`${day.shortDate} ${day.steps} 步`}
                onClick={() => setSelectedDayKey(day.date)}
              >
                <div className="steps-bar-track">
                  <div
                    className={`steps-bar-fill${day.reached ? " is-reached" : ""}`}
                    style={{ height: `${hPct}%` }}
                  />
                </div>
                <span className="steps-bar-num">
                  {day.steps >= 1000 ? `${(day.steps / 1000).toFixed(1)}k` : day.steps}
                </span>
                <span className="steps-bar-lbl">{day.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 每日目標設定 */}
      <div className="section-card">
        <h3 className="section-card-title">每日步數目標</h3>
        <div className="steps-goal-presets">
          {STEP_GOAL_PRESETS.map((g) => (
            <button
              key={g}
              type="button"
              className={`preset-btn${stepGoal === g ? " is-active" : ""}`}
              onClick={() => {
                setCustomGoalInput(String(g));
                onUpdateGoal(g);
                onShowToast(`每日步數目標已更新為 ${g.toLocaleString()} 步`);
              }}
            >
              {g.toLocaleString()} 步
            </button>
          ))}
        </div>
        <div className="timer-custom-row">
          <label className="timer-custom-field steps-goal-input">
            <input
              type="number"
              min={500}
              max={100000}
              step={500}
              value={customGoalInput}
              onChange={(e) => setCustomGoalInput(e.target.value)}
              aria-label="自訂每日步數目標"
            />
            <span>步</span>
          </label>
          <button type="button" className="spike-btn" onClick={handleApplyCustomGoal}>
            套用目標
          </button>
        </div>
      </div>
    </section>
  );
}
