// 12 個月主題與天氣疊加 Canvas 環境粒子引擎（M3）
// 移植自 prototype/index.html，並內建低階機掉幀自動降載保護。

import type { WeatherReactionMode } from "./catMachine";

export type ParticleKind =
  | "sparks"
  | "motes"
  | "petals"
  | "rain"
  | "droplets"
  | "sparkles"
  | "bubbles"
  | "fireflies"
  | "leaves"
  | "steam"
  | "snow";

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  rot: number;
  vr: number;
  ph: number;
  a: number;
}

/** 1–12 月專屬粒子種類對照表（對齊 docs/05 第 6 節） */
export const MONTH_FX: readonly ParticleKind[] = [
  "sparks", // 1 月：跨年煙火火星
  "motes", // 2 月：媽祖廟燈籠光暈
  "petals", // 3 月：櫻花瓣
  "rain", // 4 月：清明山林雨絲
  "droplets", // 5 月：梅雨水滴光點
  "sparkles", // 6 月：端午水花星光
  "bubbles", // 7 月：海邊氣泡浪光
  "motes", // 8 月：夜市燈籠暖光
  "fireflies", // 9 月：中秋星光螢火
  "leaves", // 10 月：秋楓落葉
  "steam", // 11 月：立冬火鍋蒸氣
  "snow", // 12 月：聖誕雪花
];

