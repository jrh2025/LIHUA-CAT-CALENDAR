// 天氣核心模組單元測試（M4）

import { describe, expect, it } from "vitest";
import {
  TW_DISTRICTS,
  WEATHER_CACHE_TTL_MS,
  WEATHER_CITIES,
  WEATHER_CITY_GROUPS,
  buildOpenMeteoUrl,
  filterLocalLocations,
  findNearestCity,
  isCacheFresh,
  isColdWeather,
  isValidWeatherCity,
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

describe("台灣 22 縣市與海外熱門城市定位匹配與快取新鮮度", () => {
  it("包含台灣 22 縣市與 11 個海外熱門城市（共 33 個地點）並正確分組", () => {
    expect(WEATHER_CITIES).toHaveLength(33);
    expect(WEATHER_CITY_GROUPS.map((g) => g.region)).toEqual([
      "北部",
      "中部",
      "南部",
      "東部",
      "離島",
      "海外熱門",
    ]);
    const groupedCount = WEATHER_CITY_GROUPS.reduce((sum, g) => sum + g.cities.length, 0);
    expect(groupedCount).toBe(33);

    expect(isValidWeatherCity("台南")).toBe(true);
    expect(isValidWeatherCity("澎湖")).toBe(true);
    expect(isValidWeatherCity("連江")).toBe(true);
    expect(isValidWeatherCity("東京")).toBe(true);
    expect(isValidWeatherCity("大阪")).toBe(true);
    expect(isValidWeatherCity("首爾")).toBe(true);
    expect(isValidWeatherCity("火星")).toBe(false);
  });

  it("內建台灣 368 鄉鎮市區且支援舊版縣市名與關鍵字快篩", () => {
    expect(TW_DISTRICTS).toHaveLength(368);
    expect(isValidWeatherCity("台南市・永康區")).toBe(true);
    expect(isValidWeatherCity("台北市・大安區")).toBe(true);
    expect(isValidWeatherCity("台南")).toBe(true);
    expect(filterLocalLocations("永康").some((x) => x.name === "台南市・永康區")).toBe(true);
  });

  it("依經緯度匹配最近台灣鄉鎮市區或海外熱門城市", () => {
    expect(findNearestCity(23.027, 120.254)).toBe("台南市・永康區");
    expect(findNearestCity(25.027, 121.543)).toBe("台北市・大安區");
    expect(findNearestCity(25.19, 121.463)).toBe("新北市・淡水區");
    expect(findNearestCity(21.985, 120.764)).toBe("屏東縣・恆春鎮");
    expect(findNearestCity(24.413, 118.313)).toBe("金門縣・金城鎮");
    expect(findNearestCity(35.68, 139.65)).toBe("東京");
    expect(findNearestCity(37.56, 126.98)).toBe("首爾");
  });

  it("Open-Meteo 查詢 URL 使用 timezone=auto 以支援海外城市時區", () => {
    const url = buildOpenMeteoUrl("東京");
    expect(url).toContain("timezone=auto");
    expect(url).toContain("latitude=35.6762");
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
