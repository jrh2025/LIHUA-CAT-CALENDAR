// 上半部月份主題區（12 月場景＋環境粒子 Canvas＋活潑小狸花貓＋地面帶）

import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import type { WeatherReactionMode } from "../lib/catMachine";
import {
  GROUND_STRIP_PX,
  HERO_HEIGHT_PX,
  SWIPE_THRESHOLD_PX,
} from "../lib/constants";
import { ParticleSystem } from "../lib/particles";
import { getMonthBackgroundUrl, getMonthTheme } from "../lib/themes";
import type { WeatherIconKind } from "../lib/weather";
import type { WeatherCity } from "../types";
import { CatActor, type CatActionSignal } from "./CatActor";
import { SoundIcon } from "./Icons";
import { WeatherIcon } from "./WeatherIcons";

/** 右上角天氣標籤晶片資料 */
export interface HeroWeatherChip {
  city: WeatherCity;
  temp: number;
  label: string;
  icon: WeatherIconKind;
  onClick: () => void;
}

interface HeroSceneProps {
  /** 目前檢視月份（0 = 1 月） */
  monthIndex: number;
  /** 是否顯示「回到今天」按鈕（非當月或未選中今天時） */
  showTodayButton: boolean;
  /** 是否靜音 */
  muted: boolean;
  /** 是否降低動態 */
  reduceMotion: boolean;
  /** 天氣模式（由 M4 天氣模組傳入，無資料時為 default） */
  wxMode?: WeatherReactionMode;
  /** 冷天旗標（<= 12°C） */
  isCold?: boolean;
  /** 右上角天氣晶片（無快取且無即時資料時為 null） */
  weatherChip?: HeroWeatherChip | null;
  /** 來自 App 的互動訊號（翻月／完成行程／開聲／天氣反應） */
  actionSignal: CatActionSignal | null;
  onShiftMonth: (delta: number) => void;
  onGoToday: () => void;
  onToggleMute: () => void;
}

/** 格式化為 24 小時制 HH:mm（如 10:32） */
function formatCurrentTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function HeroScene({
  monthIndex,
  showTodayButton,
  muted,
  reduceMotion,
  wxMode = "default",
  isCold = false,
  weatherChip = null,
  actionSignal,
  onShiftMonth,
  onGoToday,
  onToggleMute,
}: HeroSceneProps) {
  const theme = getMonthTheme(monthIndex);
  const bgUrl = getMonthBackgroundUrl(monthIndex);

  const heroRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const touchStartX = useRef<number | null>(null);
  const lastSwipeAtRef = useRef<number>(0);

  const particleSystem = useMemo(() => new ParticleSystem(), []);
  const [nowTime, setNowTime] = useState<string>(() => formatCurrentTime(new Date()));

  useEffect(() => {
    const syncClock = () => {
      const next = formatCurrentTime(new Date());
      setNowTime((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncClock, 1000);
    const onVisibility = () => {
      if (!document.hidden) syncClock();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX === "number") {
      const dx = endX - touchStartX.current;
      if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
        lastSwipeAtRef.current = Date.now();
        onShiftMonth(dx < 0 ? 1 : -1);
      }
    }
    touchStartX.current = null;
  };

  return (
    <section
      ref={heroRef}
      className="hero"
      style={{
        background: `linear-gradient(rgba(255,255,255,0.10), rgba(0,0,0,0.20)), ${theme.ground}`,
        ["--hero-h" as string]: `${HERO_HEIGHT_PX}px`,
        ["--strip" as string]: `${GROUND_STRIP_PX}px`,
      }}
      aria-label={`${monthIndex + 1} 月主題場景：${theme.title}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* 場景背景 SVG：僅覆蓋地面帶上方 */}
      <img
        className="hero-scene-img"
        src={bgUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
      />

      {/* 環境粒子層（地面帶上方） */}
      <canvas ref={canvasRef} className="hero-fx-canvas" aria-hidden="true" />

      {/* 地面帶上緣分隔基準線（貓腳步線與固定按鈕之間保留 10px 間隙） */}
      <div className="hero-ground-line" aria-hidden="true" />

      {/* 活生生的小狸花貓（錨點 bottom: 60px，坐落於地面帶上緣之上） */}
      <CatActor
        heroRef={heroRef}
        titleRef={titleRef}
        canvasRef={canvasRef}
        particleSystem={particleSystem}
        monthIndex={monthIndex}
        wxMode={wxMode}
        isCold={isCold}
        muted={muted}
        reduceMotion={reduceMotion}
        lastSwipeAtRef={lastSwipeAtRef}
        actionSignal={actionSignal}
      />

      {/* 左上角月份標題與呼應集數標籤（層級高於貓，泡泡自動避讓） */}
      <div ref={titleRef} className="hero-title">
        <div className="hero-month">{monthIndex + 1} 月</div>
        <div className="hero-theme">{theme.title}</div>
        {theme.episode_ref ? <span className="hero-ep">{theme.episode_ref}</span> : null}
      </div>

      {/* 右上角天氣標籤晶片（永遠顯示城市名，標記為泡泡避讓障礙物） */}
      {weatherChip ? (
        <button
          type="button"
          className="hero-wx-chip"
          data-bubble-obstacle="true"
          aria-label={`目前天氣：${weatherChip.city} ${Math.round(weatherChip.temp)} 度 ${weatherChip.label}，點擊查看預報`}
          onClick={(e) => {
            e.stopPropagation();
            weatherChip.onClick();
          }}
        >
          <WeatherIcon kind={weatherChip.icon} className="hero-wx-icon" />
          <span className="hero-wx-temp">{Math.round(weatherChip.temp)}°</span>
          <span className="hero-wx-city">{weatherChip.city}</span>
        </button>
      ) : null}

      {/* 地面帶左下：「回到今天」固定按鈕 */}
      {showTodayButton ? (
        <button type="button" className="hero-today-btn" onClick={onGoToday}>
          回到今天
        </button>
      ) : null}

      {/* 地面帶右下：現在時間（24 小時制）＋靜音切換按鈕 */}
      <div className="hero-strip-right">
        <div className="hero-clock" aria-label={`現在時間 ${nowTime}`}>
          {nowTime}
        </div>
        <button
          type="button"
          className={`hero-sound-btn${muted ? " is-muted" : ""}`}
          aria-label={muted ? "開啟貓咪叫聲" : "關閉貓咪叫聲"}
          aria-pressed={!muted}
          onClick={(e) => {
            e.stopPropagation();
            onToggleMute();
          }}
        >
          <SoundIcon muted={muted} />
        </button>
      </div>
    </section>
  );
}
