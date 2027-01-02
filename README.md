# 《小狸花陪你過日子》（Lihua Cat Calendar）

![版本](https://img.shields.io/badge/version-v0.8.0-18665B)
![套件名稱](https://img.shields.io/badge/package-tw.xiaolihua.calendar-C8432B)
![狀態](https://img.shields.io/badge/Google%20Play-封閉測試審查中-6B553F)

由灰虎斑小狸花貓陪你把每一天過得溫暖又有條理。專為台灣日常設計的角色陪伴生活月曆，主打**長輩友善大字體、免帳號、無廣告、離線優先**，資料完全保存在您的手機本機。

- **應用程式名稱**：小狸花陪你過日子（`tw.xiaolihua.calendar`）
- **目前版本**：`v0.8.0`（`versionCode 8000`）
- **角色合作**：[小狸花貓 Tabby](https://www.facebook.com/share/1FGfMrHHH8/)
- **線上隱私權政策**：https://jrh2025.github.io/LIHUA-CAT-CALENDAR/privacy-policy.html
- **聯絡信箱**：`jrh2005@gmail.com`

---

## 核心功能總覽（v0.8.0）

底部固定四大分頁導覽：**日曆／時間／記事／計步**，操作直覺好找。

### 1. 日曆與台灣在地曆法
- 支援 **1900–2100 年農曆換算**（含閏月標記）、二十四節氣、台灣國定假日／補假補班與常見民俗日。
- 當日面板內建干支日與建除十二神宜忌（**僅供民俗參考**，可於設定隨時開關）。
- **長輩友善三段字體縮放**：標準 `1.0×`／大 `1.15×`／特大 `1.3×`，針對 320px 小螢幕最佳化。
- 支援**橫式雙欄桌曆版面**與主頁區塊自訂排序／顯示隱藏。

### 2. 行程管理、國曆循環與本機提醒
- 支援行程新增、**明顯「編輯」按鈕**、分類色點、完成蓋肉球印章動畫與刪除確認。
- 支援**國曆每日／每週／每月／每年循環行程**，含單日完成打勾、僅當天／這天及之後／全部修改與刪除覆寫（`event_overrides`）。
- 支援 `.ics` 標準行事曆匯出／匯入（含 `RRULE`）與單筆「一鍵加到 Google／系統日曆」，免日曆權限。
- 本機 `AlarmManager` 精確提醒通知，開機、更新、時區變更後自動重排未來 30 天提醒。

### 3. 小狸花互動場景與台灣 368 鄉鎮天氣
- 12 個月專屬插畫風場景與季節粒子（櫻花、雨水、燈籠、楓葉、雪花）；小狸花會走動、伸懶腰、打滾、進食、跳跳，點擊會喵一聲（支援靜音與「降低動態」省電模式）。
- 預設台南天氣，內建**台灣 368 鄉鎮市區**與海外熱門城市，支援兩段式選擇、快篩、選用粗略定位離線比對，以及選用**線上搜尋全球城鎮**。
- 晴天伸懶腰、雨天撐傘、冷天（≤ 12°C）縮成一團取暖；支援 7 日預報與離線快取。天氣資料來源：[Open-Meteo](https://open-meteo.com/)。

### 4. 時間工具（鬧鐘／吃藥模板／計時／碼表／世界時鐘）
- **高優先通知鬧鐘**：支援重複星期、貪睡、震動／預設鈴聲／**小狸花喵叫音效頻道**（`res/raw/cat_meow.wav`），免 `USE_FULL_SCREEN_INTENT` 額外審查。
- **吃藥提醒專用模板**：一鍵建立「三餐飯後／睡前」吃藥提醒鬧鐘。
- **背景倒數計時器**、**計圈碼表**與**世界時鐘**（自訂多時區）。

### 5. 記事本（純文字／核取清單／圖片附件）
- 支援純文字備忘與待辦核取清單互轉、置頂、即時搜尋、5 色柔和紙張卡與「**一鍵轉為行程**」。
- 支援**圖片附件**（走系統相簿選取器與 Canvas 壓縮，免媒體庫權限）。

### 6. 省電計步器（無常駐通知列）
- 採用手機低功耗硬體計步晶片（`TYPE_STEP_COUNTER`，含 `TYPE_STEP_DETECTOR` 備援）＋每 4 小時 WorkManager 定時快照。
- **無常駐通知列、不開啟背景健康前景服務**；前景即時監聽並支援手動 `flush()` 同步。
- 提供大字目標進度環、估算距離與熱量、連續達標天數與近 7 日長條圖。

### 7. 6 款專屬 Android 桌面小工具
- **日曆小工具（3 種尺寸）**：2×2 今日日期農曆、4×2 未來 3 筆行程、5×3 大字護眼版（支援響應式縮放）。
- **功能小工具（3 款專屬，含專屬預覽縮圖）**：
  - **小狸花・時間 4×2**：原生 `TextClock` 即時時鐘、國農曆與下一個即將響鈴的鬧鐘／吃藥提醒（點擊直達「時間」分頁）。
  - **小狸花・記事 4×2**：置頂與最新編輯的 3 則記事及清單完成進度徽章（點擊直達「記事」分頁）。
  - **小狸花・計步 4×2／2×2**：今日步數、目標達成進度條、距離與熱量，達標換上跳跳小狸花（點擊直達「計步」分頁）。
- 支援設定頁一鍵釘選加入桌面，於跨午夜 00:05、開機、離開 App 與資料異動時自動刷新。

### 8. 資料備份與還原（v2）
- 完整 JSON 備份匯出／還原（上限 30 MB，含嚴格 Schema 校驗、多表交易回滾與相容 v1 舊版備份），涵蓋行程、循環覆寫、鬧鐘、記事與圖片附件、每日計步與設定。

---

## 隱私與最小權限原則

本應用程式免註冊、不含任何廣告或追蹤 SDK，所有使用者資料僅存於裝置本機 SQLite（`xiaolihua.db`），並已設定 `android:allowBackup="false"`。

| 權限 | 用途 |
|---|---|
| `INTERNET` | 僅透過 HTTPS 向 Open-Meteo 查詢公開天氣預報與選用之全球城鎮搜尋 |
| `POST_NOTIFICATIONS` | 顯示行程提醒、鬧鐘、吃藥提醒與倒數計時通知（Android 13+ 首次設定時請求） |
| `SCHEDULE_EXACT_ALARM` | 準時觸發提醒／鬧鐘與跨午夜 00:05 小工具刷新（關閉時自動降級非精確排程） |
| `RECEIVE_BOOT_COMPLETED` | 裝置重開機或更新後自動重排提醒、鬧鐘、小工具與計步快照 |
| `ACCESS_COARSE_LOCATION`（選用） | 僅於點擊天氣「定位」按鈕時在裝置端比對最近鄉鎮市區，不索取精確 GPS、不儲存或上傳位置歷史 |
| `ACTIVITY_RECOGNITION`（選用） | 僅於主動啟用計步器時讀取硬體計步晶片，無常駐通知與背景追蹤服務，步數僅存本機 |

---

## 技術架構

- **前端**：React 19 + TypeScript + Vite 6 + Vitest
- **原生容器與資料層**：Tauri v2（Rust）+ `@tauri-apps/plugin-sql`（SQLite WAL 模式，Schema v2）
- **單一寫入原則**：WebView 為 `xiaolihua.db` 唯一寫入入口；Android 原生 Kotlin 層（`WidgetDbReader`、`ReminderScheduler`、`AlarmScheduler`）一律以 `SQLiteDatabase.OPEN_READONLY` 讀取。
- **Android 原生層**：Kotlin AppWidgetProvider × 6、AlarmManager、WorkManager（`StepSnapshotWorker`）、FileProvider 分享、CalendarContract `ACTION_INSERT`、ProGuard / R8 完整保留規則（Room／WorkManager／Startup／Lifecycle）。

---

## 目錄結構

| 路徑 | 說明 |
|---|---|
| `app/` | Tauri v2 + React + Android 正式應用程式專案（詳見 [`app/README.md`](app/README.md)） |
| `app/docs-release/` | Google Play 商店文案、上架操作指南、隱私權政策（`.md` / `.html`）、商店圖檔與截圖 |
| `assets/` | 小狸花貓姿勢圖（7 張去背 PNG）、12 月背景 SVG 與參考圖 |
| `data/` | 2026–2027 假日 JSON、台灣 368 鄉鎮市區座標（`tw-districts.json`）、城市與月份主題資料 |
| `docs/` | 原始功能規格與模組設計文件（`01`–`07`） |
| `prototype/` | 早期 MVP 單檔網頁原型 |

> **安全提醒**：正式簽章金鑰（`play-signing/`、`keystore.properties`、`*.jks`）與正式簽章建置檔（`play-release-artifacts/`、`*.aab`、`*.apk`）皆已列入 `.gitignore`，**切勿提交至 GitHub**。

---

## 開發、測試與建置

```powershell
# 1. 前端測試與建置（於 app/ 目錄）
cd app
npm install
npm run dev      # 純網頁預覽模式（localStorage）
npm test         # Vitest 單元測試（12 檔 / 90 項測試）
npm run build    # TypeScript 檢查與 Vite 建置

# 2. Android 原生單元測試與 Kotlin 編譯
cd src-tauri/gen/android
.\gradlew.bat :app:testUniversalDebugUnitTest :app:compileUniversalDebugKotlin

# 3. 雙架構正式簽章建置（arm64-v8a + armeabi-v7a）
cd ..\..\..
npx tauri android build --apk --aab --target aarch64 armv7
```

---

## 版本演進

- **v0.8.0**（`versionCode 8000`）：新增底部四大分頁（日曆／時間／記事／計步）、鬧鐘與吃藥模板／計時／碼表／世界時鐘、記事本與圖片附件、國曆循環行程與編輯鈕、台灣 368 鄉鎮天氣＋全球搜尋、省電硬體計步器、**時間／記事／計步 3 款專屬桌面小工具（含預覽縮圖）**、JSON 備份 v2；更新角色合作為「小狸花貓 Tabby」並修復實機 R8 啟動閃退、記事儲存鈕遮擋與天氣搜尋列排版問題。
- **v0.7.1**：穩定性與封閉測試通過版本。
- **v0.7.0**：新增 5×3 大字護眼小工具、橫式雙欄桌曆與主頁區塊自訂排序。
- **v0.6.0**：首度完成雙架構簽章打包與 Google Play 封閉測試上架。
