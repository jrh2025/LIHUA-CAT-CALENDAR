package tw.xiaolihua.calendar

import android.Manifest
import android.annotation.SuppressLint
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.provider.CalendarContract
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import tw.xiaolihua.calendar.alarm.AlarmScheduler
import tw.xiaolihua.calendar.reminder.ReminderScheduler
import tw.xiaolihua.calendar.steps.StepCounterManager
import tw.xiaolihua.calendar.steps.StepSnapshotWorker
import tw.xiaolihua.calendar.widget.LihuaClockWidgetProvider
import tw.xiaolihua.calendar.widget.LihuaLargeWidgetProvider
import tw.xiaolihua.calendar.widget.LihuaNotesWidgetProvider
import tw.xiaolihua.calendar.widget.LihuaSmallWidgetProvider
import tw.xiaolihua.calendar.widget.LihuaStepsWidgetProvider
import tw.xiaolihua.calendar.widget.LihuaWidgetProvider
import tw.xiaolihua.calendar.widget.WidgetDbReader
import tw.xiaolihua.calendar.widget.WidgetMidnightScheduler

/**
 * 提供 WebView 前端呼叫原生小工具更新、提醒排程、權限管理與粗略定位之橋接介面（M2＋M4＋M5 Spike）
 */
private class XiaolihuaJsBridge(
    private val activity: MainActivity,
    private val appContext: Context
) {
    /** 重新繪製所有桌面小工具並回傳最新 SQLite 讀取結果 JSON */
    @JavascriptInterface
    fun refreshWidgets(): String {
        val updatedCount = LihuaWidgetProvider.triggerAllUpdates(appContext)
        val snapshot = WidgetDbReader.readSnapshot(appContext)
        return WidgetDbReader.toJsonString(snapshot, updatedCount)
    }

    /** 僅檢查原生 Kotlin 端能否唯讀開啟 Tauri SQLite 並回傳 JSON */
    @JavascriptInterface
    fun inspectSqliteForWidget(): String {
        val snapshot = WidgetDbReader.readSnapshot(appContext)
        return WidgetDbReader.toJsonString(snapshot)
    }

    /** 取得目前桌面小工具放置數量與系統是否支援一鍵釘選加入桌面（Android 8.0+） */
    @JavascriptInterface
    fun getWidgetSummary(): String {
        return try {
            val placedCount = LihuaWidgetProvider.getPlacedCount(appContext)
            val pinSupported = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AppWidgetManager.getInstance(appContext).isRequestPinAppWidgetSupported
            } else {
                false
            }
            "{\"placedCount\":$placedCount,\"pinSupported\":$pinSupported}"
        } catch (_: Exception) {
            "{\"placedCount\":0,\"pinSupported\":false}"
        }
    }

    /** 引導系統將指定尺寸（2x2 或 4x2）的小工具釘選到手機桌面 */
    @JavascriptInterface
    fun requestPinWidget(size: String): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return "{\"ok\":false,\"supported\":false}"
        }
        return try {
            val manager = AppWidgetManager.getInstance(appContext)
            if (!manager.isRequestPinAppWidgetSupported) {
                return "{\"ok\":false,\"supported\":false}"
            }
            val providerClass = when (size) {
                "2x2" -> LihuaSmallWidgetProvider::class.java
                "5x3" -> LihuaLargeWidgetProvider::class.java
                "clock" -> LihuaClockWidgetProvider::class.java
                "notes" -> LihuaNotesWidgetProvider::class.java
                "steps" -> LihuaStepsWidgetProvider::class.java
                else -> LihuaWidgetProvider::class.java
            }
            val component = ComponentName(appContext, providerClass)
            val ok = manager.requestPinAppWidget(component, null, null)
            "{\"ok\":$ok,\"supported\":true}"
        } catch (_: Exception) {
            "{\"ok\":false,\"supported\":false}"
        }
    }

    /** 全量重排未來 30 天行程提醒並回傳 JSON 結果 */
    @JavascriptInterface
    fun rescheduleReminders(): String {
        val res = ReminderScheduler.rescheduleAll(appContext)
        return ReminderScheduler.rescheduleResultToJson(res)
    }

    /** 重排全部啟用中的鬧鐘 */
    @JavascriptInterface
    fun rescheduleAlarms(): String {
        val count = AlarmScheduler.rescheduleAll(appContext)
        return "{\"scheduledCount\":$count}"
    }

    /** 預約背景倒數計時器到期通知 */
    @JavascriptInterface
    fun scheduleTimer(endEpochMs: Long, label: String): Boolean {
        return AlarmScheduler.scheduleTimer(appContext, endEpochMs, label)
    }

    /** 取消背景倒數計時器到期通知 */
    @JavascriptInterface
    fun cancelTimer(): Boolean {
        return AlarmScheduler.cancelTimer(appContext)
    }

    /** 查詢硬體計步感測器與身體活動權限狀態 */
    @JavascriptInterface
    fun getStepCounterStatus(): String {
        return StepCounterManager.getStatusJson(appContext)
    }

    /** 請求身體活動權限（ACTIVITY_RECOGNITION，Android 10+） */
    @JavascriptInterface
    fun requestActivityPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            StepSnapshotWorker.ensureScheduled(appContext)
            return true
        }
        if (StepCounterManager.isPermissionGranted(appContext)) {
            StepSnapshotWorker.ensureScheduled(appContext)
            return true
        }
        activity.runOnUiThread {
            activity.requestPermissions(arrayOf(Manifest.permission.ACTIVITY_RECOGNITION)) { granted ->
                if (granted == true) {
                    StepSnapshotWorker.ensureScheduled(appContext)
                    StepCounterManager.startForegroundListening(appContext) {
                        activity.notifyStepsUpdated()
                    }
                    StepCounterManager.flushForegroundOrQuickRead(appContext) {
                        activity.notifyStepsUpdated()
                    }
                }
                activity.notifyPermissionChanged()
            }
        }
        return false
    }

    /** 同步並回傳近 60 天步數歷史 JSON（立即 flush 硬體緩衝＋啟動前景監聽） */
    @JavascriptInterface
    fun syncStepsNow(): String {
        StepCounterManager.flushForegroundOrQuickRead(appContext) {
            activity.notifyStepsUpdated()
        }
        return StepCounterManager.buildSyncPayloadJson(appContext)
    }

    /** 以備份還原的計步歷史覆寫原生 SharedPreferences 快取（避免重開 App 蓋掉還原資料） */
    @JavascriptInterface
    fun replaceStepsHistoryFromBackup(historyJson: String): Boolean {
        return StepCounterManager.replaceHistoryFromBackupJson(appContext, historyJson)
    }

    /** 取回並清空由通知點擊啟動時帶入的目標分頁 */
    @JavascriptInterface
    fun consumeLaunchTab(): String {
        return activity.consumePendingLaunchTab()
    }

    /** 取得已觸發之單次鬧鐘 ID JSON 陣列，供前端將 SQLite enabled 更新為 0 */
    @JavascriptInterface
    fun getFiredOneShotAlarmIds(): String {
        return AlarmScheduler.consumeFiredOneShotIdsJson(appContext)
    }

    /** 清除已同步完成的單次鬧鐘觸發紀錄 */
    @JavascriptInterface
    fun clearFiredOneShotAlarmIds(): Boolean {
        AlarmScheduler.clearFiredOneShotIds(appContext)
        return true
    }

    /** 查詢目前通知權限與精確鬧鐘狀態 */
    @JavascriptInterface
    fun getNotificationStatus(): String {
        return ReminderScheduler.notificationStatusToJson(
            granted = ReminderScheduler.isNotificationGranted(appContext),
            exactAllowed = ReminderScheduler.canScheduleExactAlarms(appContext),
            apiLevel = Build.VERSION.SDK_INT
        )
    }

    /** 請求 Android 13+ 通知權限（由使用者首次設定提醒時觸發） */
    @JavascriptInterface
    fun requestNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return ReminderScheduler.isNotificationGranted(appContext)
        }
        if (ReminderScheduler.isNotificationGranted(appContext)) {
            return true
        }
        activity.runOnUiThread {
            activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) {
                ReminderScheduler.rescheduleAll(appContext)
                activity.notifyPermissionChanged()
            }
        }
        return false
    }

    /** 請求粗略定位並回傳最近城市比對用之經緯度（僅於使用者點按定位按鈕時呼叫） */
    @JavascriptInterface
    fun requestCoarseLocation(): Boolean {
        activity.resolveCoarseLocation()
        return true
    }

    /** 開啟本 App 的系統通知設定頁 */
    @JavascriptInterface
    fun openNotificationSettings(): Boolean {
        return try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, appContext.packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", appContext.packageName, null)
                }
            }.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appContext.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /** 開啟本 App 的精確鬧鐘權限設定頁（Android 12+） */
    @JavascriptInterface
    fun openExactAlarmSettings(): Boolean {
        return try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.fromParts("package", appContext.packageName, null)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", appContext.packageName, null)
                }
            }.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appContext.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /** 使用系統外部瀏覽器或對應 App 開啟安全的 https 網址 */
    @JavascriptInterface
    fun openExternalUrl(url: String): Boolean {
        val trimmed = url.trim()
        if (!trimmed.startsWith("https://")) return false
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appContext.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /** 取回並清空由通知點擊啟動時帶入的目標日期 */
    @JavascriptInterface
    fun consumeLaunchDate(): String {
        return activity.consumePendingLaunchDate()
    }

    /** 寫入備份檔至 files/backups/ 並透過 FileProvider 喚起系統分享（零額外儲存權限） */
    @JavascriptInterface
    fun exportAndShareFile(filename: String, mimeType: String, content: String): String {
        return try {
            val safeName = CalendarIntentHelper.sanitizeExportFilename(filename)
            val backupsDir = File(appContext.filesDir, "backups")
            if (!backupsDir.exists()) {
                backupsDir.mkdirs()
            }
            val outFile = File(backupsDir, safeName)
            outFile.writeText(content, Charsets.UTF_8)

            // 僅保留最新 10 份暫存匯出檔，避免佔用裝置空間
            backupsDir.listFiles()
                ?.sortedByDescending { it.lastModified() }
                ?.drop(10)
                ?.forEach { it.delete() }

            val authority = "${appContext.packageName}.fileprovider"
            val contentUri = FileProvider.getUriForFile(appContext, authority, outFile)
            val safeMime = mimeType.ifBlank { "application/octet-stream" }
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = safeMime
                putExtra(Intent.EXTRA_STREAM, contentUri)
                putExtra(Intent.EXTRA_SUBJECT, safeName)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(shareIntent, "匯出／分享 $safeName").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            appContext.startActivity(chooser)
            "{\"ok\":true,\"filename\":${CalendarIntentHelper.jsonEscape(safeName)},\"error\":null}"
        } catch (ex: Exception) {
            val msg = ex.message ?: ex.javaClass.simpleName
            "{\"ok\":false,\"filename\":null,\"error\":${CalendarIntentHelper.jsonEscape(msg)}}"
        }
    }

    /** 以系統 CalendarContract ACTION_INSERT 喚起 Google／系統日曆新增單筆行程（零日曆權限） */
    @JavascriptInterface
    fun addEventToDeviceCalendar(
        title: String,
        dateKey: String,
        startTime: String,
        endTime: String,
        allDay: Boolean,
        note: String
    ): String {
        val range = CalendarIntentHelper.computeCalendarTimes(
            dateKey = dateKey,
            startTime = startTime.ifBlank { null },
            endTime = endTime.ifBlank { null },
            allDay = allDay
        ) ?: return "{\"ok\":false,\"reason\":\"invalid_date\"}"

        val intent = Intent(Intent.ACTION_INSERT).apply {
            data = CalendarContract.Events.CONTENT_URI
            putExtra(CalendarContract.Events.TITLE, title.trim())
            putExtra(CalendarContract.Events.DESCRIPTION, note.trim())
            putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, range.allDay)
            putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, range.beginMillis)
            putExtra(CalendarContract.EXTRA_EVENT_END_TIME, range.endMillis)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            appContext.startActivity(intent)
            "{\"ok\":true,\"reason\":null}"
        } catch (_: ActivityNotFoundException) {
            "{\"ok\":false,\"reason\":\"no_calendar_app\"}"
        } catch (_: Exception) {
            "{\"ok\":false,\"reason\":\"failed\"}"
        }
    }
}

