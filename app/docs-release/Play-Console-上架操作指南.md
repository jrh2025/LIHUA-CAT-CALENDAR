# 《小狸花陪你過日子》Google Play Console 上架操作指南

本指南整理您本次 **`v0.8.0`（`versionCode 8000`）** 已備妥的所有送審檔案與操作步驟，照著依序上傳填寫即可送出封閉測試／審查。

---

## 一、已備妥檔案總清單（含是否可上傳 GitHub 標示）

### 1. 🔴 絕對不可上傳 GitHub｜簽章私鑰與設定
- `play-signing/xiaolihua-upload-key.jks`（正式 Upload Keystore 私鑰）
- `play-signing/KEYSTORE-BACKUP-README.txt`
- `app/src-tauri/gen/android/keystore.properties`（含明文私鑰密碼）

### 2. 🟠 請勿上傳 GitHub（勿進 Git）｜正式簽章送審套件
- **Play Console 上傳檔（AAB）**：`play-release-artifacts/xiaolihua-calendar-v0.8.0-release-signed.aab`（18.09 MB，雙架構 `arm64-v8a` + `armeabi-v7a`）
- **實機安裝測試檔（Signed Release APK）**：`play-release-artifacts/xiaolihua-calendar-v0.8.0-release-signed.apk`（32.86 MB，雙架構 `arm64-v8a` + `armeabi-v7a`）

### 3. 🟢 可公開同步 GitHub｜商店視覺資產（`app/docs-release/`）
- **應用程式圖示（512×512 PNG）**：`app/docs-release/play-store-icon-512.png`
- **置頂主圖（1024×500 PNG）**：`app/docs-release/play-feature-graphic-1024x500.png`
- **手機直式截圖（6 張 1080×1920 PNG）**：`app/docs-release/screenshots/`
  - `01-main-home.png`
  - `02-day-panel-yiji.png`
  - `03-weather-rain-cat.png`
  - `04-xlarge-font.png`
  - `05-widgets-preview.png`
  - `06-settings-backup-ics.png`

### 3. 文案、隱私權與送審資料
- **正式 HTTPS 隱私權政策網址（已上線 GitHub Pages）**：
  https://jrh2025.github.io/LIHUA-CAT-CALENDAR/privacy-policy.html
- **開發者聯絡信箱**：`jrh2005@gmail.com`
- **文案與申報範本**：`app/docs-release/Google-Play-商店文案.md`
- **M7 總體檢與真機測試清單**：`app/docs-release/M7-驗收總體檢報告.md`

---

## 二、Play Console 上架逐步操作

### 步驟 1｜建立應用程式
1. 前往 Google Play Console →「建立應用程式」。
2. **應用程式名稱**：`小狸花陪你過日子`
3. **預設語言**：繁體中文（台灣）`zh-TW`
4. **應用程式或遊戲**：應用程式｜**免費或付費**：免費
5. 勾選開發者計劃政策與出口法規聲明后建立。

### 步驟 2｜填寫「商店資訊」（主要商店資訊）
對照 `Google-Play-商店文案.md` 直接複製貼上：
- **簡短說明**（46／80 字）
- **完整說明**（≤ 4,000 字）
- **應用程式圖示**：上傳 `play-store-icon-512.png`
- **置頂主圖**：上傳 `play-feature-graphic-1024x500.png`
- **手機螢幕截圖**：依序上傳 `01`～`06` 共 6 張 PNG

### 步驟 3｜設定「應用程式內容」（政策申報）
1. **隱私權政策**：填入 `https://jrh2025.github.io/LIHUA-CAT-CALENDAR/privacy-policy.html`
2. **廣告**：選「否，我的應用程式不含廣告」
3. **應用程式存取權**：選「所有功能都無須特殊存取權即可使用」（免帳號）
4. **內容分級**：完成問卷（生活工具、無暴力／無賭博／無用戶互動，預估全年齡）
5. **目標對象**：勾選全年齡或 13 歲以上（無針對兒童設計之廣告或資料收集）
6. **資料安全性（Data Safety）**：依 `Google-Play-商店文案.md` 第六節填答（**不收集、不分享**任何使用者資料）
7. **政府／金融／健康聲明（v0.8.0 新增計步器必填）**：
   - 政府、金融選「不適用」。
   - **健康應用程式（Health Apps）聲明**：因 v0.8.0 新增本機省電計步器並宣告 `ACTIVITY_RECOGNITION`，請勾選 **「活動與健身（Activity and fitness）」**（僅用於裝置端記錄使用者步數與目標進度，不上傳雲端、無醫療診斷用途）。
8. **資料安全性（Data Safety）**：再次確認仍維持「不收集、不分享」任何資料（步數、記事與圖片附件全存於裝置本機）。
9. **精確鬧鐘權限（`SCHEDULE_EXACT_ALARM`）**：若表單詢問用途，直接貼上 `Google-Play-商店文案.md` 第七節的中／英文說明範本。
10. **隱私權政策同步**：發布 v0.8.0 前，務必將更新後的 `app/docs-release/privacy-policy.html` 推至 GitHub Pages，確保線上網址已包含 `ACTIVITY_RECOGNITION` 與 368 鄉鎮說明。

### 步驟 4｜建立封閉測試版本並上傳 `.aab`
1. 左側選單「測試」→「封閉測試」→ 管理「Alpha」或建立新測試群組。
2. 上傳 `play-release-artifacts/xiaolihua-calendar-v0.8.0-release-signed.aab`。
3. 版本名稱填 `0.8.0`，版本資訊貼上 `Google-Play-商店文案.md` 第四節（416／500 字）。
4. 若為 2023-11-13 後建立之個人帳號，加入至少 **12 名測試者** 並維持安裝測試 **連續 14 天** 後，即可申請正式版發布權限。

---

## 三、重要維護提醒

1. **私鑰離線備份**：立即將 `play-signing/` 與 `app/src-tauri/gen/android/keystore.properties` 複製到離線隨身碟與密碼管理器；**切勿遺失或上傳 GitHub**。
2. **日後版本更新**：
   - 同步遞增 `app/package.json`、`app/src-tauri/tauri.conf.json`、`app/src-tauri/Cargo.toml`、`app/src/lib/constants.ts` 的版本號。
   - **務必遞增 `versionCode`**（`tauri.conf.json` 的 `bundle.android.versionCode` 或 `tauri.properties`，目前為 `8000`，下次更新可用 `8001` 或 `9000`）。
   - 重新執行 `npx tauri android build --apk --aab --target aarch64 armv7`，會自動使用同把 `xiaolihua-upload-key.jks` 簽章。
3. **實機複檢**：送審前建議安裝 `xiaolihua-calendar-v0.8.0-release-signed.apk` 實測桌面圖示、6 款桌面小工具（2×2／4×2／5×3 大字日曆＋時間／記事／計步專屬縮圖）、跨午夜 00:05 更新、鬧鐘吃藥提醒與省電計步器。
