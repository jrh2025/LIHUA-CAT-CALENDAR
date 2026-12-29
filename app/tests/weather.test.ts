// 天氣核心模組單元測試（M4）

import { describe, expect, it } from "vitest";
import {
  WEATHER_CACHE_TTL_MS,
  WEATHER_CITIES,
  findNearestCity,
  isCacheFresh,
  isColdWeather,
  parseOpenMeteoResponse,
  wxInfo,
} from "../src/lib/weather";

describe("WMO 天氣代碼與冷天閾值", () => {
  it("完整對照 docs/04 第 1.3 節所有天氣代碼", () => {
    expect(wxInfo(0)).toEqual({ label: "晴天", icon: "sun", mode: "sun" });
    expect(wxInfo(1)).toEqual({ label: "晴時多雲", icon: "partly", mode: "sun" });
    expect(wxInfo(2)).toEqual({ label: "多雲", icon: "partly", mode: "cloud" });
    expect(wxInfo(3)).toEqual({ label: "陰天", icon: "cloud", mode: "cloud" });
    expect(wxInfo(45)).toEqual({ label: "有霧", icon: "fog", mode: "cloud" });
    expect(wxInfo(55)).toEqual({ label: "毛毛雨", icon: "drizzle", mode: "rain" });
    expect(wxInfo(61)).toEqual({ label: "下雨", icon: "rain", mode: "rain" });
    expect(wxInfo(71)).toEqual({ label: "下雪", icon: "snow", mode: "snow" });
    expect(wxInfo(80)).toEqual({ label: "陣雨", icon: "rain", mode: "rain" });
    expect(wxInfo(86)).toEqual({ label: "陣雪", icon: "snow", mode: "snow" });
    expect(wxInfo(95)).toEqual({ label: "雷雨", icon: "thunder", mode: "rain" });
    expect(wxInfo(999)).toEqual({ label: "多雲", icon: "cloud", mode: "cloud" });
  });

  it("冷天反應閾值定案為 <= 12°C", () => {
    expect(isColdWeather(12)).toBe(true);
    expect(isColdWeather(9.5)).toBe(true);
    expect(isColdWeather(12.1)).toBe(false);
    expect(isColdWeather(23.6)).toBe(false);
  });
});

describe("五城市定位匹配與快取新鮮度", () => {
  it("包含台灣五城市且預設找回最近城市", () => {
    expect(WEATHER_CITIES.map((c) => c.name)).toEqual(["台南", "台北", "台中", "高雄", "花蓮"]);
    expect(findNearestCity(22.99, 120.21)).toBe("台南");
    expect(findNearestCity(25.04, 121.55)).toBe("台北");
    expect(findNearestCity(24.15, 120.67)).toBe("台中");
    expect(findNearestCity(22.63, 120.3)).toBe("高雄");
    expect(findNearestCity(23.99, 121.6)).toBe("花蓮");
  });

  it("30 分鐘內視為新鮮快取，超過則需背景重抓", () => {
    const base = Date.parse("2026-12-29T12:00:00Z");
    expect(isCacheFresh("2026-12-29T12:00:00Z", base + WEATHER_CACHE_TTL_MS - 1000)).toBe(true);
    expect(isCacheFresh("2026-12-29T12:00:00Z", base + WEATHER_CACHE_TTL_MS + 1000)).toBe(false);
    expect(isCacheFresh("invalid-date", base)).toBe(false);
  });
});

describe("Open-Meteo API 回應解析", () => {
  it("正確解析標準回應並拒絕缺欄資料", () => {
    const sample = {
      current: {
        temperature_2m: 23.6,
        apparent_temperature: 23.2,
        relative_humidity_2m: 61,
        weather_code: 1,
        wind_speed_10m: 15.7,
      },
      daily: {
        time: ["2026-12-29", "2026-12-30"],
        weather_code: [1, 61],
        temperature_2m_max: [25, 22],
        temperature_2m_min: [17, 15],
        precipitation_probability_max: [10, 80],
      },
    };
    const parsed = parseOpenMeteoResponse("台南", sample);
    expect(parsed.city).toBe("台南");
    expect(parsed.current.temp).toBe(23.6);
    expect(parsed.daily).toHaveLength(2);
    expect(parsed.daily[1].precipProb).toBe(80);

    expect(() => parseOpenMeteoResponse("台南", {})).toThrow();
    expect(() => parseOpenMeteoResponse("台南", { current: {}, daily: {} })).toThrow();
  });
});
