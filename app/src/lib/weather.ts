// 天氣核心模組：Open-Meteo 免金鑰串接、台灣 368 鄉鎮市區＋海外熱門城市＋全球城鎮搜尋、快取新鮮度與 429 退避

import citiesJson from "../data/cities.json";
import twDistrictsJson from "../data/tw-districts.json";
import type { WeatherCity, WeatherCustomLocation, WeatherRegion } from "../types";
import type { WeatherReactionMode } from "./catMachine";
import { COLD_TEMP_THRESHOLD_C } from "./constants";
import { saveWeatherCache } from "./db";

export interface CityInfo {
  name: WeatherCity;
  region: WeatherRegion;
  lat: number;
  lon: number;
}

export interface TwDistrictInfo {
  county: string;
  district: string;
  name: WeatherCity;
  region: Exclude<WeatherRegion, "海外熱門">;
  lat: number;
  lon: number;
}

export interface CityGroup {
  region: WeatherRegion;
  cities: readonly CityInfo[];
}

export interface CountyDistrictGroup {
  county: string;
  region: Exclude<WeatherRegion, "海外熱門">;
  districts: readonly TwDistrictInfo[];
}

interface CitiesFile {
  default: string;
  cities: CityInfo[];
}

interface TwDistrictsFile {
  default: string;
  districts: TwDistrictInfo[];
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

/** 預設城市（相容舊版短名「台南」） */
export const DEFAULT_WEATHER_CITY: WeatherCity = "台南";

/** 台灣 368 鄉鎮市區完整離線清單（源自內政部界線重心計算） */
export const TW_DISTRICTS: readonly TwDistrictInfo[] = (twDistrictsJson as TwDistrictsFile).districts;

/** 舊版 22 縣市與海外熱門城市清單（向下相容 v0.7.1 設定與備份） */
export const LEGACY_WEATHER_CITIES: readonly CityInfo[] = (citiesJson as CitiesFile).cities;

/** 海外熱門城市清單 */
export const OVERSEAS_CITIES: readonly CityInfo[] = LEGACY_WEATHER_CITIES.filter(
  (c) => c.region === "海外熱門"
);

/** 所有內建城市清單（維持既有匯出名稱向下相容） */
export const WEATHER_CITIES: readonly CityInfo[] = LEGACY_WEATHER_CITIES;

/** 依縣市順序分組的台灣 368 鄉鎮市區（供兩段式選擇器使用） */
export const TW_COUNTY_ORDER: readonly string[] = Array.from(
  new Set(TW_DISTRICTS.map((d) => d.county))
);

export const TW_COUNTY_GROUPS: readonly CountyDistrictGroup[] = TW_COUNTY_ORDER.map((county) => {
  const districts = TW_DISTRICTS.filter((d) => d.county === county);
  return {
    county,
    region: districts[0]?.region ?? "南部",
    districts,
  };
});

/** 依分區整理的舊版地點群組（維持匯出相容） */
const REGION_ORDER: readonly WeatherRegion[] = [
  "北部",
  "中部",
  "南部",
  "東部",
  "離島",
  "海外熱門",
];

export const WEATHER_CITY_GROUPS: readonly CityGroup[] = REGION_ORDER.map((region) => ({
  region,
  cities: LEGACY_WEATHER_CITIES.filter((c) => c.region === region),
})).filter((group) => group.cities.length > 0);

/** 天氣快取新鮮度：30 分鐘內不重抓 */
export const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;

/** 收到 HTTP 429 限流時退避 15 分鐘 */
const RATE_LIMIT_BACKOFF_MS = 15 * 60 * 1000;
let rateLimitedUntilMs = 0;

/** 貓咪依天氣模式顯示的對話泡泡文案 */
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

/** 驗證字串是否為支援的內建天氣地點（台灣 368 鄉鎮、舊版 22 縣市或海外熱門城市） */
export function isValidWeatherCity(city: string): city is WeatherCity {
  if (!city || typeof city !== "string") return false;
  return (
    TW_DISTRICTS.some((d) => d.name === city) ||
    LEGACY_WEATHER_CITIES.some((c) => c.name === city)
  );
}

/** 驗證自訂全球搜尋地點物件 */
export function isValidCustomLocation(loc: unknown): loc is WeatherCustomLocation {
  if (!loc || typeof loc !== "object") return false;
  const obj = loc as Record<string, unknown>;
  return (
    typeof obj.name === "string" &&
    obj.name.trim().length > 0 &&
    obj.name.length <= 120 &&
    typeof obj.lat === "number" &&
    Number.isFinite(obj.lat) &&
    obj.lat >= -90 &&
    obj.lat <= 90 &&
    typeof obj.lon === "number" &&
    Number.isFinite(obj.lon) &&
    obj.lon >= -180 &&
    obj.lon <= 180
  );
}

/** 依名稱解析座標（依序比對 customLocation → 台灣 368 鄉鎮 → 舊版 22 縣市與海外城市 → 預設台南） */
export function resolveWeatherLocation(
  city: WeatherCity,
  customLocation?: WeatherCustomLocation | null
): { name: WeatherCity; lat: number; lon: number } {
  if (customLocation && isValidCustomLocation(customLocation) && customLocation.name === city) {
    return { name: customLocation.name, lat: customLocation.lat, lon: customLocation.lon };
  }
  const district = TW_DISTRICTS.find((d) => d.name === city);
  if (district) return { name: district.name, lat: district.lat, lon: district.lon };

  const legacy = LEGACY_WEATHER_CITIES.find((c) => c.name === city);
  if (legacy) return { name: legacy.name, lat: legacy.lat, lon: legacy.lon };

  const fallback =
    LEGACY_WEATHER_CITIES.find((c) => c.name === DEFAULT_WEATHER_CITY) ??
    LEGACY_WEATHER_CITIES[0];
  return { name: fallback.name, lat: fallback.lat, lon: fallback.lon };
}

/** 取得城市座標資訊，查無時回傳預設台南 */
export function getCityInfo(
  city: WeatherCity,
  customLocation?: WeatherCustomLocation | null
): CityInfo {
  const resolved = resolveWeatherLocation(city, customLocation);
  const district = TW_DISTRICTS.find((d) => d.name === resolved.name);
  if (district) {
    return { name: district.name, region: district.region, lat: district.lat, lon: district.lon };
  }
  const legacy = LEGACY_WEATHER_CITIES.find((c) => c.name === resolved.name);
  if (legacy) return legacy;
  return { name: resolved.name, region: "海外熱門", lat: resolved.lat, lon: resolved.lon };
}

/** WMO weather_code 對照表 */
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

/** 計算兩組經緯度之平面加權距離平方（供近距離比對使用） */
function distSqWeighted(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const cosLat = Math.cos((lat1 * Math.PI) / 180);
  const dLat = lat2 - lat1;
  const dLon = (lon2 - lon1) * cosLat;
  return dLat * dLat + dLon * dLon;
}

/**
 * 依經緯度尋找最近地點：
 * - 若位於台灣本島與澎金馬附近（lat 21.0..26.8, lon 117.5..122.6），優先比對 368 鄉鎮市區
 * - 否則比對海外熱門城市清單
 */
export function findNearestCity(lat: number, lon: number): WeatherCity {
  const inTaiwanBounds = lat >= 21.0 && lat <= 26.8 && lon >= 117.5 && lon <= 122.6;
  const pool: readonly { name: string; lat: number; lon: number }[] = inTaiwanBounds
    ? TW_DISTRICTS
    : OVERSEAS_CITIES.length > 0
      ? OVERSEAS_CITIES
      : LEGACY_WEATHER_CITIES;

  let best: WeatherCity = DEFAULT_WEATHER_CITY;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const item of pool) {
    const d = distSqWeighted(lat, lon, item.lat, item.lon);
    if (d < bestDist) {
      bestDist = d;
      best = item.name;
    }
  }
  return best;
}

