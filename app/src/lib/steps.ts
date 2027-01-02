// 計步器純邏輯模組：距離／熱量估算、達標百分比、連續達標天數、近 7 日補齊

import type { DailyStepRecord } from "../types";
import { WEEK_LABELS } from "./constants";
import { addDays, formatDateKey } from "./lunar";

/** 每日步數目標快速選項 */
export const STEP_GOAL_PRESETS: readonly number[] = [4000, 6000, 8000, 10000];

/** 依步數估算行走距離（公里，預設平均步幅 0.7 公尺） */
export function estimateDistanceKm(steps: number): number {
  return Number((Math.max(0, steps) * 0.0007).toFixed(2));
}

/** 依步數估算消耗熱量（大卡，預設每步約 0.04 kcal） */
export function estimateCaloriesKcal(steps: number): number {
  return Math.round(Math.max(0, steps) * 0.04);
}

/** 計算目標達成百分比（0–100，若超過目標顯示 100） */
export function computeGoalPercent(steps: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.min(100, Math.round((Math.max(0, steps) / goal) * 100));
}

/** 計算近 7 日每日資料（含今日，缺漏日補 0） */
export interface StepChartDay {
  date: string;
  label: string;
  shortDate: string;
  steps: number;
  goal: number;
  reached: boolean;
  isToday: boolean;
}

export function buildLast7DaysChart(
  records: readonly DailyStepRecord[],
  todayKey: string,
  defaultGoal: number
): StepChartDay[] {
  const byDate = new Map<string, DailyStepRecord>();
  for (const r of records) {
    byDate.set(r.date, r);
  }
  const [y, m, d] = todayKey.split("-").map(Number);
  const todayDate = new Date(y, m - 1, d);
  const result: StepChartDay[] = [];

  for (let i = 6; i >= 0; i--) {
    const dt = addDays(todayDate, -i);
    const key = formatDateKey(dt);
    const rec = byDate.get(key);
    const steps = rec?.steps ?? 0;
    const goal = rec?.goal && rec.goal > 0 ? rec.goal : defaultGoal;
    result.push({
      date: key,
      label: i === 0 ? "今天" : `週${WEEK_LABELS[dt.getDay()]}`,
      shortDate: `${dt.getMonth() + 1}/${dt.getDate()}`,
      steps,
      goal,
      reached: steps >= goal && goal > 0,
      isToday: i === 0,
    });
  }
  return result;
}

/** 計算截至今日（或昨日若今日尚未達標）的連續達標天數 */
export function computeGoalStreak(
  records: readonly DailyStepRecord[],
  todayKey: string,
  defaultGoal: number
): number {
  const byDate = new Map<string, DailyStepRecord>();
  for (const r of records) {
    byDate.set(r.date, r);
  }
  const [y, m, d] = todayKey.split("-").map(Number);
  const todayDate = new Date(y, m - 1, d);

  const isReached = (dateKey: string): boolean => {
    const rec = byDate.get(dateKey);
    if (!rec) return false;
    const goal = rec.goal > 0 ? rec.goal : defaultGoal;
    return rec.steps >= goal;
  };

  let streak = 0;
  let startOffset = isReached(todayKey) ? 0 : 1;
  for (let i = startOffset; i < 365; i++) {
    const key = formatDateKey(addDays(todayDate, -i));
    if (isReached(key)) streak += 1;
    else break;
  }
  return streak;
}
