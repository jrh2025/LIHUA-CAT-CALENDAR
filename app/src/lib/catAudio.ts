// 小狸花貓 WebAudio 合成音效模組（喵聲與金鈴鐺，零外部版權風險）
// 參數對齊 docs/05-貓動畫與美術.md 第 4 節與原型實測版本

let audioCtx: AudioContext | null = null;
let audioUnlocked = false;

/** 取得或建立 AudioContext */
function getOrCreateContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      audioCtx = new AC();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

/** 查詢音訊是否已由使用者手勢解鎖 */
export function isAudioUnlocked(): boolean {
  return audioUnlocked;
}

/** 於使用者手勢時解鎖 WebAudio 音訊（未解鎖前絕不自動發聲） */
export function unlockAudio(): void {
  const ctx = getOrCreateContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {
      // 部分環境禁止背景 resume，靜默忽略
    });
  }
  audioUnlocked = true;
}

/**
 * 播放合成喵聲
 * @param pitch 音高倍率（建議隨機 0.92–1.18 避免單調）
 * @param muted 是否處於靜音狀態
 */
export function meowSound(pitch = 1, muted = false): void {
  if (muted) return;
  const ctx = getOrCreateContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  audioUnlocked = true;

  const t = ctx.currentTime;
  const p = Math.max(0.7, Math.min(1.4, pitch));

  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const g2 = ctx.createGain();

  osc.type = "sawtooth";
  osc2.type = "sine";

  // 主音頻率包絡：590 -> 920 -> 520 Hz
  osc.frequency.setValueAtTime(590 * p, t);
  osc.frequency.exponentialRampToValueAtTime(920 * p, t + 0.11);
  osc.frequency.setValueAtTime(920 * p, t + 0.2);
  osc.frequency.exponentialRampToValueAtTime(520 * p, t + 0.46);

  // 倍音（2x）增加可愛圓潤度
  osc2.frequency.setValueAtTime(1180 * p, t);
  osc2.frequency.exponentialRampToValueAtTime(1840 * p, t + 0.11);
  osc2.frequency.exponentialRampToValueAtTime(1040 * p, t + 0.46);

  // 26 Hz LFO 顫音
  lfo.frequency.value = 26;
  lfoGain.gain.setValueAtTime(0, t);
  lfoGain.gain.linearRampToValueAtTime(16 * p, t + 0.18);
  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);

  // 共振帶通濾波器模擬貓喉音色
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1050 * p, t);
  filter.frequency.exponentialRampToValueAtTime(1500 * p, t + 0.14);
  filter.frequency.exponentialRampToValueAtTime(820 * p, t + 0.46);
  filter.Q.value = 1.6;

  // 音量包絡峰值 0.16
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.16, t + 0.05);
  gain.gain.setValueAtTime(0.16, t + 0.26);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);

  g2.gain.value = 0.35;
  osc.connect(filter);
  osc2.connect(g2);
  g2.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(t);
  osc2.start(t);
  lfo.start(t);
  osc.stop(t + 0.55);
  osc2.stop(t + 0.55);
  lfo.stop(t + 0.55);
}

/** 播放清脆金鈴鐺聲（翻月、跳躍落地、完成蓋印） */
export function bellSound(muted = false): void {
  if (muted || !audioUnlocked) return;
  const ctx = getOrCreateContext();
  if (!ctx || ctx.state === "suspended") return;

  const t = ctx.currentTime;
  [2093, 2637].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(idx === 0 ? 0.045 : 0.018, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.42);
  });
}
