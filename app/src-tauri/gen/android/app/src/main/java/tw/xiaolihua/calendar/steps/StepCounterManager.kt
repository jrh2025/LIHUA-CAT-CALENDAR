package tw.xiaolihua.calendar.steps

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import androidx.core.content.ContextCompat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** 純 Kotlin 計步增量計算結果 */
data class StepDeltaResult(
    val nextDateKey: String,
    val nextLastCounter: Long,
    val nextTodaySteps: Long,
    val previousDateKeyToSave: String?,
    val previousDateSteps: Long
)

/**
 * 省電硬體計步管理器（無常駐前景服務、無常駐通知列）
 * - 僅使用 SharedPreferences 保存基準值與近 60 天每日步數，絕不直接寫入 SQLite，
 *   維持 Tauri WebView 作為 SQLite 唯一寫入入口的架構原則。
 */
object StepCounterManager {
    private const val PREFS_NAME = "lihua_steps_prefs"
    private const val KEY_LAST_COUNTER = "last_sensor_counter"
    private const val KEY_LAST_DATE = "last_date_key"
    private const val KEY_TODAY_STEPS = "today_steps"
    private const val KEY_HISTORY_PREFIX = "hist_"
    private const val MAX_HISTORY_DAYS = 60

    fun todayKey(now: Date = Date()): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now)

    /**
     * 純 Kotlin 步數增量計算（利於 JVM 單元測試）
     * - 首次讀取（lastCounter < 0）：只建立基準，今日步數從既有值起算
     * - 裝置重開機歸零（sensorTotal < lastCounter）：將 sensorTotal 視為開機後新增步數
     * - 跨午夜換日（today != lastDate）：將舊日步數存進歷史，今日從 delta 起算
     */
    fun computeStepDelta(
        sensorTotal: Long,
        lastCounter: Long,
        lastDateKey: String,
        existingTodaySteps: Long,
        currentDateKey: String
    ): StepDeltaResult {
        val safeSensor = sensorTotal.coerceAtLeast(0L)
        if (lastCounter < 0L || lastDateKey.isBlank()) {
            return StepDeltaResult(
                nextDateKey = currentDateKey,
                nextLastCounter = safeSensor,
                nextTodaySteps = existingTodaySteps.coerceAtLeast(0L),
                previousDateKeyToSave = null,
                previousDateSteps = 0L
            )
        }

        val delta = if (safeSensor >= lastCounter) {
            safeSensor - lastCounter
        } else {
            // 手機重開機導致硬體累積計數歸零
            safeSensor
        }

        return if (currentDateKey != lastDateKey) {
            StepDeltaResult(
                nextDateKey = currentDateKey,
                nextLastCounter = safeSensor,
                nextTodaySteps = delta,
                previousDateKeyToSave = lastDateKey,
                previousDateSteps = existingTodaySteps.coerceAtLeast(0L)
            )
        } else {
            StepDeltaResult(
                nextDateKey = currentDateKey,
                nextLastCounter = safeSensor,
                nextTodaySteps = existingTodaySteps.coerceAtLeast(0L) + delta,
                previousDateKeyToSave = null,
                previousDateSteps = 0L
            )
        }
    }

    private var activeForegroundListener: SensorEventListener? = null
    private var activeForegroundSensorType: Int? = null

    /** 純 Kotlin 單步偵測器遞增（TYPE_STEP_DETECTOR 備援，利於 JVM 單元測試） */
    fun incrementSingleStep(
        lastDateKey: String,
        existingTodaySteps: Long,
        currentDateKey: String
    ): StepDeltaResult {
        return if (currentDateKey != lastDateKey && lastDateKey.isNotBlank()) {
            StepDeltaResult(
                nextDateKey = currentDateKey,
                nextLastCounter = -1L,
                nextTodaySteps = 1L,
                previousDateKeyToSave = lastDateKey,
                previousDateSteps = existingTodaySteps.coerceAtLeast(0L)
            )
        } else {
            StepDeltaResult(
                nextDateKey = currentDateKey,
                nextLastCounter = -1L,
                nextTodaySteps = existingTodaySteps.coerceAtLeast(0L) + 1L,
                previousDateKeyToSave = null,
                previousDateSteps = 0L
            )
        }
    }

    /** 檢查硬體是否具備低功耗 TYPE_STEP_COUNTER 或備援 TYPE_STEP_DETECTOR 感測器 */
    fun isSensorSupported(context: Context): Boolean {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return false
        return sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null ||
            sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) != null
    }

    /** 回傳偵測到的計步感測器類型（counter / detector / none） */
    fun sensorTypeName(context: Context): String {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return "none"
        return when {
            sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null -> "counter"
            sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) != null -> "detector"
            else -> "none"
        }
    }

    /** 查詢是否已收到過至少一次硬體感測器讀數並建立基準 */
    fun hasBaseline(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getLong(KEY_LAST_COUNTER, -1L) >= 0L || getCachedTodaySteps(context) > 0L
    }

    /** 檢查身體活動權限（Android 10+ 需動態授權 ACTIVITY_RECOGNITION） */
    fun isPermissionGranted(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACTIVITY_RECOGNITION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    /** 取得目前快取的今日步數 */
    fun getCachedTodaySteps(context: Context): Long {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val lastDate = prefs.getString(KEY_LAST_DATE, "").orEmpty()
        val cur = todayKey()
        return if (lastDate == cur) prefs.getLong(KEY_TODAY_STEPS, 0L) else 0L
    }

    /** 取得狀態 JSON */
    fun getStatusJson(context: Context): String {
        val supported = isSensorSupported(context)
        val granted = isPermissionGranted(context)
        val todaySteps = getCachedTodaySteps(context)
        val baselineReady = hasBaseline(context)
        val sensorType = sensorTypeName(context)
        return "{\"sensorSupported\":$supported,\"permissionGranted\":$granted,\"todaySteps\":$todaySteps,\"baselineReady\":$baselineReady,\"sensorType\":\"$sensorType\"}"
    }

    /** 將 TYPE_STEP_DETECTOR 單步事件累加寫入 SharedPreferences */
    fun persistSingleStep(context: Context, dateKey: String = todayKey()): Long {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val lastDate = prefs.getString(KEY_LAST_DATE, "").orEmpty()
        val existingToday = prefs.getLong(KEY_TODAY_STEPS, 0L)
        val result = incrementSingleStep(lastDate, existingToday, dateKey)
        val editor = prefs.edit()
        if (result.previousDateKeyToSave != null) {
            editor.putLong("$KEY_HISTORY_PREFIX${result.previousDateKeyToSave}", result.previousDateSteps)
        }
        editor.putString(KEY_LAST_DATE, result.nextDateKey)
        editor.putLong(KEY_TODAY_STEPS, result.nextTodaySteps)
        editor.putLong("$KEY_HISTORY_PREFIX${result.nextDateKey}", result.nextTodaySteps)
        editor.apply()
        return result.nextTodaySteps
    }

    /** 將單筆硬體讀數寫入 SharedPreferences 並保留最近 60 天歷史 */
    fun persistReading(context: Context, sensorTotal: Long, dateKey: String = todayKey()): Long {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val lastCounter = prefs.getLong(KEY_LAST_COUNTER, -1L)
        val lastDate = prefs.getString(KEY_LAST_DATE, "").orEmpty()
        val existingToday = prefs.getLong(KEY_TODAY_STEPS, 0L)

        val result = computeStepDelta(
            sensorTotal = sensorTotal,
            lastCounter = lastCounter,
            lastDateKey = lastDate,
            existingTodaySteps = existingToday,
            currentDateKey = dateKey
        )

        val editor = prefs.edit()
        if (result.previousDateKeyToSave != null) {
            editor.putLong("$KEY_HISTORY_PREFIX${result.previousDateKeyToSave}", result.previousDateSteps)
        }
        editor.putLong(KEY_LAST_COUNTER, result.nextLastCounter)
        editor.putString(KEY_LAST_DATE, result.nextDateKey)
        editor.putLong(KEY_TODAY_STEPS, result.nextTodaySteps)
        editor.putLong("$KEY_HISTORY_PREFIX${result.nextDateKey}", result.nextTodaySteps)

        // 僅保留最新 60 天歷史鍵值
        val histKeys = prefs.all.keys
            .filter { it.startsWith(KEY_HISTORY_PREFIX) }
            .sortedDescending()
        if (histKeys.size > MAX_HISTORY_DAYS) {
            for (k in histKeys.drop(MAX_HISTORY_DAYS)) {
                editor.remove(k)
            }
        }
        editor.apply()
        return result.nextTodaySteps
    }

    /** 解析備份還原用的歷史步數 JSON（{"YYYY-MM-DD": steps, ...}），純 Kotlin 利於 JVM 單元測試 */
    fun parseBackupHistoryJson(historyJson: String): Map<String, Long> {
        val result = linkedMapOf<String, Long>()
        val regex = Regex("\"(\\d{4}-\\d{2}-\\d{2})\"\\s*:\\s*(\\d+)")
        for (match in regex.findAll(historyJson)) {
            val dateKey = match.groupValues[1]
            val steps = match.groupValues[2].toLongOrNull() ?: continue
            if (steps >= 0L) result[dateKey] = steps
        }
        return result
    }

    /** 以備份還原的計步歷史覆寫 SharedPreferences 快取（保留硬體基準 KEY_LAST_COUNTER 不動） */
    fun replaceHistoryFromBackupJson(context: Context, historyJson: String): Boolean {
        val parsed = parseBackupHistoryJson(historyJson)
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit()
        for (key in prefs.all.keys) {
            if (key.startsWith(KEY_HISTORY_PREFIX)) {
                editor.remove(key)
            }
        }
        val latest = parsed.entries.sortedByDescending { it.key }.take(MAX_HISTORY_DAYS)
        for ((dateKey, steps) in latest) {
            editor.putLong("$KEY_HISTORY_PREFIX$dateKey", steps)
        }
        val cur = todayKey()
        editor.putString(KEY_LAST_DATE, cur)
        editor.putLong(KEY_TODAY_STEPS, parsed[cur] ?: 0L)
        editor.apply()
        return true
    }

    /**
     * 短暫註冊感測器讀取一次硬體累計值後立刻釋放（背景 Worker／goAsync BroadcastReceiver 用）
     * 使用獨立 HandlerThread 背景 Looper 避免與呼叫端執行緒（特別是主執行緒）死鎖，預設逾時 2.5 秒。
     */
    fun snapshotIfPermittedBlocking(context: Context, timeoutMs: Long = 2500L): Long? {
        if (!isSensorSupported(context) || !isPermissionGranted(context)) return null
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return null
        val sensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return null

        val thread = HandlerThread("lihua-step-snapshot")
        thread.start()
        val bgHandler = Handler(thread.looper)

        val latch = CountDownLatch(1)
        var captured: Long? = null
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent?) {
                val raw = event?.values?.firstOrNull() ?: return
                if (captured == null) {
                    captured = raw.toLong().coerceAtLeast(0L)
                    latch.countDown()
                }
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }

        val registered = try {
            sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL, bgHandler)
        } catch (_: Exception) {
            false
        }
        if (!registered) {
            thread.quitSafely()
            return null
        }

        try {
            latch.await(timeoutMs.coerceIn(200L, 5000L), TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            // 忽略
        } finally {
            try {
                sm.unregisterListener(listener)
            } catch (_: Exception) {
                // 忽略
            }
            thread.quitSafely()
        }

        val reading = captured ?: return null
        return persistReading(context, reading)
    }

    /** 非同步快速讀取一次並於完成時通知前端事件（供 MainActivity 前景使用） */
    fun triggerQuickRead(context: Context, onDone: (Long) -> Unit) {
        if (!isSensorSupported(context) || !isPermissionGranted(context)) {
            onDone(getCachedTodaySteps(context))
            return
        }
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: run {
            onDone(getCachedTodaySteps(context))
            return
        }
        val sensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: run {
            onDone(getCachedTodaySteps(context))
            return
        }

        val handler = Handler(Looper.getMainLooper())
        var settled = false
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent?) {
                if (settled) return
                val raw = event?.values?.firstOrNull() ?: return
                settled = true
                sm.unregisterListener(this)
                val saved = persistReading(context, raw.toLong().coerceAtLeast(0L))
                onDone(saved)
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }
        try {
            sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL)
            handler.postDelayed({
                if (!settled) {
                    settled = true
                    sm.unregisterListener(listener)
                    onDone(getCachedTodaySteps(context))
                }
            }, 2000L)
        } catch (_: Exception) {
            onDone(getCachedTodaySteps(context))
        }
    }

    /** 開啟前景即時感測器監聽（僅在 App 前景執行，onPause 即反註冊釋放；無常駐通知） */
    fun startForegroundListening(context: Context, onUpdated: (Long) -> Unit) {
        if (!isSensorSupported(context) || !isPermissionGranted(context)) return
        if (activeForegroundListener != null) return
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return
        val counterSensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        val detectorSensor = sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR)
        val targetSensor = counterSensor ?: detectorSensor ?: return
        val isCounter = counterSensor != null

        val appCtx = context.applicationContext
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent?) {
                val raw = event?.values?.firstOrNull() ?: return
                val updated = if (isCounter) {
                    persistReading(appCtx, raw.toLong().coerceAtLeast(0L))
                } else {
                    persistSingleStep(appCtx)
                }
                onUpdated(updated)
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }

        val ok = try {
            // maxReportLatencyUs = 0 要求即時回報，避免小米／HyperOS 批處理延遲
            sm.registerListener(listener, targetSensor, SensorManager.SENSOR_DELAY_UI, 0)
        } catch (_: Exception) {
            false
        }
        if (ok) {
            activeForegroundListener = listener
            activeForegroundSensorType = if (isCounter) Sensor.TYPE_STEP_COUNTER else Sensor.TYPE_STEP_DETECTOR
        }
    }

    /** 停止前景即時監聽（於 Activity.onPause 釋放感測器資源） */
    fun stopForegroundListening(context: Context) {
        val listener = activeForegroundListener ?: return
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        try {
            sm?.unregisterListener(listener)
        } catch (_: Exception) {
            // 忽略
        }
        activeForegroundListener = null
        activeForegroundSensorType = null
    }

    /** 立即 flush 前景感測器 FIFO 緩衝；若尚未註冊則啟動前景監聽並觸發一次快速讀取 */
    fun flushForegroundOrQuickRead(context: Context, onUpdated: (Long) -> Unit) {
        if (!isSensorSupported(context) || !isPermissionGranted(context)) {
            onUpdated(getCachedTodaySteps(context))
            return
        }
        val active = activeForegroundListener
        if (active != null) {
            val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
            try {
                sm?.flush(active)
            } catch (_: Exception) {
                // 忽略部分機型不支援 flush
            }
            if (activeForegroundSensorType == Sensor.TYPE_STEP_COUNTER) {
                triggerQuickRead(context, onUpdated)
            } else {
                onUpdated(getCachedTodaySteps(context))
            }
            return
        }
        startForegroundListening(context, onUpdated)
        triggerQuickRead(context, onUpdated)
    }

    /** 輸出近 60 天步數 JSON 供前端同步寫入 SQLite daily_steps 表 */
    fun buildSyncPayloadJson(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val curDate = todayKey()
        val entries = prefs.all
            .filter { it.key.startsWith(KEY_HISTORY_PREFIX) }
            .mapNotNull { (k, v) ->
                val date = k.removePrefix(KEY_HISTORY_PREFIX)
                val steps = (v as? Number)?.toLong()?.coerceAtLeast(0L) ?: return@mapNotNull null
                if (date.length == 10) date to steps else null
            }
            .sortedBy { it.first }
        val todaySteps = getCachedTodaySteps(context)
        val baselineReady = hasBaseline(context)
        val sensorType = sensorTypeName(context)
        val historyJson = entries.joinToString(",") { (d, s) -> "\"$d\":$s" }
        return "{\"ok\":true,\"todayKey\":\"$curDate\",\"todaySteps\":$todaySteps,\"baselineReady\":$baselineReady,\"sensorType\":\"$sensorType\",\"history\":{$historyJson},\"error\":null}"
    }
}
