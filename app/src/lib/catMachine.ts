// 小狸花貓動畫狀態機、姿勢元資料與安全避讓幾何計算（M3）
// 移植自 prototype/index.html 已驗證的 POSES、ROLL_LIFT、boundsFor、safeXFor 與 placeBubble

import catEatImg from "../assets/cat-poses/cat-eat.png";
import catJumpImg from "../assets/cat-poses/cat-jump.png";
import catRollImg from "../assets/cat-poses/cat-roll.png";
import catSitWaveImg from "../assets/cat-poses/cat-sit-wave.png";
import catStretchImg from "../assets/cat-poses/cat-stretch.png";
import catWalk1Img from "../assets/cat-poses/cat-walk-1.png";
import catWalk2Img from "../assets/cat-poses/cat-walk-2.png";

/** 眼瞼覆蓋層座標百分比 */
export interface LidCoord {
  l: number;
  t: number;
  w: number;
  h: number;
}

/** 姿勢元資料 */
export interface PoseMeta {
  src: string;
  /** 基準顯示寬度（CSS px，402px hero 基準） */
  w: number;
  /** 高寬比（height / width） */
  ar: number;
  /** 雙眼瞼座標；null 表示該姿勢本來瞇眼／低頭不眨眼 */
  lids: readonly [LidCoord, LidCoord] | null;
}

export type PoseName = "sit" | "walk1" | "walk2" | "jump" | "roll" | "eat" | "stretch";

export type CatStateName =
  | "walk"
  | "sit"
  | "eat"
  | "stretch"
  | "jump"
  | "roll"
  | "curl"
  | "meowJump";

/** 天氣反應模式（M3 預設 default，M4 將串接即時天氣 API） */
export type WeatherReactionMode = "default" | "sun" | "cloud" | "rain" | "snow";

/** 七張去背姿勢圖元資料（對齊 docs/05 第 2 節與原型實測座標） */
export const POSES: Record<PoseName, PoseMeta> = {
  sit: {
    src: catSitWaveImg,
    w: 106,
    ar: 1.448,
    lids: [
      { l: 26.5, t: 29.5, w: 13, h: 9 },
      { l: 54.5, t: 26.5, w: 13, h: 9 },
    ],
  },
  walk1: {
    src: catWalk1Img,
    w: 182,
    ar: 0.768,
    lids: [
      { l: 58, t: 21, w: 12, h: 11 },
      { l: 71.5, t: 20, w: 10.5, h: 10 },
    ],
  },
  walk2: {
    src: catWalk2Img,
    w: 182,
    ar: 0.762,
    lids: [
      { l: 58, t: 21, w: 12, h: 11 },
      { l: 71.5, t: 20, w: 10.5, h: 10 },
    ],
  },
  jump: {
    src: catJumpImg,
    w: 184,
    ar: 0.779,
    lids: [
      { l: 57.5, t: 22.5, w: 12, h: 11 },
      { l: 71.5, t: 18.5, w: 10.5, h: 10 },
    ],
  },
  roll: {
    src: catRollImg,
    w: 162,
    ar: 0.882,
    lids: null,
  },
  eat: {
    src: catEatImg,
    w: 184,
    ar: 0.794,
    lids: null,
  },
  stretch: {
    src: catStretchImg,
    w: 172,
    ar: 1.131,
    lids: null,
  },
};

/** 狀態與靜止姿勢對應表 */
export const POSE_FOR_STATE: Partial<Record<CatStateName, PoseName>> = {
  sit: "sit",
  eat: "eat",
  stretch: "stretch",
  curl: "roll",
  roll: "roll",
};

/**
 * 翻滾重心抬升查表（每 15° 取樣自 cat-roll.png 輪廓，為姿勢高度之比例）
 * 翻滾以身體中心（50% 50%）旋轉時抬升此距離，避免身體下緣垂入 58px 地面帶。
 */
export const ROLL_LIFT: readonly number[] = [
  0, 0.052, 0.089, 0.109, 0.104, 0.074, 0.061, 0.108, 0.113, 0.076, 0.053, 0.045,
  0, 0, 0, 0, 0, 0.052, 0.068, 0.056, 0.049, 0.029, 0.032, 0.019,
];

/** 依主題區寬度計算貓咪縮放比例（支援 320px 窄螢幕） */
export function catScale(heroWidth: number): number {
  return Math.max(0.76, Math.min(1.04, heroWidth / 402));
}

/** 計算指定姿勢在目前主題區寬度下的顯示寬度（px） */
export function poseWidth(pose: PoseName, heroWidth: number): number {
  return POSES[pose].w * catScale(heroWidth);
}

