// 主頁區塊版面配置純邏輯模組（支援上下排序、顯示／隱藏防呆、橫式雙欄方案 A 分欄）

import type { HomeBlockConfig, HomeBlockId } from "../types";

/** 支援自訂排序與顯示／隱藏的主頁區塊 ID 清單（依預設順序） */
export const HOME_BLOCK_IDS: readonly HomeBlockId[] = [
  "hero",
  "weather",
  "calendar",
  "dayPanel",
];

/** 區塊顯示名稱與說明（供設定頁與無障礙標籤使用） */
export const HOME_BLOCK_META: Record<HomeBlockId, { label: string; description: string }> = {
  hero: {
    label: "小狸花動態場景",
    description: "月份插畫、小狸花貓、現在時間與迷你天氣",
  },
  weather: {
    label: "天氣預報",
    description: "目前地點天氣、定位按鈕與未來 7 天預報",
  },
  calendar: {
    label: "月曆",
    description: "整月日期、農曆、節氣與國定假日",
  },
  dayPanel: {
    label: "當日資訊與行程",
    description: "當日詳情、農曆宜忌與行程管理",
  },
};

/** 預設主頁區塊順序與可見性 */
export const DEFAULT_HOME_LAYOUT: readonly HomeBlockConfig[] = [
  { id: "hero", visible: true },
  { id: "weather", visible: true },
  { id: "calendar", visible: true },
  { id: "dayPanel", visible: true },
];

/** 複製一份預設版面配置（避免外部直接修改常數） */
export function cloneDefaultHomeLayout(): HomeBlockConfig[] {
  return DEFAULT_HOME_LAYOUT.map((item) => ({ ...item }));
}

/** 判斷值是否為合法主頁區塊 ID */
export function isHomeBlockId(value: unknown): value is HomeBlockId {
  return typeof value === "string" && (HOME_BLOCK_IDS as readonly string[]).includes(value);
}

/**
 * 正規化主頁版面配置：
 * - 過濾非法項目與重複 ID，保留原本順序
 * - 自動補齊缺少的區塊（預設 visible: true）
 * - 防呆：若全部皆隱藏，自動開啟第一個區塊
 */
export function normalizeHomeLayout(raw: unknown): HomeBlockConfig[] {
  const result: HomeBlockConfig[] = [];
  const seen = new Set<HomeBlockId>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (!isHomeBlockId(obj.id) || seen.has(obj.id)) continue;
      seen.add(obj.id);
      result.push({
        id: obj.id,
        visible: typeof obj.visible === "boolean" ? obj.visible : true,
      });
    }
  }

  for (const fallback of DEFAULT_HOME_LAYOUT) {
    if (!seen.has(fallback.id)) {
      result.push({ ...fallback });
    }
  }

  if (result.length > 0 && result.every((item) => !item.visible)) {
    result[0] = { ...result[0], visible: true };
  }

  return result;
}

/** 將指定區塊向上（-1）或向下（+1）移動一格 */
export function moveHomeBlock(
  layout: readonly HomeBlockConfig[],
  id: HomeBlockId,
  delta: -1 | 1
): HomeBlockConfig[] {
  const next = layout.map((item) => ({ ...item }));
  const index = next.findIndex((item) => item.id === id);
  if (index === -1) return next;
  const targetIndex = index + delta;
  if (targetIndex < 0 || targetIndex >= next.length) return next;
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

/**
 * 切換指定區塊的顯示／隱藏狀態。
 * 若試圖關閉最後一個仍可見的區塊，則拒絕變更並回傳 blockedLastVisible = true。
 */
export function toggleHomeBlockVisible(
  layout: readonly HomeBlockConfig[],
  id: HomeBlockId
): { layout: HomeBlockConfig[]; blockedLastVisible: boolean } {
  const target = layout.find((item) => item.id === id);
  if (!target) {
    return { layout: layout.map((item) => ({ ...item })), blockedLastVisible: false };
  }

  if (target.visible) {
    const visibleCount = layout.filter((item) => item.visible).length;
    if (visibleCount <= 1) {
      return { layout: layout.map((item) => ({ ...item })), blockedLastVisible: true };
    }
  }

  return {
    layout: layout.map((item) => (item.id === id ? { ...item, visible: !item.visible } : { ...item })),
    blockedLastVisible: false,
  };
}

/** 判斷目前版面是否與預設完全一致 */
export function isDefaultHomeLayout(layout: readonly HomeBlockConfig[]): boolean {
  if (layout.length !== DEFAULT_HOME_LAYOUT.length) return false;
  return layout.every(
    (item, idx) =>
      item.id === DEFAULT_HOME_LAYOUT[idx].id && item.visible === DEFAULT_HOME_LAYOUT[idx].visible
  );
}

/**
 * 橫式雙欄方案 A 分欄：
 * - 左欄固定承載 hero / weather，順序依 layout 中的相對順序排列
 * - 右欄固定承載 calendar / dayPanel，順序依 layout 中的相對順序排列
 */
export function splitLandscapeColumns(layout: readonly HomeBlockConfig[]): {
  left: HomeBlockId[];
  right: HomeBlockId[];
} {
  const left: HomeBlockId[] = [];
  const right: HomeBlockId[] = [];
  for (const item of layout) {
    if (!item.visible) continue;
    if (item.id === "hero" || item.id === "weather") {
      left.push(item.id);
    } else {
      right.push(item.id);
    }
  }
  return { left, right };
}
