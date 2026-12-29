# 06 Widget 與通知

第一期最大技術未知：Widget 與 SQLite 橋接。建議 M5 前先做小型驗證（spike）：Kotlin Widget 能讀到 Tauri SQL 外掛建立的 DB 檔案並顯示一筆行程，通了再排完整開發。

## 1. AppWidget 設計（原生 Kotlin）

### 1.1 2×2「今天」

- 內容：國曆日（大字）、月＋星期、農曆（冬月廿一）、貓小圖（依月份主題／天氣選靜態圖，Widget 不支援動畫；用 `cat-sit-wave.png` 或月份對應姿勢縮圖）。
- 假日／民俗日當天加小標籤（如「中秋節」）。
- 點按：開 App 定位今天。

### 1.2 4×2「今天＋行程」

- 左：日期區（同 2×2 簡化）；右：接下來 3 筆未完成行程（日期時間＋標題，截斷省略）。
- 無行程：顯示陪伴文案（如「今天沒有行程，陪小狸花曬太陽」）＋貓圖。
- 點按：開 App 定位今天（或該行程日期）。

### 1.3 技術要點

- `AppWidgetProvider`＋`RemoteViews`；尺寸以 `targetCellWidth/Height` 與 `minWidth/minHeight` 宣告，支援縮放時用 `RemoteViews` 尺寸對應佈局（Android 12+ `SizeF` 對應）。
- 讀資料：直接開 SQLite（唯讀，WAL 模式避免鎖），路徑與 Tauri app data dir 一致；農曆換算在 Kotlin 移植 `toLunar`（或預先由 App 把「今天農曆字串」寫入 settings 快取，Widget 只讀字串——較簡單且不易不一致，建議後者，跨日時由更新觸發重算）。
- 更新觸發：
  1. App 內行程／設定變更後，橋接呼叫 `AppWidgetManager.notifyAppWidgetViewDataChanged` 或送更新廣播。
  2. 每日跨日：`updatePeriodMillis` 最小 30 分鐘不可靠，另用 AlarmManager 排次日 00:05 更新，或 WorkManager 每日任務。
  3. 天氣更新後（貓圖／文案可能變）順帶更新。
- Widget 預覽圖（`previewImage`／`previewLayout`）用原型 Widget 預覽截圖製作，選擇器裡好看很重要。

## 2. 提醒通知（AlarmManager）

### 2.1 排程模型

- 每筆有提醒的行程排一個鬧鐘：觸發時間 = 行程開始（全天以當日 09:00 計）− `reminder_minutes`。
- 全量重排策略：行程新增／編輯／刪除／完成、匯入備份、App 啟動、開機後、時區變更後，取消舊鬧鐘並重排未來 30 天內全部提醒（數量小，全量最可靠）。
- `PendingIntent` 以行程 id 的 hash 為 requestCode，避免互相覆蓋；通知內容：標題「小狸花提醒你」、內文行程標題＋時間，點按開 App 到該日期。
- 已過時間的提醒不排、不補發。

### 2.2 精確鬧鐘與 Play 政策

- Android 12+ 精確鬧鐘需 `SCHEDULE_EXACT_ALARM`（使用者可關）或 `USE_EXACT_ALARM`（Play 限鬧鐘／行事曆類 App，需送審說明）。
- 本 App 是行事曆提醒，屬正當用途；建議：先以 `SCHEDULE_EXACT_ALARM`＋引導使用者開啟，或評估 `setAndAllowWhileIdle` 非精確（可能延遲數分鐘，提醒體驗打折）。
- 送審時在 Play Console 說明精確鬧鐘用途；政策以送審當時版本為準，先查再送（50+ 經驗：政策問題先確認再送審，省來回）。
- 權限被關時：設定頁顯示提醒狀態與開啟引導，不默默失效（50+ 教訓：失敗要有明確指引，不要假裝成功）。

### 2.3 通知權限（Android 13+）

- `POST_NOTIFICATIONS` 在第一次設定提醒時請求，並說明用途；拒絕後行程照存、提醒標示「通知未開啟」，設定頁可再開啟引導。
- 通知頻道：建立「行程提醒」頻道（重要性預設），鈴聲用系統預設，不自帶喵聲吵人（可評估第二期）。

### 2.4 開機與更新重排

- `RECEIVE_BOOT_COMPLETED` Receiver：開機後讀 SQLite 重排提醒＋更新 Widget。
- App 更新（`MY_PACKAGE_REPLACED`）後同樣重排。
- Doze 模式：精確鬧鐘用 `setExactAndAllowWhileIdle`；真機驗證待機一夜後提醒仍準時。

## 3. 橋接介面建議（前端 ↔ Kotlin）

Tauri 指令（或外掛）至少三個，皆為「通知原生端重讀 DB」，不傳行程內容本身，避免兩邊狀態不一致：

```
refresh_widgets()        // 行程/設定/天氣變更後
reschedule_reminders()   // 行程變更、匯入、啟動後
get_notification_status() -> { granted, exact_alarm_allowed }
```

## 4. 真機驗證清單（M5／M7）

1. Widget 加入桌面、縮放 2×2↔4×2、移除重加，資料正確。
2. App 內新增行程，Widget 數秒內更新；刪除／完成同步消失。
3. 跨午夜後 Widget 日期與農曆自動換日（不用開 App）。
4. 提醒：前景、背景、殺掉 App、Doze 待機、重開機後，五種情境都準時跳。
5. 通知權限拒絕／精確鬧鐘關閉時，App 內有明確狀態與引導，不假裝成功。
6. 不同廠牌（Pixel、三星、小米等）Widget 與鬧鐘行為差異至少驗兩家。
