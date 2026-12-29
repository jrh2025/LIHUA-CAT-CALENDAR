// 天氣圖示 SVG 元件（移植自 prototype/index.html wxIcon）

import type { WeatherIconKind } from "../lib/weather";

export function WeatherIcon({ kind, className }: { kind: WeatherIconKind; className?: string }) {
  const cloud = (
    <path
      d="M7 18a4.5 4.5 0 1 1 .8-8.9A5.5 5.5 0 0 1 18.4 11 3.8 3.8 0 0 1 17.5 18z"
      fill="#b9c9d6"
    />
  );

  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      {kind === "sun" ? (
        <>
          <circle cx="12" cy="12" r="5" fill="#f6b73c" />
          <g stroke="#f6b73c" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M19.4 4.6l-2.1 2.1M6.7 17.3l-2.1 2.1" />
          </g>
        </>
      ) : null}

      {kind === "partly" ? (
        <>
          <circle cx="9" cy="9" r="4" fill="#f6b73c" />
          <g stroke="#f6b73c" strokeWidth="2" strokeLinecap="round">
            <path d="M9 1.5v2.4M9 14v2.4M1.5 9h2.4M14 9h2.4M3.7 3.7l1.7 1.7M12.6 12.6l1.7 1.7M14.3 3.7l-1.7 1.7M5.4 12.6l-1.7 1.7" />
          </g>
          <path
            d="M10 20a4 4 0 1 1 .7-7.9A5 5 0 0 1 20.2 14 3.4 3.4 0 0 1 19.4 20z"
            fill="#c3d2de"
          />
        </>
      ) : null}

      {kind === "cloud" ? cloud : null}

      {kind === "fog" ? (
        <>
          {cloud}
          <g stroke="#93a9ba" strokeWidth="2" strokeLinecap="round">
            <path d="M6 20.5h12M8.5 23h7" />
          </g>
        </>
      ) : null}

      {kind === "drizzle" ? (
        <>
          {cloud}
          <g fill="#4a90c2">
            <circle cx="8" cy="20.5" r="1.3" />
            <circle cx="12.5" cy="22" r="1.3" />
            <circle cx="17" cy="20.5" r="1.3" />
          </g>
        </>
      ) : null}

      {kind === "rain" ? (
        <>
          {cloud}
          <g stroke="#4a90c2" strokeWidth="2.2" strokeLinecap="round">
            <path d="M8 19.5l-1.4 3M13 19.5l-1.4 3M18 19.5l-1.4 3" />
          </g>
        </>
      ) : null}

      {kind === "snow" ? (
        <>
          {cloud}
          <g fill="#7fb6d9">
            <circle cx="8" cy="20.5" r="1.5" />
            <circle cx="13" cy="22.2" r="1.5" />
            <circle cx="18" cy="20.5" r="1.5" />
          </g>
        </>
      ) : null}

      {kind === "thunder" ? (
        <>
          {cloud}
          <path d="M13 17l-3.4 4.6h2.6L10.6 26l4.6-5.4h-2.7l2-3.6z" fill="#f6b73c" transform="translate(0,-3)" />
        </>
      ) : null}
    </svg>
  );
}
