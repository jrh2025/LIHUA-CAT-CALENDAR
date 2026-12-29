// 活生生的小狸花貓元件（單一 requestAnimationFrame 驅動狀態機＋環境粒子畫布）

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { bellSound, isAudioUnlocked, meowSound, unlockAudio } from "../lib/catAudio";
import {
  POSE_FOR_STATE,
  POSES,
  boundsFor,
  clampTo,
  computeBubblePosition,
  easeInOut,
  pickNextState,
  poseWidth,
  rollLift,
  safeXFor,
  type CatStateName,
  type HeroRect,
  type PoseName,
  type WeatherReactionMode,
} from "../lib/catMachine";
import { CAT_GROUND_PX } from "../lib/constants";
import type { ParticleSystem } from "../lib/particles";

/** 外部觸發的貓咪互動訊號（翻月追光點、完成蓋印、解除靜音、天氣反應） */
export interface CatActionSignal {
  seq: number;
  type: "month-shift" | "event-done" | "unmute" | "weather-react";
  dir?: 1 | -1;
  bubbleText?: string;
  reactState?: CatStateName;
}

interface CatActorProps {
  heroRef: RefObject<HTMLElement | null>;
  titleRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  particleSystem: ParticleSystem;
  monthIndex: number;
  wxMode: WeatherReactionMode;
  isCold: boolean;
  muted: boolean;
  reduceMotion: boolean;
  lastSwipeAtRef: RefObject<number>;
  actionSignal: CatActionSignal | null;
}

interface RuntimeCat {
  x: number;
  y: number;
  dir: 1 | -1;
  state: CatStateName;
  t0: number;
  dur: number;
  fromX: number;
  toX: number;
  pose: PoseName;
  frameAt: number;
  squashUntil: number;
  walkTarget: number | null;
  blinkAt: number;
  blinkUntil: number;
  lastMeow: number;
  forced: CatStateName | null;
}

const TAP_LINES = ["喵～", "喵嗚！", "喵喵，陪你過日子"] as const;