/** 保留別名供明確呼叫 */
export const findNearestLocation = findNearestCity;

/** 判斷是否為鄉鎮名稱並回傳其所屬縣市（找不到回傳空字串） */
export function getCountyOfLocation(city: WeatherCity): string {
  const d = TW_DISTRICTS.find((item) => item.name === city);
  return d?.county ?? "";
}

/** 以關鍵字快速篩選台灣 368 鄉鎮市區與海外熱門城市（最多回傳 30 筆） */
export function filterLocalLocations(
  query: string,
  limit = 30
): { name: WeatherCity; label: string; lat: number; lon: number; isTaiwan: boolean }[] {
  const q = query.trim().replace(/臺/g, "台").toLowerCase();
  if (!q) return [];
  const results: { name: WeatherCity; label: string; lat: number; lon: number; isTaiwan: boolean }[] = [];
  for (const d of TW_DISTRICTS) {
    const hay = `${d.county}${d.district}${d.name}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({ name: d.name, label: d.name, lat: d.lat, lon: d.lon, isTaiwan: true });
      if (results.length >= limit) return results;
    }
  }
  for (const c of OVERSEAS_CITIES) {
    if (c.name.toLowerCase().includes(q)) {
      results.push({ name: c.name, label: `${c.name}（海外）`, lat: c.lat, lon: c.lon, isTaiwan: false });
      if (results.length >= limit) return results;
    }
  }
  return results;
}

/** 線上搜尋全球任意小鎮（Open-Meteo Geocoding API，免金鑰） */
export async function searchGlobalLocations(query: string): Promise<WeatherCustomLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 8_000);
  try {
    const params = new URLSearchParams({
      name: trimmed,
      count: "8",
      language: "zh",
      format: "json",
    });
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(`搜尋服務回應異常（HTTP ${res.status}）`);
    }
    const raw = (await res.json()) as { results?: unknown[] };
    if (!Array.isArray(raw.results)) return [];
    const out: WeatherCustomLocation[] = [];
    for (const item of raw.results) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const nameRaw = typeof r.name === "string" ? r.name.trim() : "";
      const lat = Number(r.latitude);
      const lon = Number(r.longitude);
      const admin1 = typeof r.admin1 === "string" ? r.admin1.trim() : "";
      const country = typeof r.country === "string" ? r.country.trim() : "";
      if (!nameRaw || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const displayName = admin1 && admin1 !== nameRaw ? `${nameRaw}・${admin1}` : nameRaw;
      out.push({
        name: displayName.slice(0, 80),
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
        ...(country ? { country } : {}),
      });
    }
    return out;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("搜尋連線逾時，請稍後再試");
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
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
export function buildOpenMeteoUrl(
  city: WeatherCity,
  customLocation?: WeatherCustomLocation | null
): string {
  const info = resolveWeatherLocation(city, customLocation);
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
export async function fetchCityWeather(
  city: WeatherCity,
  customLocation?: WeatherCustomLocation | null
): Promise<CachedWeather> {
  if (Date.now() < rateLimitedUntilMs) {
    throw new Error("天氣服務暫時限流中，稍後再試");
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(buildOpenMeteoUrl(city, customLocation), {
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
