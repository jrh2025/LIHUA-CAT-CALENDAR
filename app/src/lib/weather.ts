// 天氣核心模組：Open-Meteo 免金鑰串接、台灣 22 縣市與海外熱門城市、WMO 代碼對照、快取新鮮度與 429 退避（M4）
// 依 docs/04-天氣模組.md 定案：預設台南、冷天閾值 12°C（引用 constants.ts）

import citiesJson from "../data/cities.json";
import type { WeatherCity, WeatherRegion } from "../types";
import type { WeatherReactionMode } from "./catMachine";
import { COLD_TEMP_THRESHOLD_C } from "./constants";
import { saveWeatherCache } from "./db";

export interface CityInfo {
  name: WeatherCity;
  region: WeatherRegion;
  lat: number;
  lon: number;
}

export interface CityGroup {
  region: WeatherRegion;
  cities: readonly CityInfo[];
}

interface CitiesFile {
  default: string;
  cities: CityInfo[];
}

export type WeatherIconKind =
  | "sun"
  | "partly"
  | "cloud"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "thunder";

export interface WeatherInfo {
  label: string;
  icon: WeatherIconKind;
  mode: Exclude<WeatherReactionMode, "default">;
}

export interface WeatherCurrent {
  temp: number;
  apparentTemp: number;
  humidity: number;
  code: number;
  windSpeed: number;
}

export interface WeatherDailyItem {
  date: string;
  code: number;
  tempMax: number;
  tempMin: number;
  precipProb: number;
}

export interface WeatherPayload {
  city: WeatherCity;
  current: WeatherCurrent;
  daily: WeatherDailyItem[];
}

export interface CachedWeather {
  payload: WeatherPayload;
  fetchedAt: string;
}

/** 預設城市（小狸花貓住台南） */
export const DEFAULT_WEATHER_CITY: WeatherCity = "台南";

/** 支援的所有天氣地點清單（台灣 22 縣市＋海外熱門城市，源自 data/cities.json） */
export const WEATHER_CITIES: readonly CityInfo[] = (citiesJson as CitiesFile).cities;

/** 天氣地點分區顯示順序 */
const REGION_ORDER: readonly WeatherRegion[] = [
  "北部",
  "中部",
  "南部",
  "東部",
  "離島",
  "海外熱門",
];

/** 依分區整理的地點群組（供設定頁下拉選單 optgroup 使用） */
export const WEATHER_CITY_GROUPS: readonly CityGroup[] = REGION_ORDER.map((region) => ({
  region,
  cities: WEATHER_CITIES.filter((c) => c.region === region),
})).filter((group) => group.cities.length > 0);

/** 天氣快取新鮮度：30 分鐘內不重抓 */
export const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;

/** 收到 HTTP 429 限流時退避 15 分鐘 */
const RATE_LIMIT_BACKOFF_MS = 15 * 60 * 1000;
let rateLimitedUntilMs = 0;

/** 貓咪依天氣模式顯示的對話泡泡文案（對齊 docs/04 第 5 節） */
export const WX_REACTION_LINES: Record<Exclude<WeatherReactionMode, "default"> | "cold", string> = {
  sun: "曬太陽，伸個懶腰～",
  rain: "下雨了，撐傘躲雨喵",
  cloud: "陰天，慢慢過日子",
  snow: "下雪啦，追雪花！",
  cold: "好冷，縮成一團…",
};

/** 判斷是否符合冷天條件（定案 <= 12°C） */
export function isColdWeather(tempC: number): boolean {
  return tempC <= COLD_TEMP_THRESHOLD_C;
}

/** 驗證字串是否為支援的天氣地點之一 */
export function isValidWeatherCity(city: string): city is WeatherCity {
  return WEATHER_CITIES.some((c) => c.name === city);
}

/** 取得城市座標資訊，查無時回傳預設台南 */
export function getCityInfo(city: WeatherCity): CityInfo {
  return (
    WEATHER_CITIES.find((c) => c.name === city) ??
    WEATHER_CITIES.find((c) => c.name === DEFAULT_WEATHER_CITY) ??
    WEATHER_CITIES[0]
  );
}

/** WMO weather_code 對照表（對齊 docs/04 第 1.3 節） */
export function wxInfo(code: number): WeatherInfo {
  if (code === 0) return { label: "晴天", icon: "sun", mode: "sun" };
  if (code === 1) return { label: "晴時多雲", icon: "partly", mode: "sun" };
  if (code === 2) return { label: "多雲", icon: "partly", mode: "cloud" };
  if (code === 3) return { label: "陰天", icon: "cloud", mode: "cloud" };
  if (code === 45 || code === 48) return { label: "有霧", icon: "fog", mode: "cloud" };
  if (code >= 51 && code <= 57) return { label: "毛毛雨", icon: "drizzle", mode: "rain" };
  if (code >= 61 && code <= 67) return { label: "下雨", icon: "rain", mode: "rain" };
  if (code >= 71 && code <= 77) return { label: "下雪", icon: "snow", mode: "snow" };
  if (code >= 80 && code <= 82) return { label: "陣雨", icon: "rain", mode: "rain" };
  if (code === 85 || code === 86) return { label: "陣雪", icon: "snow", mode: "snow" };
  if (code >= 95 && code <= 99) return { label: "雷雨", icon: "thunder", mode: "rain" };
  return { label: "多雲", icon: "cloud", mode: "cloud" };
}