function rnd(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** 偵測系統 prefers-reduced-motion 偏好 */
function usePrefersReducedMotion(): boolean {
  const [prefers, setPrefers] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (ev: MediaQueryListEvent) => setPrefers(ev.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return prefers;
}

export function CatActor({
  heroRef,
  titleRef,
  canvasRef,
  particleSystem,
  monthIndex,
  wxMode,
  isCold,
  muted,
  reduceMotion,
  lastSwipeAtRef,
  actionSignal,
}: CatActorProps) {
  const systemReduced = usePrefersReducedMotion();
  const isReduced = reduceMotion || systemReduced;

  const actorRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<HTMLDivElement>(null);
  const poseRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const lidLRef = useRef<HTMLSpanElement>(null);
  const lidRRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);

  const bubbleTimerRef = useRef<number | null>(null);
  const lastSignalSeqRef = useRef<number>(0);

  // 最新 props 存入 ref 避免重啟 rAF 迴圈
  const propsRef = useRef({ muted, isReduced, wxMode, isCold, monthIndex });
  propsRef.current = { muted, isReduced, wxMode, isCold, monthIndex };

  const catRef = useRef<RuntimeCat>({
    x: 160,
    y: 0,
    dir: -1,
    state: "walk",
    t0: 0,
    dur: 2000,
    fromX: 160,
    toX: 60,
    pose: "walk1",
    frameAt: 0,
    squashUntil: 0,
    walkTarget: null,
    blinkAt: 2600,
    blinkUntil: 0,
    lastMeow: 0,
    forced: null,
  });

  // 預載所有 7 張姿勢圖避免切換閃爍
  useEffect(() => {
    (Object.keys(POSES) as PoseName[]).forEach((name) => {
      const img = new Image();
      img.src = POSES[name].src;
    });
  }, []);

  const getHeroSize = useCallback(() => {
    const hero = heroRef.current;
    return {
      w: hero?.clientWidth || 360,
      h: hero?.clientHeight || 308,
    };
  }, [heroRef]);

  const getTitleRightPx = useCallback(() => {
    const title = titleRef.current;
    const hero = heroRef.current;
    if (!title || !hero) return 0;
    const hr = hero.getBoundingClientRect();
    const tr = title.getBoundingClientRect();
    return tr.right - hr.left;
  }, [heroRef, titleRef]);

  /** 計算對話泡泡位置並自動避讓左上標題與右上天氣標籤 */
  const placeBubble = useCallback(() => {
    const bubble = bubbleRef.current;
    const actor = actorRef.current;
    const hero = heroRef.current;
    if (!bubble || !actor || !hero || !bubble.classList.contains("is-show")) return;

    const cat = catRef.current;
    const { w: heroW, h: heroH } = getHeroSize();
    const actorW = actor.offsetWidth || poseWidth(cat.pose, heroW);
    const actorH = actor.offsetHeight || actorW * POSES[cat.pose].ar;
    const hr = hero.getBoundingClientRect();

    const obstacles: HeroRect[] = [];
    const obsEls = [titleRef.current, hero.querySelector<HTMLElement>("[data-bubble-obstacle]")];
    for (const el of obsEls) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        obstacles.push({
          left: r.left - hr.left,
          top: r.top - hr.top,
          right: r.right - hr.left,
          bottom: r.bottom - hr.top,
        });
      }
    }

    const pos = computeBubblePosition({
      heroWidth: heroW,
      heroHeight: heroH,
      groundPx: CAT_GROUND_PX,
      catX: cat.x,
      catY: cat.y,
      actorWidth: actorW,
      actorHeight: actorH,
      bubbleWidth: bubble.offsetWidth || 110,
      bubbleHeight: bubble.offsetHeight || 28,
      obstacles,
    });

    bubble.style.left = `${pos.left}px`;
    bubble.style.top = `${pos.top}px`;
  }, [getHeroSize, heroRef, titleRef]);

  const showBubble = useCallback(
    (text: string, duration = 1900) => {
      const bubble = bubbleRef.current;
      if (!bubble) return;
      bubble.textContent = text;
      bubble.classList.add("is-show");
      placeBubble();
      if (bubbleTimerRef.current !== null) {
        window.clearTimeout(bubbleTimerRef.current);
      }
      bubbleTimerRef.current = window.setTimeout(() => {
        bubble.classList.remove("is-show");
        bubbleTimerRef.current = null;
      }, duration);
    },
    [placeBubble]
  );

  const spawnHearts = useCallback(
    (count = 2) => {
      if (propsRef.current.isReduced) return;
      const hero = heroRef.current;
      const actor = actorRef.current;
      if (!hero || !actor) return;
      const cat = catRef.current;
      const aw = actor.offsetWidth || 100;
      const ah = actor.offsetHeight || 120;

      for (let i = 0; i < count; i++) {
        const span = document.createElement("span");
        span.className = "cat-heart-float";
        span.textContent = "♥";
        span.style.left = `${cat.x + aw * rnd(0.45, 0.8)}px`;
        span.style.bottom = `${CAT_GROUND_PX + ah * rnd(0.55, 0.8)}px`;
        span.style.animationDelay = `${i * 0.22}s`;
        hero.appendChild(span);
        window.setTimeout(() => span.remove(), 2100);
      }
    },
    [heroRef]
  );

  const setPose = useCallback(
    (name: PoseName) => {
      const cat = catRef.current;
      const actor = actorRef.current;
      const img = imgRef.current;
      if (!actor || !img) return;
      const { w: heroW } = getHeroSize();
      const targetWidth = Math.round(poseWidth(name, heroW));
      actor.style.width = `${targetWidth}px`;

      if (cat.pose !== name || img.dataset.pose !== name) {
        cat.pose = name;
        img.dataset.pose = name;
        img.src = POSES[name].src;
      }

      const lids = POSES[name].lids;
      [lidLRef.current, lidRRef.current].forEach((elm, idx) => {
        if (!elm) return;
        if (lids && lids[idx]) {
          elm.style.display = "block";
          elm.style.left = `${lids[idx].l}%`;
          elm.style.top = `${lids[idx].t}%`;
          elm.style.width = `${lids[idx].w}%`;
          elm.style.height = `${lids[idx].h}%`;
        } else {
          elm.style.display = "none";
        }
      });

      actor.classList.toggle("is-rainy", propsRef.current.wxMode === "rain" && name === "sit");
    },
    [getHeroSize]
  );

  const startState = useCallback(
    (state: CatStateName, now: number) => {
      const cat = catRef.current;
      const { w: heroW } = getHeroSize();
      const { wxMode: mode, isCold: cold } = propsRef.current;
      const titleRight = getTitleRightPx();

      // 停靠動作（坐／吃／伸懶腰／翻滾）先走至安全位置再執行
      const poseFor = POSE_FOR_STATE[state];
      if (poseFor) {
        const sx = safeXFor(poseFor, state, cat.x, heroW, mode, titleRight);
        if (Math.abs(sx - cat.x) > 28) {
          cat.forced = state;
          cat.walkTarget = sx;
          startState("walk", now);
          return;
        }
        cat.x = sx;
      }

      cat.state = state;
      cat.t0 = now;
      cat.fromX = cat.x;

      if (state === "walk") {
        setPose("walk1");
        const b = boundsFor("walk1", "walk", heroW, mode);
        if (cat.walkTarget !== null) {
          cat.toX = clampTo(cat.walkTarget, b);
          cat.walkTarget = null;
        } else {
          cat.toX = clampTo(rnd(b[0], b[1]), b);
          if (Math.abs(cat.toX - cat.x) < 64) {
            const mid = (b[0] + b[1]) / 2;
            cat.toX = clampTo(cat.x + (cat.x < mid ? rnd(80, 150) : -rnd(80, 150)), b);
          }
        }
        cat.dir = cat.toX >= cat.x ? 1 : -1;
        cat.dur = Math.max(320, (Math.abs(cat.toX - cat.x) / rnd(52, 74)) * 1000);
      } else if (state === "sit") {
        setPose("sit");
        cat.dur = rnd(2600, 4600);
        if (Math.random() < 0.28) {
          showBubble(mode === "rain" ? "傘下最安心喵" : "陪你看月曆～", 1700);
        }
      } else if (state === "eat") {
        setPose("eat");
        const range = heroW - poseWidth("eat", heroW);
        cat.dir = cat.x > range * 0.55 ? -1 : 1;
        cat.dur = rnd(3400, 4800);
        showBubble("嚼嚼嚼…小魚乾真香", 2100);
        spawnHearts(2);
      } else if (state === "stretch") {
        setPose("stretch");
        cat.dur = rnd(2300, 3200);
        if (mode === "sun") showBubble("曬太陽，伸個懶腰～", 2000);
      } else if (state === "jump") {
        setPose("jump");
        cat.toX = safeXFor("jump", "jump", cat.x + rnd(-110, 110), heroW, mode, titleRight);
        cat.dir = cat.toX >= cat.x ? 1 : -1;
        cat.dur = 780;
      } else if (state === "roll") {
        setPose("roll");
        cat.toX = safeXFor("roll", "roll", cat.x + rnd(-76, 76), heroW, mode, titleRight);
        cat.dir = cat.toX >= cat.x ? 1 : -1;
        cat.dur = 1150;
        showBubble("翻滾翻滾～", 1500);
      } else if (state === "curl") {
        setPose("roll");
        cat.dur = rnd(3800, 5400);
        showBubble(cold ? "好冷，縮成一團…" : "呼嚕呼嚕…", 2200);
      } else if (state === "meowJump") {
        setPose("jump");
        cat.toX = safeXFor("jump", "meowJump", cat.x, heroW, mode, titleRight);
        cat.dir = cat.toX >= cat.x ? 1 : -1;
        cat.dur = 620;
      }
    },
    [getHeroSize, getTitleRightPx, setPose, showBubble, spawnHearts]
  );

  // 月份／天氣／降低動態變更時同步粒子引擎與靜止姿勢
  useEffect(() => {
    const hero = heroRef.current;
    const canvas = canvasRef.current;
    if (hero && canvas) {
      particleSystem.resize(canvas, hero.clientWidth || 360, canvas.clientHeight || 250);
      particleSystem.setContext(monthIndex, wxMode, isReduced);
      const ctx = canvas.getContext("2d");
      if (ctx && isReduced) {
        particleSystem.clear(ctx);
      }
    }

    // 天氣模式切換時立即同步雨傘顯示狀態（如由雨天切為離線或晴天）
    actorRef.current?.classList.toggle(
      "is-rainy",
      wxMode === "rain" && catRef.current.pose === "sit"
    );

    if (isReduced) {
      setPose("sit");
      const { w: heroW } = getHeroSize();
      const b = boundsFor("sit", "sit", heroW, wxMode);
      const cat = catRef.current;
      cat.x = clampTo(heroW * 0.56, b);
      cat.y = 0;
      if (actorRef.current) {
        actorRef.current.style.transform = `translate(${cat.x}px, 0px)`;
      }
      if (flipRef.current) flipRef.current.style.transform = "scaleX(-1)";
      if (poseRef.current) {
        poseRef.current.classList.remove("is-blink");
        poseRef.current.style.transformOrigin = "50% 92%";
        poseRef.current.style.transform = "rotate(0deg) scale(1, 1)";
      }
      if (shadowRef.current) {
        shadowRef.current.style.opacity = "1";
        shadowRef.current.style.transform = "translateY(0px) scale(1)";
      }
    }
  }, [canvasRef, getHeroSize, heroRef, isReduced, monthIndex, particleSystem, setPose, wxMode]);

  // 處理外部互動訊號（翻月追光點、完成蓋印、解除靜音）
  useEffect(() => {
    if (!actionSignal || actionSignal.seq === lastSignalSeqRef.current) return;
    lastSignalSeqRef.current = actionSignal.seq;
    const now = performance.now();

    if (actionSignal.type === "month-shift") {
      if (!propsRef.current.muted) bellSound(false);
      if (!propsRef.current.isReduced) {
        const { w: heroW } = getHeroSize();
        const b = boundsFor("walk1", "walk", heroW, propsRef.current.wxMode);
        const dir = actionSignal.dir ?? 1;
        catRef.current.forced = null;
        catRef.current.walkTarget = dir > 0 ? b[1] : b[0];
        startState("walk", now);
      }
    } else if (actionSignal.type === "event-done") {
      if (!propsRef.current.muted) bellSound(false);
      showBubble("完成！蓋個肉球印章～", 1900);
      spawnHearts(2);
      if (!propsRef.current.isReduced) {
        catRef.current.forced = null;
        startState("meowJump", now);
      }
    } else if (actionSignal.type === "unmute") {
      unlockAudio();
      meowSound(1.05, false);
      showBubble("喵～", 1300);
    } else if (actionSignal.type === "weather-react") {
      if (actionSignal.bubbleText) {
        showBubble(actionSignal.bubbleText, 2300);
      }
      if (!propsRef.current.isReduced && actionSignal.reactState) {
        const currentState = catRef.current.state;
        if (currentState !== "jump" && currentState !== "roll" && currentState !== "meowJump") {
          catRef.current.forced = null;
          startState(actionSignal.reactState, now);
        } else {
          catRef.current.forced = actionSignal.reactState;
        }
      }
    }
  }, [actionSignal, getHeroSize, showBubble, spawnHearts, startState]);

  // 主動畫迴圈（離屏與切背景自動暫停省電）
  useEffect(() => {
    const hero = heroRef.current;
    const canvas = canvasRef.current;
    if (!hero || !canvas) return;

    const ctx = canvas.getContext("2d");
    let running = !document.hidden;
    let rafId = 0;
    let lastNow = performance.now();

    // 初始化尺寸與貓咪起始位置
    particleSystem.resize(canvas, hero.clientWidth || 360, canvas.clientHeight || 250);
    particleSystem.setContext(propsRef.current.monthIndex, propsRef.current.wxMode, propsRef.current.isReduced);

    const cat = catRef.current;
    if (propsRef.current.isReduced) {
      setPose("sit");
      const b = boundsFor("sit", "sit", hero.clientWidth || 360, propsRef.current.wxMode);
      cat.x = clampTo((hero.clientWidth || 360) * 0.56, b);
      cat.y = 0;
      if (actorRef.current) actorRef.current.style.transform = `translate(${cat.x}px, 0px)`;
      if (flipRef.current) flipRef.current.style.transform = "scaleX(-1)";
    } else {
      setPose("walk1");
      const b = boundsFor("walk1", "walk", hero.clientWidth || 360, propsRef.current.wxMode);
      cat.x = clampTo((hero.clientWidth || 360) * 0.52, b);
      cat.fromX = cat.x;
      startState("walk", lastNow);
    }

    const updateCatFrame = (now: number) => {
      const c = catRef.current;
      const actor = actorRef.current;
      const flip = flipRef.current;
      const poseBox = poseRef.current;
      const shadow = shadowRef.current;
      if (!actor || !flip || !poseBox || !shadow) return;

      const t = Math.min(1, (now - c.t0) / c.dur);
      let rot = 0;
      let sx = 1;
      let sy = 1;
      let y = 0;

      if (c.state === "walk") {
        c.x = c.fromX + (c.toX - c.fromX) * t;
        y = -Math.abs(Math.sin(now / 105)) * 3.4;
        rot = Math.sin(now / 105) * 1.6 * c.dir;
        if (now - c.frameAt > 175) {
          c.frameAt = now;
          setPose(c.pose === "walk1" ? "walk2" : "walk1");
        }
      } else if (c.state === "sit") {
        rot = Math.sin(now / 620) * 2.1;
        sy = 1 + Math.sin(now / 900) * 0.012;
      } else if (c.state === "eat") {
        rot = Math.sin(now / 240) * 2.6;
        y = Math.abs(Math.sin(now / 240)) * 1.6;
      } else if (c.state === "stretch") {
        const wave = Math.sin(Math.min(1, t * 1.15) * Math.PI);
        sx = 1 + wave * 0.07;
        rot = -wave * 2;
      } else if (c.state === "jump" || c.state === "meowJump") {
        c.x = c.fromX + (c.toX - c.fromX) * easeInOut(t);
        y = -Math.sin(t * Math.PI) * (c.state === "jump" ? 62 : 42);
        rot = c.dir * (t < 0.5 ? -9 : 9) * Math.sin(t * Math.PI);
        sx = 1 + Math.sin(t * Math.PI) * 0.04;
      } else if (c.state === "roll") {
        const e = easeInOut(t);
        c.x = c.fromX + (c.toX - c.fromX) * e;
        rot = c.dir * e * 360;
        y = -rollLift(e, hero.clientWidth || 360);
      } else if (c.state === "curl") {
        rot = -7;
        sx = 0.84;
        sy = 0.84 + Math.sin(now / 1100) * 0.02;
      }

      if (now < c.squashUntil) {
        const sq = (c.squashUntil - now) / 170;
        sy *= 1 - 0.13 * sq;
        sx *= 1 + 0.1 * sq;
      }

      c.y = y;
      actor.style.transform = `translate(${c.x}px, ${y}px)`;
      flip.style.transform = `scaleX(${c.dir})`;
      poseBox.style.transformOrigin = c.state === "roll" ? "50% 50%" : "50% 92%";
      poseBox.style.transform = `rotate(${rot}deg) scale(${sx}, ${sy})`;

      const air = Math.min(1, Math.abs(y) / 62);
      shadow.style.opacity = String(1 - air * 0.55);
      shadow.style.transform = `translateY(${-y}px) scale(${1 - air * 0.35})`;

      // 隨機眨眼
      if (now > c.blinkAt) {
        c.blinkUntil = now + 150;
        c.blinkAt = now + rnd(2400, 5200);
      }
      poseBox.classList.toggle("is-blink", now < c.blinkUntil);

      placeBubble();

      if (t >= 1) {
        if (c.state === "jump" || c.state === "meowJump" || c.state === "roll") {
          c.squashUntil = now + 170;
          if (isAudioUnlocked() && !propsRef.current.muted && Math.random() < 0.6) {
            bellSound(false);
          }
        }

        if (c.forced) {
          const forcedState = c.forced;
          c.forced = null;
          startState(forcedState, now);
        } else {
          const next = pickNextState(c.state, propsRef.current.wxMode, propsRef.current.isCold);
          // 偶爾自動喵（僅在音訊已解鎖且未靜音時）
          if (
            isAudioUnlocked() &&
            !propsRef.current.muted &&
            now - c.lastMeow > 20000 &&
            Math.random() < 0.16
          ) {
            c.lastMeow = now;
            meowSound(rnd(0.92, 1.12), false);
            showBubble("喵～", 1500);
          }
          startState(next, now);
        }
      }
    };

    const tick = (now: number) => {
      if (running && !propsRef.current.isReduced) {
        const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
        updateCatFrame(now);
        if (ctx) {
          particleSystem.stepAndDraw(ctx, now, dt);
        }
      }
      lastNow = now;
      if (running && !propsRef.current.isReduced) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const resumeLoop = () => {
      if (rafId || propsRef.current.isReduced || !running) return;
      lastNow = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const pauseLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    let io: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          const visible = entries[0]?.isIntersecting ?? true;
          running = visible && !document.hidden;
          if (running) resumeLoop();
          else pauseLoop();
        },
        { threshold: 0.05 }
      );
      io.observe(hero);
    }

    const onVisibility = () => {
      running = !document.hidden;
      if (running) resumeLoop();
      else pauseLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);

    let ro: ResizeObserver | null = null;
    if ("ResizeObserver" in window) {
      ro = new ResizeObserver(() => {
        const hw = hero.clientWidth || 360;
        const ch = canvas.clientHeight || 250;
        particleSystem.resize(canvas, hw, ch);
        const c = catRef.current;
        if (actorRef.current) {
          actorRef.current.style.width = `${Math.round(poseWidth(c.pose, hw))}px`;
        }
        const b = boundsFor(c.pose, c.state, hw, propsRef.current.wxMode);
        c.x = POSE_FOR_STATE[c.state]
          ? safeXFor(c.pose, c.state, c.x, hw, propsRef.current.wxMode, getTitleRightPx())
          : clampTo(c.x, b);
        c.fromX = clampTo(c.fromX, b);
        c.toX = clampTo(c.toX, b);
        if (actorRef.current) {
          actorRef.current.style.transform = `translate(${c.x}px, ${c.y}px)`;
        }
        placeBubble();
      });
      ro.observe(hero);
    }

    if (!propsRef.current.isReduced) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      pauseLoop();
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [canvasRef, getTitleRightPx, heroRef, isReduced, particleSystem, placeBubble, setPose, showBubble, startState]);

  useEffect(() => {
    return () => {
      if (bubbleTimerRef.current !== null) {
        window.clearTimeout(bubbleTimerRef.current);
      }
    };
  }, []);

  // 點貓：喵一聲＋跳躍＋愛心（避開滑動翻月 350ms 內誤觸）
  const handleTapCat = useCallback(() => {
    if (Date.now() - (lastSwipeAtRef.current ?? 0) < 350) return;
    unlockAudio();
    catRef.current.lastMeow = performance.now();
    meowSound(rnd(0.95, 1.18), propsRef.current.muted);
    const line = TAP_LINES[Math.floor(Math.random() * TAP_LINES.length)];
    showBubble(line, 1800);
    spawnHearts(3);
    if (!propsRef.current.isReduced) {
      catRef.current.forced = null;
      startState("meowJump", performance.now());
    }
  }, [lastSwipeAtRef, showBubble, spawnHearts, startState]);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleTapCat();
    }
  };

  return (
    <div
      ref={actorRef}
      className="cat-actor"
      style={{ bottom: `${CAT_GROUND_PX}px` }}
      role="button"
      tabIndex={0}
      aria-label="小狸花貓，點牠會喵一聲"
      onClick={handleTapCat}
      onKeyDown={handleKeyDown}
    >
      <div ref={shadowRef} className="cat-shadow" aria-hidden="true" />
      <div ref={flipRef} className="cat-flip">
        <div ref={poseRef} className="cat-pose">
          <img
            ref={imgRef}
            className="cat-img"
            src={POSES.sit.src}
            data-pose="sit"
            alt=""
            aria-hidden="true"
            draggable={false}
          />
          <span ref={lidLRef} className="cat-lid" aria-hidden="true" />
          <span ref={lidRRef} className="cat-lid" aria-hidden="true" />
          {/* 雨天坐姿小綠傘（預留供 M4 天氣連動） */}
          <svg className="cat-umbrella" viewBox="0 0 120 92" aria-hidden="true">
            <path
              d="M6 52 Q60 -14 114 52 Q96 40 82 52 Q68 40 60 52 Q48 40 36 52 Q22 40 6 52z"
              fill="#3f9d63"
            />
            <path d="M6 52 Q60 -14 114 52" fill="none" stroke="#2c7046" strokeWidth="3" />
            <path
              d="M60 8 Q44 30 38 50 M60 8 Q76 30 82 50"
              stroke="#2c7046"
              strokeWidth="2.4"
              fill="none"
              opacity="0.7"
            />
            <path
              d="M60 50 v30 a7 7 0 0 1-14 0"
              fill="none"
              stroke="#7a4a21"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>
      <div ref={bubbleRef} className="cat-bubble" aria-live="polite" />
    </div>
  );
}