class MainActivity : TauriActivity() {
    private var hostWebView: WebView? = null
    private var pendingLaunchDate: String = ""
    private var pendingLaunchTab: String = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        // 淺色系統列樣式（暖米色背景上時間與狀態圖示保持清晰深色）
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)

        // 原生端統一套用系統狀態列／導覽列／螢幕挖孔／鍵盤安全內距，
        // 修正 Android 9 等舊版 WebView 無法正確取得 CSS env(safe-area-inset-top) 的重疊問題
        val contentView = findViewById<View>(android.R.id.content)
        contentView.setBackgroundColor(Color.parseColor("#FFF8EC"))
        ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(contentView)

        ReminderScheduler.ensureNotificationChannel(applicationContext)
        ReminderScheduler.rescheduleAll(applicationContext)
        AlarmScheduler.ensureAlarmChannels(applicationContext)
        AlarmScheduler.rescheduleAll(applicationContext)
        WidgetMidnightScheduler.scheduleNext(applicationContext)
        StepSnapshotWorker.ensureScheduled(applicationContext)
        captureLaunchExtras(intent)
    }

    override fun onResume() {
        super.onResume()
        if (StepCounterManager.isSensorSupported(applicationContext) &&
            StepCounterManager.isPermissionGranted(applicationContext)
        ) {
            StepCounterManager.startForegroundListening(applicationContext) {
                notifyStepsUpdated()
            }
        }
    }

    override fun onPause() {
        StepCounterManager.stopForegroundListening(applicationContext)
        LihuaWidgetProvider.triggerAllUpdates(applicationContext)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val date = captureLaunchExtras(intent)
        if (date.isNotEmpty()) {
            dispatchNavigateDate(date)
        }
        if (pendingLaunchTab.isNotEmpty()) {
            dispatchNavigateTab(pendingLaunchTab)
        }
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        hostWebView = webView
        webView.addJavascriptInterface(
            XiaolihuaJsBridge(this, applicationContext),
            "XiaolihuaNative"
        )
    }

    /** 請求粗略定位權限或直接取得最近一次網路粗略位置 */
    fun resolveCoarseLocation() {
        val granted = ContextCompat.checkSelfPermission(
            applicationContext,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        if (granted) {
            fetchLastOrCurrentCoarseLocation()
            return
        }

        runOnUiThread {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)) { isGranted ->
                if (isGranted == true) {
                    fetchLastOrCurrentCoarseLocation()
                } else {
                    dispatchLocationResult(ok = false, lat = null, lon = null, reason = "denied")
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun fetchLastOrCurrentCoarseLocation() {
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (lm == null) {
            dispatchLocationResult(ok = false, lat = null, lon = null, reason = "unavailable")
            return
        }

        val nowMs = System.currentTimeMillis()
        val maxAgeMs = 10 * 60 * 1000L

        // 優先使用 10 分鐘內既有的粗略快取位置（省電且即時）
        val providers = listOf(LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
        var bestRecent: Location? = null
        for (provider in providers) {
            val loc = try {
                lm.getLastKnownLocation(provider)
            } catch (_: Exception) {
                null
            }
            if (loc != null && nowMs - loc.time <= maxAgeMs) {
                if (bestRecent == null || loc.time > bestRecent.time) {
                    bestRecent = loc
                }
            }
        }

        if (bestRecent != null) {
            dispatchLocationResult(ok = true, lat = bestRecent.latitude, lon = bestRecent.longitude, reason = null)
            return
        }

        // Android 11+ 主動取得單次網路粗略位置（8 秒逾時保護）
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val signal = CancellationSignal()
                val handler = Handler(Looper.getMainLooper())
                var settled = false
                val timeoutRunnable = Runnable {
                    if (!settled) {
                        settled = true
                        signal.cancel()
                        dispatchLocationResult(ok = false, lat = null, lon = null, reason = "timeout")
                    }
                }
                handler.postDelayed(timeoutRunnable, 8_000L)
                lm.getCurrentLocation(
                    LocationManager.NETWORK_PROVIDER,
                    signal,
                    mainExecutor
                ) { location ->
                    if (!settled) {
                        settled = true
                        handler.removeCallbacks(timeoutRunnable)
                        if (location != null) {
                            dispatchLocationResult(
                                ok = true,
                                lat = location.latitude,
                                lon = location.longitude,
                                reason = null
                            )
                        } else {
                            dispatchLocationResult(
                                ok = false,
                                lat = null,
                                lon = null,
                                reason = "unavailable"
                            )
                        }
                    }
                }
                return
            } catch (_: Exception) {
                // 轉為不可用，回退台南
            }
        }

        dispatchLocationResult(ok = false, lat = null, lon = null, reason = "unavailable")
    }

    private fun dispatchLocationResult(ok: Boolean, lat: Double?, lon: Double?, reason: String?) {
        val js = if (ok && lat != null && lon != null) {
            "window.dispatchEvent(new CustomEvent('lihua:location-result', { detail: { ok: true, lat: $lat, lon: $lon } }));"
        } else {
            val safeReason = (reason ?: "unavailable").replace("'", "")
            "window.dispatchEvent(new CustomEvent('lihua:location-result', { detail: { ok: false, reason: '$safeReason' } }));"
        }
        hostWebView?.post {
            hostWebView?.evaluateJavascript(js, null)
        }
    }

    private fun captureLaunchExtras(intent: Intent?): String {
        val date = intent?.getStringExtra(ReminderScheduler.EXTRA_LAUNCH_DATE)?.trim().orEmpty()
        if (date.isNotEmpty()) {
            pendingLaunchDate = date
        }
        val tab = intent?.getStringExtra(AlarmScheduler.EXTRA_LAUNCH_TAB)?.trim().orEmpty()
        if (tab.isNotEmpty()) {
            pendingLaunchTab = tab
        }
        return date
    }

    fun consumePendingLaunchDate(): String {
        val value = pendingLaunchDate
        pendingLaunchDate = ""
        return value
    }

    fun consumePendingLaunchTab(): String {
        val value = pendingLaunchTab
        pendingLaunchTab = ""
        return value
    }

    fun notifyStepsUpdated() {
        val json = StepCounterManager.buildSyncPayloadJson(applicationContext)
        hostWebView?.post {
            hostWebView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('lihua:steps-updated', { detail: $json }));",
                null
            )
        }
    }

    fun notifyPermissionChanged() {
        hostWebView?.post {
            hostWebView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('lihua:permission-changed'));",
                null
            )
        }
    }

    private fun dispatchNavigateDate(dateKey: String) {
        val safe = dateKey.replace("'", "")
        hostWebView?.post {
            hostWebView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('lihua:navigate-date', { detail: '$safe' }));",
                null
            )
        }
    }

    private fun dispatchNavigateTab(tabId: String) {
        val safe = tabId.replace("'", "")
        hostWebView?.post {
            hostWebView?.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('lihua:navigate-tab', { detail: '$safe' }));",
                null
            )
        }
    }
}
