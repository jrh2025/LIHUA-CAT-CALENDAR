// 天氣資訊卡片元件（目前天氣、五城市切換、粗略定位、未來 7 天預報與離線快取提示）

import { forwardRef } from "react";
import { WEEK_LABELS } from "../lib/constants";
import {
  WEATHER_CITIES,
  formatUpdatedTime,
  wxInfo,
  type CachedWeather,
} from "../lib/weather";
import type { WeatherCity } from "../types";
import { WeatherIcon } from "./WeatherIcons";

interface WeatherCardProps {
  city: WeatherCity;
  weather: CachedWeather | null;
  loading: boolean;
  locating: boolean;
  errorMsg: string | null;
  onSelectCity: (city: WeatherCity) => void;
  onLocate: () => void;
  onRefresh: () => void;
}

export const WeatherCard = forwardRef<HTMLElement, WeatherCardProps>(function WeatherCard(
  { city, weather, loading, locating, errorMsg, onSelectCity, onLocate, onRefresh },
  ref
) {
  const current = weather?.payload.current;
  const currentInfo = current ? wxInfo(current.code) : null;

  return (
    <section ref={ref} className="wx-card" aria-label="天氣預報">
      {current && currentInfo ? (
        <div className="wx-top">
          <div className="wx-icon-box">
            <WeatherIcon kind={currentInfo.icon} />
          </div>
          <div className="wx-main">
            <div className="wx-temp-row">
              <span className="wx-temp">{Math.round(current.temp)}°C</span>
              <button
                type="button"
                className="wx-refresh-btn"
                disabled={loading}
                aria-label="更新天氣資料"
                onClick={onRefresh}
              >
                {loading ? "更新中…" : "更新"}
              </button>
            </div>
            <div className="wx-cond">
              {city}・{currentInfo.label}
            </div>
            <div className="wx-meta">
              <span className="wx-meta-item">體感 {Math.round(current.apparentTemp)}°</span>
              <span className="wx-meta-item">・濕度 {current.humidity}%</span>
              <span className="wx-meta-item">・風速 {Math.round(current.windSpeed)} km/h</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="wx-empty">
          <div className="wx-empty-text">
            {loading ? "正在取得天氣資料…" : "天氣暫時無法取得"}
          </div>
          {!loading ? (
            <button type="button" className="wx-retry-btn" onClick={onRefresh}>
              重新嘗試
            </button>
          ) : null}
        </div>
      )}

      {/* 五城市切換＋定位按鈕 */}
      <div className="wx-cities" role="group" aria-label="切換天氣城市">
        {WEATHER_CITIES.map((c) => {
          const active = c.name === city;
          return (
            <button
              key={c.name}
              type="button"
              className={`wx-city-btn${active ? " is-active" : ""}`}
              aria-pressed={active}
              onClick={() => onSelectCity(c.name)}
            >
              {c.name}
            </button>
          );
        })}
        <button
          type="button"
          className="wx-city-btn is-loc"
          disabled={locating}
          onClick={onLocate}
        >
          {locating ? "定位中…" : "定位"}
        </button>
      </div>

      {/* 未來 7 天預報（獨立水平捲動，避免 320px 整頁溢出） */}
      {weather && weather.payload.daily.length > 0 ? (
        <div className="wx-fore-scroll" aria-label="未來 7 天預報">
          <div className="wx-fore">
            {weather.payload.daily.map((d, idx) => {
              const di = wxInfo(d.code);
              const dt = new Date(`${d.date}T00:00:00`);
              const dow = idx === 0 ? "今天" : `週${WEEK_LABELS[dt.getDay()]}`;
              return (
                <div key={d.date} className="wx-fd">
                  <div className="wx-fd-dow">{dow}</div>
                  <WeatherIcon kind={di.icon} className="wx-fd-icon" />
                  <div className="wx-fd-hl">
                    {Math.round(d.tempMax)}°
                    <span className="wx-fd-lo">/{Math.round(d.tempMin)}°</span>
                  </div>
                  <div className="wx-fd-pop">{d.precipProb}%</div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {errorMsg && weather ? <div className="wx-err-note">{errorMsg}</div> : null}

      <div className="wx-note">
        {weather ? `更新於 ${formatUpdatedTime(weather.fetchedAt)}・` : ""}
        資料來源 Open-Meteo・小狸花貓住台南，預設顯示台南天氣
      </div>
    </section>
  );
});
