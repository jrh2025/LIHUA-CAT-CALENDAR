// 天氣資訊卡片元件（方案 A：僅顯示目前地點天氣與小巧定位／更新按鈕，地點清單統一移至設定頁）

import { forwardRef } from "react";
import { WEEK_LABELS } from "../lib/constants";
import {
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
  onLocate: () => void;
  onRefresh: () => void;
}

export const WeatherCard = forwardRef<HTMLElement, WeatherCardProps>(function WeatherCard(
  { city, weather, loading, locating, errorMsg, onLocate, onRefresh },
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
              <div className="wx-actions">
                <button
                  type="button"
                  className="wx-loc-btn"
                  disabled={locating}
                  aria-label="定位目前所在鄉鎮市區"
                  onClick={onLocate}
                >
                  {locating ? "定位中…" : "定位"}
                </button>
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
            </div>
            <div className="wx-cond">
              目前地點：{city}・{currentInfo.label}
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
            {loading ? `正在取得「${city}」天氣資料…` : `「${city}」天氣暫時無法取得`}
          </div>
          {!loading ? (
            <div className="wx-empty-actions">
              <button
                type="button"
                className="wx-loc-btn"
                disabled={locating}
                onClick={onLocate}
              >
                {locating ? "定位中…" : "定位"}
              </button>
              <button type="button" className="wx-retry-btn" onClick={onRefresh}>
                重新嘗試
              </button>
            </div>
          ) : null}
        </div>
      )}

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
        資料來源 Open-Meteo・想切換鄉鎮市區或搜尋全球城鎮請至「設定」
      </div>
    </section>
  );
});
