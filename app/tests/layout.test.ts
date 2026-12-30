// 主頁版面配置純邏輯單元測試（排序、顯示／隱藏防呆、橫式雙欄方案 A）

import { describe, expect, it } from "vitest";
import {
  cloneDefaultHomeLayout,
  isDefaultHomeLayout,
  moveHomeBlock,
  normalizeHomeLayout,
  splitLandscapeColumns,
  toggleHomeBlockVisible,
} from "../src/lib/layout";

describe("主頁版面正規化與預設判定", () => {
  it("空值、非陣列或損壞資料時退回完整預設版面", () => {
    const def = cloneDefaultHomeLayout();
    expect(normalizeHomeLayout(undefined)).toEqual(def);
    expect(normalizeHomeLayout(null)).toEqual(def);
    expect(normalizeHomeLayout("invalid")).toEqual(def);
    expect(isDefaultHomeLayout(def)).toBe(true);
  });

  it("過濾重複與非法項目並自動補齊缺漏區塊", () => {
    const normalized = normalizeHomeLayout([
      { id: "weather", visible: false },
      { id: "unknown", visible: true },
      { id: "weather", visible: true },
      { id: "calendar", visible: true },
    ]);
    expect(normalized).toEqual([
      { id: "weather", visible: false },
      { id: "calendar", visible: true },
      { id: "hero", visible: true },
      { id: "dayPanel", visible: true },
    ]);
    expect(isDefaultHomeLayout(normalized)).toBe(false);
  });

  it("防呆：全部隱藏時自動開啟第一個區塊", () => {
    const normalized = normalizeHomeLayout([
      { id: "dayPanel", visible: false },
      { id: "calendar", visible: false },
      { id: "weather", visible: false },
      { id: "hero", visible: false },
    ]);
    expect(normalized[0]).toEqual({ id: "dayPanel", visible: true });
    expect(normalized.filter((b) => b.visible)).toHaveLength(1);
  });
});

describe("主頁區塊排序與顯示／隱藏切換", () => {
  it("正確上移與下移一格，邊界不越界", () => {
    const def = cloneDefaultHomeLayout();
    expect(moveHomeBlock(def, "hero", -1)).toEqual(def);
    expect(moveHomeBlock(def, "dayPanel", 1)).toEqual(def);

    const movedUp = moveHomeBlock(def, "weather", -1);
    expect(movedUp.map((b) => b.id)).toEqual(["weather", "hero", "calendar", "dayPanel"]);

    const movedDown = moveHomeBlock(movedUp, "weather", 1);
    expect(movedDown.map((b) => b.id)).toEqual(["hero", "weather", "calendar", "dayPanel"]);
  });

  it("禁止關閉最後一個可見區塊", () => {
    let layout = cloneDefaultHomeLayout();
    for (const id of ["hero", "weather", "calendar"] as const) {
      const res = toggleHomeBlockVisible(layout, id);
      expect(res.blockedLastVisible).toBe(false);
      layout = res.layout;
    }
    const lastAttempt = toggleHomeBlockVisible(layout, "dayPanel");
    expect(lastAttempt.blockedLastVisible).toBe(true);
    expect(lastAttempt.layout.find((b) => b.id === "dayPanel")?.visible).toBe(true);
  });
});

describe("橫式雙欄方案 A 分欄", () => {
  it("左欄保留 hero/weather 相對順序，右欄保留 calendar/dayPanel 相對順序", () => {
    const custom = [
      { id: "dayPanel" as const, visible: true },
      { id: "weather" as const, visible: true },
      { id: "calendar" as const, visible: true },
      { id: "hero" as const, visible: true },
    ];
    expect(splitLandscapeColumns(custom)).toEqual({
      left: ["weather", "hero"],
      right: ["dayPanel", "calendar"],
    });
  });

  it("隱藏整欄區塊時對應欄為空，方便自動撐滿單欄置中", () => {
    const onlyRight = [
      { id: "hero" as const, visible: false },
      { id: "weather" as const, visible: false },
      { id: "calendar" as const, visible: true },
      { id: "dayPanel" as const, visible: true },
    ];
    expect(splitLandscapeColumns(onlyRight)).toEqual({
      left: [],
      right: ["calendar", "dayPanel"],
    });
  });
});