function rnd(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** Canvas 環境粒子系統（含自動掉幀降載） */
export class ParticleSystem {
  private width = 360;
  private height = 250;
  private monthIndex = new Date().getMonth();
  private wxMode: WeatherReactionMode = "default";
  private particles: Particle[] = [];
  private slowFrameStreak = 0;
  private qualityScale = 1;

  /** 更新畫布尺寸（DPR 上限 1.6 以兼顧清晰與省電） */
  resize(canvas: HTMLCanvasElement, width: number, height: number): void {
    const dpr = Math.min(1.6, window.devicePixelRatio || 1);
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    canvas.width = Math.round(this.width * dpr);
    canvas.height = Math.round(this.height * dpr);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  /** 更新月份與天氣模式並重設粒子池 */
  setContext(monthIndex: number, wxMode: WeatherReactionMode, reduceMotion: boolean): void {
    const nextMonth = ((monthIndex % 12) + 12) % 12;
    if (nextMonth === this.monthIndex && wxMode === this.wxMode && this.particles.length > 0 && !reduceMotion) {
      return;
    }
    this.monthIndex = nextMonth;
    this.wxMode = wxMode;
    this.reset(reduceMotion);
  }

  /** 取得目前作用中的粒子種類清單 */
  getActiveKinds(): ParticleKind[] {
    const kinds: ParticleKind[] = [MONTH_FX[this.monthIndex]];
    if (this.wxMode === "rain" && kinds[0] !== "rain" && kinds[0] !== "droplets") {
      kinds.push("rain");
    }
    if (this.wxMode === "snow" && kinds[0] !== "snow") {
      kinds.push("snow");
    }
    return kinds;
  }

  /** 依目前模式重新生成粒子池 */
  reset(reduceMotion: boolean): void {
    this.particles = [];
    if (reduceMotion) return;
    const kinds = this.getActiveKinds();
    kinds.forEach((kind, ki) => {
      const baseCount = ki === 0 ? 40 : 30;
      const count = Math.max(14, Math.round(baseCount * this.qualityScale));
      for (let i = 0; i < count; i++) {
        this.particles.push(this.spawn(kind, true));
      }
    });
  }

  /** 清空畫布（降低動態開啟時使用） */
  clear(ctx: CanvasRenderingContext2D): void {
    ctx.clearRect(0, 0, this.width, this.height);
  }

  private spawn(kind: ParticleKind, anyY: boolean): Particle {
    const p: Particle = {
      kind,
      x: rnd(0, this.width),
      y: anyY ? rnd(0, this.height) : -12,
      vx: 0,
      vy: 0,
      r: rnd(1.6, 3.6),
      rot: rnd(0, Math.PI * 2),
      vr: rnd(-0.02, 0.02),
      ph: rnd(0, Math.PI * 2),
      a: rnd(0.45, 0.95),
    };

    if (kind === "rain") {
      p.vy = rnd(300, 430);
      p.vx = -46;
      p.r = rnd(9, 16);
    } else if (kind === "droplets") {
      p.vy = rnd(120, 190);
      p.r = rnd(2.2, 3.8);
    } else if (kind === "snow") {
      p.vy = rnd(22, 48);
      p.r = rnd(1.6, 3.8);
    } else if (kind === "petals" || kind === "leaves") {
      p.vy = rnd(26, 52);
      p.r = rnd(3.4, 6);
    } else if (kind === "sparks") {
      p.vy = rnd(26, 70);
      p.vx = rnd(-14, 14);
      p.r = rnd(1.2, 2.6);
      if (!anyY) p.y = rnd(0, this.height * 0.55);
    } else if (kind === "motes" || kind === "bubbles" || kind === "steam") {
      p.vy = -rnd(12, 34);
      p.r = kind === "steam" ? rnd(7, 15) : rnd(1.6, 3.4);
      if (!anyY) p.y = this.height + 10;
    } else {
      // fireflies / sparkles
      p.vy = rnd(-9, 9);
      p.vx = rnd(-12, 12);
      p.r = rnd(1.4, 2.6);
    }
    return p;
  }

  /** 更新並繪製單幀環境光影與粒子 */
  stepAndDraw(ctx: CanvasRenderingContext2D, now: number, dt: number): void {
    ctx.clearRect(0, 0, this.width, this.height);

    // 掉幀自動降載保護（連續高延遲幀時減少粒子數量）
    if (dt > 0.042) {
      this.slowFrameStreak += 1;
      if (this.slowFrameStreak >= 12 && this.qualityScale > 0.5) {
        this.qualityScale = 0.5;
        const targetLen = Math.max(18, Math.floor(this.particles.length * 0.5));
        this.particles = this.particles.slice(0, targetLen);
        this.slowFrameStreak = 0;
      }
    } else {
      this.slowFrameStreak = Math.max(0, this.slowFrameStreak - 1);
    }

    // 天氣光影疊加
    if (this.wxMode === "sun") {
      const gx = this.width * 0.86;
      const gy = 26;
      const grad = ctx.createRadialGradient(gx, gy, 4, gx, gy, 190);
      grad.addColorStop(0, "rgba(255,224,130,0.55)");
      grad.addColorStop(1, "rgba(255,224,130,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(now / 26000);
      ctx.fillStyle = "rgba(255,232,160,0.16)";
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(210, -13);
        ctx.lineTo(210, 13);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (this.wxMode === "cloud") {
      ctx.fillStyle = "rgba(70,84,102,0.13)";
      for (let c = 0; c < 3; c++) {
        const cx = ((now / 90 + c * this.width * 0.45) % (this.width + 260)) - 130;
        const cy = 22 + c * 30;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 92, 20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx + 52, cy + 8, 64, 15, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const kinds = this.getActiveKinds();
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!kinds.includes(p.kind)) {
        this.particles[i] = this.spawn(kinds[0], true);
        continue;
      }

      p.ph += dt * 2;
      p.rot += p.vr * (dt * 60);
      const sway = p.kind === "snow" || p.kind === "petals" || p.kind === "leaves" ? 16 : 4;
      p.x += (p.vx + Math.sin(p.ph) * sway) * dt;
      p.y += p.vy * dt;

      if (p.y > this.height + 16 || p.y < -24 || p.x < -20 || p.x > this.width + 20) {
        this.particles[i] = this.spawn(p.kind, false);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = p.a;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.kind === "rain") {
        ctx.strokeStyle = "rgba(190,225,245,0.85)";
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(p.vx * 0.032, p.r);
        ctx.stroke();
      } else if (p.kind === "droplets") {
        ctx.fillStyle = "rgba(150,210,240,0.9)";
        ctx.beginPath();
        ctx.moveTo(0, -p.r * 1.7);
        ctx.quadraticCurveTo(p.r, p.r * 0.4, 0, p.r);
        ctx.quadraticCurveTo(-p.r, p.r * 0.4, 0, -p.r * 1.7);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(-p.r * 0.32, -p.r * 0.1, p.r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === "petals") {
        ctx.fillStyle = "rgba(255,183,201,0.92)";
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r, p.r * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === "leaves") {
        ctx.fillStyle = i % 3 ? "rgba(217,93,57,0.9)" : "rgba(233,161,59,0.9)";
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(120,50,20,0.6)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-p.r, 0);
        ctx.lineTo(p.r, 0);
        ctx.stroke();
      } else if (p.kind === "steam") {
        ctx.globalAlpha = p.a * 0.16;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === "fireflies" || p.kind === "sparkles" || p.kind === "sparks") {
        const tw = 0.55 + 0.45 * Math.sin(now / 280 + p.ph * 3);
        ctx.globalAlpha = p.a * tw;
        ctx.fillStyle = p.kind === "fireflies" ? "#ffe98a" : "#ffd166";
        ctx.shadowColor = "#ffcf5e";
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === "bubbles") {
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 1.4, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // snow / motes
        ctx.fillStyle = p.kind === "snow" ? "rgba(255,255,255,0.95)" : "rgba(255,226,160,0.9)";
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 下雨時於地面邊緣繪製漣漪水花
    if (this.wxMode === "rain") {
      ctx.strokeStyle = "rgba(205,235,250,0.65)";
      ctx.lineWidth = 1.4;
      for (let s = 0; s < 7; s++) {
        const sx = (s * 67 + ((now / 9) % 67)) % this.width;
        const sy = this.height - 8 - (s % 3) * 6;
        const sr = 2 + ((now / 60 + s * 3) % 7);
        ctx.globalAlpha = Math.max(0, 0.7 - sr * 0.09);
        ctx.beginPath();
        ctx.ellipse(sx, sy, sr * 1.7, sr * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
}