/** 緩動函式（easeInOutQuad） */
export function easeInOut(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

/** 計算翻滾進度 t ∈ [0, 1] 時所需的垂直抬升量（px） */
export function rollLift(t: number, heroWidth: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const p = clamped * 24;
  const i = Math.floor(p) % 24;
  const f = p - Math.floor(p);
  const ratio = ROLL_LIFT[i] + (ROLL_LIFT[(i + 1) % 24] - ROLL_LIFT[i]) * f;
  return ratio * poseWidth("roll", heroWidth) * POSES.roll.ar;
}

/** 計算指定姿勢與動作狀態的安全水平活動邊界 [minX, maxX] */
export function boundsFor(
  pose: PoseName,
  state: CatStateName,
  heroWidth: number,
  wxMode: WeatherReactionMode = "default"
): [number, number] {
  const w = poseWidth(pose, heroWidth);
  const h = w * POSES[pose].ar;
  let lo: number;
  let hi: number;

  if (state === "roll") {
    lo = Math.max(6, h * 0.92 - w / 2 + 6);
    hi = heroWidth - 6 - w / 2 - h * 0.92;
  } else {
    const pad =
      state === "stretch"
        ? Math.ceil(w * 0.05) + 6
        : state === "jump" || state === "meowJump"
          ? Math.ceil(h * 0.15) + 6
          : state === "sit" && wxMode === "rain"
            ? 16
            : 8;
    lo = pad;
    hi = heroWidth - w - pad;
  }

  if (hi < lo) {
    const mid = (lo + hi) / 2;
    return [mid, mid];
  }
  return [lo, hi];
}

/** 將座標限制於邊界區間 */
export function clampTo(x: number, bounds: readonly [number, number]): number {
  return Math.max(bounds[0], Math.min(bounds[1], x));
}

/** 計算靜止／寬姿勢的安全停靠 X（伸懶腰額外避開左上標題右緣） */
export function safeXFor(
  pose: PoseName,
  state: CatStateName,
  x: number,
  heroWidth: number,
  wxMode: WeatherReactionMode = "default",
  titleRightPx = 0
): number {
  const b = boundsFor(pose, state, heroWidth, wxMode);
  const candidate = state === "stretch" && titleRightPx > 0 ? Math.max(x, titleRightPx + 6) : x;
  return clampTo(candidate, b);
}

/** 權重隨機抽選 */
export function pickWeighted<T>(pairs: readonly (readonly [T, number])[], rng: () => number = Math.random): T {
  let sum = 0;
  for (const [, w] of pairs) sum += w;
  let r = rng() * sum;
  for (const [value, w] of pairs) {
    r -= w;
    if (r <= 0) return value;
  }
  return pairs[0][0];
}

/** 依天氣與目前狀態決定下一個動作（避免連續重複同一個非走路動作） */
export function pickNextState(
  currentState: CatStateName,
  wxMode: WeatherReactionMode = "default",
  isCold = false,
  rng: () => number = Math.random
): CatStateName {
  let pairs: readonly (readonly [CatStateName, number])[];
  if (isCold) {
    pairs = [
      ["curl", 34],
      ["sit", 20],
      ["walk", 20],
      ["eat", 14],
      ["stretch", 6],
      ["jump", 4],
      ["roll", 2],
    ];
  } else if (wxMode === "sun") {
    pairs = [
      ["stretch", 26],
      ["walk", 24],
      ["sit", 16],
      ["jump", 12],
      ["roll", 10],
      ["eat", 12],
    ];
  } else if (wxMode === "rain") {
    pairs = [
      ["sit", 30],
      ["jump", 22],
      ["walk", 18],
      ["eat", 14],
      ["roll", 8],
      ["stretch", 8],
    ];
  } else if (wxMode === "snow") {
    pairs = [
      ["jump", 28],
      ["walk", 24],
      ["roll", 18],
      ["sit", 14],
      ["eat", 16],
    ];
  } else {
    pairs = [
      ["walk", 30],
      ["sit", 22],
      ["jump", 13],
      ["roll", 11],
      ["eat", 12],
      ["stretch", 12],
    ];
  }

  const next = pickWeighted(pairs, rng);
  if (next === currentState && next !== "walk") {
    return "walk";
  }
  return next;
}

/** 障礙物矩形（相對於 hero 左上角） */
export interface HeroRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 計算對話泡泡位置（相對於 catActor 左上角），自動避開左上標題與右上天氣標籤 */
export function computeBubblePosition(params: {
  heroWidth: number;
  heroHeight: number;
  groundPx: number;
  catX: number;
  catY: number;
  actorWidth: number;
  actorHeight: number;
  bubbleWidth: number;
  bubbleHeight: number;
  obstacles: readonly HeroRect[];
}): { left: number; top: number } {
  const {
    heroWidth,
    heroHeight,
    groundPx,
    catX,
    catY,
    actorWidth,
    actorHeight,
    bubbleWidth,
    bubbleHeight,
    obstacles,
  } = params;

  const bw = bubbleWidth || 120;
  const bh = bubbleHeight || 28;
  const validObs = obstacles.filter((o) => o.right > o.left && o.bottom > o.top);

  let cx = Math.max(bw / 2 + 5, Math.min(heroWidth - bw / 2 - 5, catX + actorWidth * 0.56));
  // 以落地時貓頂部為基準，避免跳躍時泡泡跟著上下亂晃
  let top = Math.max(5, heroHeight - groundPx - actorHeight - 16);

  const hits = (x: number, y: number): HeroRect | undefined => {
    return validObs.find(
      (o) =>
        x - bw / 2 < o.right + 6 &&
        x + bw / 2 > o.left - 6 &&
        y < o.bottom + 6 &&
        y + bh > o.top - 6
    );
  };

  for (let pass = 0; pass < 3; pass++) {
    const o = hits(cx, top);
    if (!o) break;
    const candidates: readonly (readonly [number, number])[] = [
      [o.right + 6 + bw / 2, top],
      [cx, o.bottom + 6],
      [o.left - 6 - bw / 2, top],
    ];
    let placed = false;
    for (const [nx, ny] of candidates) {
      if (
        nx - bw / 2 >= 5 &&
        nx + bw / 2 <= heroWidth - 5 &&
        ny >= 5 &&
        ny + bh <= heroHeight - 5 &&
        !hits(nx, ny)
      ) {
        cx = nx;
        top = ny;
        placed = true;
        break;
      }
    }
    if (!placed) {
      top = Math.min(heroHeight - bh - groundPx - 4, o.bottom + 6);
    }
  }

  return {
    left: cx - catX,
    top: top - (heroHeight - groundPx - actorHeight + catY),
  };
}
