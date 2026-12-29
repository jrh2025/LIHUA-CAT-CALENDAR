# 《小狸花陪你過日子》App（M1 骨架）

本目錄為 Tauri v2 + React 19 + TypeScript 正式應用程式專案。原有開發資料包（`docs/`、`assets/`、`data/`、`prototype/`）維持於專案根目錄未更動。

## M1 關鍵校準與調整紀錄

1. **統一名稱**：`APP_NAME = "小狸花陪你過日子"`（`index.html`、`tauri.conf.json`、`AppBar`、Android 名稱一致）。
2. **字體三段倍率對齊規格書**：定案為 `1.0 / 1.15 / 1.3`（對齊 `docs/01`，取代原型 `1 / 1.16 / 1.32`）。
3. **冷天閾值對齊規格書**：於 `src/lib/constants.ts` 預設定案 `COLD_TEMP_THRESHOLD_C = 12`（對齊 `docs/04`，取代原型 `14`），供 M4 天氣模組引用。
4. **地面帶基準線對齊定版**：主題區高 `308px`、地面帶 `58px`、貓腳步線離底 `60px`，固定按鈕離底 `8px`（頂緣 `50px`），左上標題層級高於貓。
5. **修正原型 `LUNAR_INFO` 2074–2100 錯位蟲**：原型共 287 筆且從 index 174（2074 年）起重複 1945 年後編碼；`src/lib/lunar.ts` 已改為精確 **201 筆（1900–2100）**，並保留 `SOLAR_TERM_OVERRIDES` 節氣校正插槽。超界日期回傳 `null`，不 crash。
6. **離線與 CSP 友善**：移除 Google Fonts 外部 CDN 連結，使用系統繁體中文字體堆疊；`tauri.conf.json` 已啟用 CSP 並僅放行 `https://api.open-meteo.com`。

## 目錄結構

- `src/lib/constants.ts`：定案常數與預設設定
- `src/lib/lunar.ts`：農曆（1900–2100）、壽星節氣＋校正表、干支與建除十二神宜忌
- `src/lib/holidays.ts`：年度 JSON 假日查詢與非內建年份回退推算
- `src/lib/db.ts`：SQLite（Tauri，WAL 模式＋`user_version` 遷移）與網頁預覽 `localStorage` 統一存取層
- `src/components/`：`HeroScene`、`CalendarGrid`、`DayPanel`、`SettingsSheet`、`Icons`
- `src-tauri/`：Tauri v2 Rust 核心、權限能力檔與 Android 專案
- `tests/`：農曆、節氣、宜忌與假日單元測試（Vitest）

## 常用指令

```powershell
# 安裝依賴
npm install

# 開發預覽（純網頁模式）
npm run dev

# 型別檢查與 Web 建置
npm run build

# 執行單元測試
npm test

# Android 建置前需設定 JDK 17 與 NDK 27
$env:JAVA_HOME = "C:\Users\USER\AppData\Local\Programs\TemurinJDK17"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
$env:ANDROID_HOME = "C:\Users\USER\AppData\Local\Android\Sdk"
$env:NDK_HOME = "C:\Users\USER\AppData\Local\Android\Sdk\ndk\27.2.12479018"

npx tauri android build --debug --target aarch64
```
