// 上半部月份主題區（地面帶＋靜態小狸花貓，預留 M3 動態狀態機與 M4 天氣晶片接點）

import { useRef, type TouchEvent } from "react";
import catSitWave from "../assets/cat-poses/cat-sit-wave.png";
import {
  CAT_GROUND_PX,
  GROUND_STRIP_PX,
  HERO_HEIGHT_PX,
  SWIPE_THRESHOLD_PX,
} from "../lib/constants";
import { getMonthBackgroundUrl, getMonthTheme } from "../lib/themes";
import { SoundIcon } from "./Icons";

interface HeroSceneProps {
  /** 目前檢視月份（0 = 1 月） */
  monthIndex: number;
  /** 是否顯示「回到今天」按鈕（非當月或未選中今天時） */
  showTodayButton: boolean;
  /** 是否靜音（預留 M3 音效開關） */
  muted: boolean;
  onShiftMonth: (delta: number) => void;
  onGoToday: () => void;
  onToggleMute: () => void;
}

export function HeroScene({
  monthIndex,
  showTodayButton,
  muted,
  onShiftMonth,
  onGoToday,
  onToggleMute,
}: HeroSceneProps) {
  const theme = getMonthTheme(monthIndex);
  const bgUrl = getMonthBackgroundUrl(monthIndex);
  const touchStartX = useRef<number | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX === "number") {
      const dx = endX - touchStartX.current;
      if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
        onShiftMonth(dx < 0 ? 1 : -1);
      }
    }
    touchStartX.current = null;
  };

  return (
    <section
      className="hero"
      style={{
        height: `${HERO_HEIGHT_PX}px`,
        background: `linear-gradient(rgba(255,255,255,0.10), rgba(0,0,0,0.20)), ${theme.ground}`,
        ["--strip" as string]: `${GROUND_STRIP_PX}px`,
        ["--cat-ground" as string]: `${CAT_GROUND_PX}px`,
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

      {/* 地面帶上緣分隔基準線（貓腳步線與固定按鈕之間保留 10px 間隙） */}
      <div className="hero-ground-line" aria-hidden="true" />

      {/* M1 靜態小狸花貓（M3 將升級為動態狀態機，錨點固定於地面帶上緣） */}
      <div className="hero-cat-slot" aria-label="小狸花貓">
        <div className="hero-cat-shadow" aria-hidden="true" />
        <img
          className="hero-cat-img"
          src={catSitWave}
          alt="小狸花貓"
          draggable={false}
        />
      </div>

      {/* 左上角月份標題與呼應集數標籤（層級高於貓，避免被貓或未來對話泡泡遮擋） */}
      <div className="hero-title">
        <div className="hero-month">{monthIndex + 1} 月</div>
        <div className="hero-theme">{theme.title}</div>
        {theme.episode_ref ? <span className="hero-ep">{theme.episode_ref}</span> : null}
      </div>

      {/* 地面帶左下：「回到今天」固定按鈕 */}
      {showTodayButton ? (
        <button type="button" className="hero-today-btn" onClick={onGoToday}>
          回到今天
        </button>
      ) : null}

      {/* 地面帶右下：靜音切換按鈕（預留 M3 貓咪叫聲開關） */}
      <button
        type="button"
        className={`hero-sound-btn${muted ? " is-muted" : ""}`}
        aria-label={muted ? "開啟貓咪叫聲" : "關閉貓咪叫聲"}
        aria-pressed={!muted}
        onClick={onToggleMute}
      >
        <SoundIcon muted={muted} />
      </button>
    </section>
  );
}
