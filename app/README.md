# 《小狸花陪你過日子》App 專案（v0.8.0）

本目錄為 **Tauri v2 + React 19 + TypeScript + SQLite + Android Kotlin** 正式應用程式專案（套件名稱 `tw.xiaolihua.calendar`，目前版本 `v0.8.0` / `versionCode 8000`）。

## 主要目錄結構

- `src/components/`
  - 四大分頁：`HeroScene` / `CalendarGrid` / `DayPanel`（日曆）、`ClockTab`（時間工具）、`NotesTab` / `NoteEditor`（記事本）、`StepsTab`（省電計步器）
  - 共用元件：`CatActor`、`WeatherCard`、`EventEditor`、`RecurrenceScopeDialog`、`SettingsSheet`、`ConfirmDialog`、`Icons`
- `src/lib/`
  - `constants.ts`：定案常數（字體倍率 `1.0 / 1.15 / 1.3`、冷天閾值 `12°C`）與預設設定
  - `db.ts`：SQLite WAL（Schema v2，`user_version` 無損遷移）與網頁預覽 `localStorage` 統一存取層（唯一寫入入口）
  - `lunar.ts`：精確 201 筆（1900–2100）農曆換算、節氣、干支與建除十二神宜忌
  - `holidays.ts`：年度假日查詢與回退推算
  - `events.ts` / `recurrence.ts` / `ics.ts`：行程管理、國曆循環展開與覆寫、`.ics` `RRULE` 互通
  - `weather.ts`：台灣 368 鄉鎮市區＋海外熱門城市＋Open-Meteo 即時預報與全球城鎮搜尋
  - `clock.ts` / `notes.ts` / `steps.ts`：鬧鐘與吃藥模板、記事核取清單、計步器距離熱量與連續達標純邏輯
  - `backup.ts`：JSON 備份 v2（相容 v1）嚴格 Schema 驗證與交易還原
  - `catMachine.ts` / `catAudio.ts` / `layout.ts`：貓咪狀態機、音效與主頁版面配置
  - `widgetBridge.ts`：Android 原生橋接（6 款桌面小工具刷新／一鍵釘選、提醒、鬧鐘、計時、計步、粗略定位、外部網址開啟、`FileProvider` 分享、`CalendarContract`）
- `src-tauri/`
  - Rust 核心、Tauri 權限設定與 `gen/android/` 原生 Kotlin 專案（含 6 個 `AppWidgetProvider`、`AlarmScheduler`、`ReminderScheduler`、`StepCounterManager`、`StepSnapshotWorker`、`proguard-rules.pro` 與 3 張新小工具專屬預覽縮圖 `widget_preview_{clock,notes,steps}.png`）
- `tests/`：12 個 Vitest 測試檔（90 項前端單元測試）
- `docs-release/`：商店文案、上架操作指南、隱私權政策（`.md` / `.html`）與視覺素材

## 常用指令

```powershell
# 安裝依賴
npm install

# 開發預覽（純網頁模式）
npm run dev

# 型別檢查與 Web 建置
npm run build

# 執行前端單元測試（Vitest）
npm test

# Android 原生單元測試與 Kotlin 編譯（注意需指定 Universal flavor）
Push-Location src-tauri/gen/android
.\gradlew.bat :app:testUniversalDebugUnitTest :app:compileUniversalDebugKotlin
Pop-Location

# 雙架構正式簽章建置（arm64-v8a + armeabi-v7a，需備妥 keystore.properties）
$env:JAVA_HOME = "C:\Users\USER\AppData\Local\Programs\TemurinJDK17"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
$env:ANDROID_HOME = "C:\Users\USER\AppData\Local\Android\Sdk"
$env:NDK_HOME = "C:\Users\USER\AppData\Local\Android\Sdk\ndk\27.2.12479018"
npx tauri android build --apk --aab --target aarch64 armv7
```

## 建置與上架檢查備忘

- AGP 9 / R8 Full Mode 啟用下，請勿移除 `proguard-rules.pro` 內的 Room／WorkManager／Startup／Lifecycle 與 `tw.xiaolihua.calendar.widget.**` 保留規則；每次重包 Release 後建議以 `dexdump.exe` 確認 `WorkDatabase_Impl.<init>()V` 存在，並執行 `apksigner verify` 與 `zipalign -c -P 16 -v 4`（16KB 頁面對齊檢查）。
- 完整簽章金鑰備份與 Play Console 送審步驟請參考 [`docs-release/Play-Console-上架操作指南.md`](docs-release/Play-Console-上架操作指南.md)。