/** 依經緯度尋找所有支援地點中距離最近者（僅本地計算，不上傳或儲存位置歷史） */
export function findNearestCity(lat: number, lon: number): WeatherCity {
  let best: WeatherCity = DEFAULT_WEATHER_CITY;
  let bestDist = Number.POSITIVE_INFINITY;
  const cosLat = Math.cos((lat * Math.PI) / 180);

  for (const city of WEATHER_CITIES) {
    const dLat = city.lat - lat;
    const dLon = (city.lon - lon) * cosLat;
    const distSq = dLat * dLat + dLon * dLon;
    if (distSq < bestDist) {
      bestDist = distSq;
      best = city.name;
    }
  }
  return best;
}

/** 判斷快取是否仍在 30 分鐘新鮮期內 */
export function isCacheFresh(fetchedAt: string, nowMs: number = Date.now()): boolean {
  const ts = Date.parse(fetchedAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts >= 0 && nowMs - ts < WEATHER_CACHE_TTL_MS;
}

/** 將 ISO 時間字串格式化為本地 HH:mm */
export function formatUpdatedTime(isoString: string): string {
  const date = new Date(isoString);
  if (!Number.isFinite(date.getTime())) return "--:--";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** 建立 Open-Meteo 預報查詢網址（免金鑰） */
export function buildOpenMeteoUrl(city: WeatherCity): string {
  const info = getCityInfo(city);
  const params = new URLSearchParams({
    latitude: String(info.lat),
    longitude: String(info.lon),
    current:
      "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "7",
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

/** 解析並驗證 Open-Meteo 回應 JSON */
export function parseOpenMeteoResponse(city: WeatherCity, raw: unknown): WeatherPayload {
  if (!raw || typeof raw !== "object") {
    throw new Error("天氣資料格式異常");
  }
  const obj = raw as Record<string, unknown>;
  const current = obj.current as Record<string, unknown> | undefined;
  const daily = obj.daily as Record<string, unknown> | undefined;

  if (!current || typeof current !== "object" || !daily || typeof daily !== "object") {
    throw new Error("天氣資料缺少必要欄位");
  }

  const temp = Number(current.temperature_2m);
  const apparentTemp = Number(current.apparent_temperature);
  const humidity = Number(current.relative_humidity_2m);
  const code = Number(current.weather_code);
  const windSpeed = Number(current.wind_speed_10m);

  if (
    !Number.isFinite(temp) ||
    !Number.isFinite(apparentTemp) ||
    !Number.isFinite(humidity) ||
    !Number.isFinite(code) ||
    !Number.isFinite(windSpeed)
  ) {
    throw new Error("目前天氣數值不完整");
  }

  const times = Array.isArray(daily.time) ? daily.time : [];
  const codes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
  const maxes = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const mins = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const pops = Array.isArray(daily.precipitation_probability_max)
    ? daily.precipitation_probability_max
    : [];

  const len = Math.min(7, times.length, codes.length, maxes.length, mins.length);
  const dailyItems: WeatherDailyItem[] = [];

  for (let i = 0; i < len; i++) {
    const dStr = typeof times[i] === "string" ? (times[i] as string) : "";
    const dCode = Number(codes[i]);
    const tMax = Number(maxes[i]);
    const tMin = Number(mins[i]);
    const pop = Number(pops[i] ?? 0);
    if (!dStr || !Number.isFinite(dCode) || !Number.isFinite(tMax) || !Number.isFinite(tMin)) {
      continue;
    }
    dailyItems.push({
      date: dStr,
      code: dCode,
      tempMax: tMax,
      tempMin: tMin,
      precipProb: Number.isFinite(pop) ? Math.max(0, Math.min(100, Math.round(pop))) : 0,
    });
  }

  if (dailyItems.length === 0) {
    throw new Error("未來預報資料為空");
  }

  return {
    city,
    current: {
      temp,
      apparentTemp,
      humidity: Math.max(0, Math.min(100, Math.round(humidity))),
      code,
      windSpeed,
    },
    daily: dailyItems,
  };
}

/** 抓取 Open-Meteo 最新天氣並寫入本機 SQLite 快取（含逾時與 429 限流退避） */
export async function fetchCityWeather(city: WeatherCity): Promise<CachedWeather> {
  if (Date.now() < rateLimitedUntilMs) {
    throw new Error("天氣服務暫時限流中，稍後再試");
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(buildOpenMeteoUrl(city), {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    if (response.status === 429) {
      rateLimitedUntilMs = Date.now() + RATE_LIMIT_BACKOFF_MS;
      throw new Error("天氣查詢過於頻繁，已暫停更新 15 分鐘");
    }

    if (!response.ok) {
      throw new Error(`天氣服務回應異常（HTTP ${response.status}）`);
    }

    const raw = (await response.json()) as unknown;
    const payload = parseOpenMeteoResponse(city, raw);
    const fetchedAt = new Date().toISOString();
    await saveWeatherCache(city, payload, fetchedAt);
    return { payload, fetchedAt };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("天氣連線逾時，請稍後再試");
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
