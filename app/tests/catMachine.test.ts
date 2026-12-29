// 貓咪動畫狀態機、翻滾錨點與泡泡避讓幾何計算單元測試（M3）

import { describe, expect, it } from "vitest";
import {
  POSES,
  boundsFor,
  computeBubblePosition,
  pickNextState,
  rollLift,
  safeXFor,
  type CatStateName,
  type PoseName,
} from "../src/lib/catMachine";

describe("POSES 姿勢元資料", () => {
  it("包含 7 個去背姿勢且寬高比合法", () => {
    const keys: PoseName[] = ["sit", "walk1", "walk2", "jump", "roll", "eat", "stretch"];
    expect(Object.keys(POSES).sort()).toEqual([...keys].sort());
    for (const k of keys) {
      expect(POSES[k].w).toBeGreaterThan(0);
      expect(POSES[k].ar).toBeGreaterThan(0);
    }
    expect(POSES.sit.lids).toHaveLength(2);
    expect(POSES.roll.lids).toBeNull();
    expect(POSES.eat.lids).toBeNull();
    expect(POSES.stretch.lids).toBeNull();
  });
});

describe("幾何邊界與翻滾抬升", () => {
  it("rollLift 在 t ∈ [0, 1] 皆非負且起點為 0", () => {
    expect(rollLift(0, 400)).toBe(0);
    for (let i = 0; i <= 20; i++) {
      expect(rollLift(i / 20, 320)).toBeGreaterThanOrEqual(0);
    }
  });

  it("在 320px / 360px / 400px 寬度下所有姿勢 boundsFor 皆 lo <= hi", () => {
    const widths = [320, 360, 400];
    const cases: [PoseName, CatStateName][] = [
      ["sit", "sit"],
      ["walk1", "walk"],
      ["jump", "jump"],
      ["jump", "meowJump"],
      ["roll", "roll"],
      ["roll", "curl"],
      ["eat", "eat"],
      ["stretch", "stretch"],
    ];
    for (const w of widths) {
      for (const [pose, state] of cases) {
        const [lo, hi] = boundsFor(pose, state, w, "rain");
        expect(lo).toBeLessThanOrEqual(hi);
        expect(Number.isFinite(lo)).toBe(true);
        expect(Number.isFinite(hi)).toBe(true);
      }
    }
  });

  it("stretch 動作會避開左上標題右緣且不超出邊界", () => {
    const x = safeXFor("stretch", "stretch", 10, 400, "sun", 160);
    const [lo, hi] = boundsFor("stretch", "stretch", 400, "sun");
    expect(x).toBeGreaterThanOrEqual(166);
    expect(x).toBeGreaterThanOrEqual(lo);
    expect(x).toBeLessThanOrEqual(hi);
  });
});

describe("狀態轉移與對話泡泡避讓", () => {
  it("pickNextState 不連續重複同一個非走路動作", () => {
    expect(pickNextState("sit", "rain", false, () => 0)).toBe("walk");
    expect(pickNextState("curl", "default", true, () => 0)).toBe("walk");
    expect(pickNextState("walk", "sun", false, () => 0)).toBe("stretch");
  });

  it("computeBubblePosition 在泡泡擋到左上標題時會移開且不超出 hero", () => {
    const pos = computeBubblePosition({
      heroWidth: 320,
      heroHeight: 308,
      groundPx: 60,
      catX: 20,
      catY: 0,
      actorWidth: 100,
      actorHeight: 150,
      bubbleWidth: 110,
      bubbleHeight: 30,
      obstacles: [{ left: 16, top: 14, right: 180, bottom: 110 }],
    });
    const absLeft = 20 + pos.left - 55;
    const absRight = 20 + pos.left + 55;
    const absTop = 308 - 60 - 150 + pos.top;
    expect(absLeft).toBeGreaterThanOrEqual(5);
    expect(absRight).toBeLessThanOrEqual(315);
    // 應避開障礙物（在右側或下方）
    const clearOfObs = absLeft >= 180 || absTop >= 110;
    expect(clearOfObs).toBe(true);
  });
});
