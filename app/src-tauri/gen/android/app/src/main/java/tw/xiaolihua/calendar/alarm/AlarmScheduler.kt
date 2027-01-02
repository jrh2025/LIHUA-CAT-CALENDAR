package tw.xiaolihua.calendar.alarm

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import java.util.Calendar
import java.util.TimeZone
import tw.xiaolihua.calendar.R
import tw.xiaolihua.calendar.reminder.ReminderScheduler
import tw.xiaolihua.calendar.widget.WidgetDbReader

/** 鬧鐘排程資料 */
data class NativeAlarmItem(
    val id: String,
    val label: String,
    val hour: Int,
    val minute: Int,
    val daysOfWeek: Set<Int>,
    val enabled: Boolean,
    val snoozeMinutes: Int,
    val soundMode: String,
    val templateType: String,
    val updatedAt: String = ""
) {
    val isOneShot: Boolean get() = daysOfWeek.isEmpty()
}

/**
 * 原生 Android 鬧鐘與倒數計時器排程器（高優先通知＋響鈴震動，不申請 USE_FULL_SCREEN_INTENT）
 */
object AlarmScheduler {
    const val CHANNEL_ID = "lihua_alarms"
    const val CHANNEL_ID_MEOW = "lihua_alarms_meow"
    const val CHANNEL_ID_VIBRATE = "lihua_alarms_vibrate"
    const val CHANNEL_NAME = "鬧鐘與倒數計時"

    /** 依鬧鐘提示音模式選擇對應通知頻道 ID（純 Kotlin，利於 JVM 單元測試） */
    fun resolveChannelId(soundMode: String): String {
        return when (soundMode) {
            "vibrate" -> CHANNEL_ID_VIBRATE
            "meow" -> CHANNEL_ID_MEOW
            else -> CHANNEL_ID
        }
    }
    const val ACTION_ALARM_FIRE = "tw.xiaolihua.calendar.ACTION_ALARM_FIRE"
    const val ACTION_ALARM_SNOOZE = "tw.xiaolihua.calendar.ACTION_ALARM_SNOOZE"
    const val ACTION_ALARM_DISMISS = "tw.xiaolihua.calendar.ACTION_ALARM_DISMISS"
    const val ACTION_TIMER_FIRE = "tw.xiaolihua.calendar.ACTION_TIMER_FIRE"

    const val EXTRA_ALARM_ID = "extra_alarm_id"
    const val EXTRA_ALARM_LABEL = "extra_alarm_label"
    const val EXTRA_ALARM_SNOOZE = "extra_alarm_snooze"
    const val EXTRA_ALARM_SOUND = "extra_alarm_sound"
    const val EXTRA_ALARM_TEMPLATE = "extra_alarm_template"
    const val EXTRA_ALARM_UPDATED_AT = "extra_alarm_updated_at"
    const val EXTRA_ALARM_IS_ONESHOT = "extra_alarm_is_oneshot"
    const val EXTRA_ALARM_FROM_SNOOZE = "extra_alarm_from_snooze"
    const val EXTRA_LAUNCH_TAB = "extra_launch_tab"
    const val EXTRA_TIMER_LABEL = "extra_timer_label"

    private const val PREFS_NAME = "lihua_alarm_prefs"
    private const val KEY_ALARM_CODES = "scheduled_alarm_codes"
    private const val KEY_FIRED_ONESHOTS = "fired_oneshot_keys"
    private const val TIMER_REQUEST_CODE = 8899001

    /** 產生單次鬧鐘已觸發紀錄鍵值（結合 updatedAt 確保使用者重新開啟後能再次響鈴） */
    fun oneShotKey(alarmId: String, updatedAt: String): String = "$alarmId|$updatedAt"

    /** 判斷某筆鬧鐘是否應因「單次已觸發且尚未被使用者重新修改／開啟」而略過排程 */
    fun shouldSkipFiredOneShot(
        firedKeys: Set<String>,
        alarmId: String,
        updatedAt: String,
        isOneShot: Boolean
    ): Boolean {
        if (!isOneShot) return false
        return oneShotKey(alarmId, updatedAt) in firedKeys
    }

    /** 記錄單次鬧鐘已觸發 */
    fun markOneShotFired(context: Context, alarmId: String, updatedAt: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val current = prefs.getStringSet(KEY_FIRED_ONESHOTS, emptySet()).orEmpty().toMutableSet()
        current.add(oneShotKey(alarmId, updatedAt))
        prefs.edit().putStringSet(KEY_FIRED_ONESHOTS, current).apply()
    }

    /** 取得目前尚未同步關閉的已觸發單次鬧鐘鍵值集合（格式："id|updatedAt"） */
    fun getFiredOneShotKeys(context: Context): Set<String> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getStringSet(KEY_FIRED_ONESHOTS, emptySet()).orEmpty()
    }

    /** 回傳並清空待同步關閉的已觸發單次鬧鐘 ID JSON 陣列（供前端更新 SQLite enabled=0） */
    fun consumeFiredOneShotIdsJson(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getStringSet(KEY_FIRED_ONESHOTS, emptySet()).orEmpty()
        if (raw.isEmpty()) return "[]"
        val ids = raw.map { it.substringBefore("|") }.filter { it.isNotBlank() }.distinct()
        val escaped = ids.joinToString(",") { id ->
            val safe = id.replace("\\", "\\\\").replace("\"", "\\\"")
            "\"$safe\""
        }
        return "[$escaped]"
    }

    /** 清除單次鬧鐘的已觸發紀錄（供前端確實同步寫回 SQLite 後呼叫） */
    fun clearFiredOneShotIds(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().remove(KEY_FIRED_ONESHOTS).apply()
    }

    fun stableRequestCode(alarmId: String): Int = (alarmId.hashCode() and 0x3FFFFFFF) + 200_000

    /** 解析重複星期 JSON（例 "[1,2,3]"）為 Set<Int>（0=週日 .. 6=週六） */
    fun parseDaysOfWeek(json: String?): Set<Int> {
        if (json.isNullOrBlank()) return emptySet()
        return Regex("\\d+")
            .findAll(json)
            .mapNotNull { it.value.toIntOrNull() }
            .filter { it in 0..6 }
            .toSet()
    }

    /** 計算下次鬧鐘觸發時間戳（毫秒，純 Kotlin 利於 JVM 單元測試） */
    fun computeNextTriggerMillis(
        hour: Int,
        minute: Int,
        daysOfWeek: Set<Int>,
        nowMs: Long = System.currentTimeMillis(),
        zone: TimeZone = TimeZone.getDefault()
    ): Long {
        val nowCal = Calendar.getInstance(zone).apply { timeInMillis = nowMs }
        for (offset in 0..7) {
            val cand = Calendar.getInstance(zone).apply {
                timeInMillis = nowMs
                set(Calendar.YEAR, nowCal.get(Calendar.YEAR))
                set(Calendar.MONTH, nowCal.get(Calendar.MONTH))
                set(Calendar.DAY_OF_MONTH, nowCal.get(Calendar.DAY_OF_MONTH) + offset)
                set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
                set(Calendar.MINUTE, minute.coerceIn(0, 59))
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            if (cand.timeInMillis <= nowMs) continue
            val dow = cand.get(Calendar.DAY_OF_WEEK) - 1 // 0=週日 .. 6=週六
            if (daysOfWeek.isEmpty() || dow in daysOfWeek) {
                return cand.timeInMillis
            }
        }
        return Calendar.getInstance(zone).apply {
            timeInMillis = nowMs
            add(Calendar.DAY_OF_YEAR, 1)
            set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
            set(Calendar.MINUTE, minute.coerceIn(0, 59))
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    /** 建立高優先鬧鐘通知頻道（Android 8+） */
    fun ensureAlarmChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return

        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "《小狸花陪你過日子》鬧鐘、吃藥提醒與倒數計時"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 500, 300, 500, 300, 500)
                setSound(alarmUri, attrs)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(channel)
        }

        if (manager.getNotificationChannel(CHANNEL_ID_MEOW) == null) {
            val meowUri = Uri.parse("android.resource://${context.packageName}/${R.raw.cat_meow}")
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val meowChannel = NotificationChannel(
                CHANNEL_ID_MEOW,
                "$CHANNEL_NAME（小狸花喵叫）",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "使用小狸花喵叫音效提示的鬧鐘與吃藥提醒"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 500, 300, 500, 300, 500)
                setSound(meowUri, attrs)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(meowChannel)
        }

        if (manager.getNotificationChannel(CHANNEL_ID_VIBRATE) == null) {
            val vibChannel = NotificationChannel(
                CHANNEL_ID_VIBRATE,
                "$CHANNEL_NAME（僅震動）",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "僅震動提示的鬧鐘"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 500, 300, 500, 300, 500)
                setSound(null, null)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(vibChannel)
        }
    }

    /** 讀取 SQLite alarms 表並重排所有啟用中的鬧鐘 */
    fun rescheduleAll(context: Context, nowMs: Long = System.currentTimeMillis()): Int {
        ensureAlarmChannels(context)
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return 0
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

        // 先取消舊鬧鐘
        val oldCodes = prefs.getStringSet(KEY_ALARM_CODES, emptySet()).orEmpty()
        for (codeStr in oldCodes) {
            val code = codeStr.toIntOrNull() ?: continue
            val pi = PendingIntent.getBroadcast(
                context,
                code,
                Intent(context, AlarmReceiver::class.java).apply { action = ACTION_ALARM_FIRE },
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (pi != null) {
                alarmManager.cancel(pi)
                pi.cancel()
            }
        }

        val dbFile = WidgetDbReader.resolveDbFile(context)
        if (!dbFile.exists()) {
            prefs.edit().putStringSet(KEY_ALARM_CODES, emptySet()).apply()
            return 0
        }

        val alarms = mutableListOf<NativeAlarmItem>()
        try {
            SQLiteDatabase.openDatabase(dbFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY).use { db ->
                val exists = db.rawQuery(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'alarms' LIMIT 1",
                    null
                ).use { c -> c.moveToFirst() }
                if (!exists) {
                    prefs.edit().putStringSet(KEY_ALARM_CODES, emptySet()).apply()
                    return 0
                }
                db.rawQuery(
                    """
                    SELECT id, label, hour, minute, days_of_week, enabled, snooze_minutes, sound_mode, template_type, updated_at
                    FROM alarms
                    WHERE enabled = 1
                    """.trimIndent(),
                    null
                ).use { c ->
                    while (c.moveToNext()) {
                        alarms.add(
                            NativeAlarmItem(
                                id = c.getString(0),
                                label = c.getString(1),
                                hour = c.getInt(2),
                                minute = c.getInt(3),
                                daysOfWeek = parseDaysOfWeek(c.getString(4)),
                                enabled = c.getInt(5) == 1,
                                snoozeMinutes = c.getInt(6).coerceIn(1, 60),
                                soundMode = c.getString(7) ?: "default",
                                templateType = c.getString(8) ?: "general",
                                updatedAt = c.getString(9) ?: ""
                            )
                        )
                    }
                }
            }
        } catch (_: Exception) {
            return 0
        }

        val exactAllowed = ReminderScheduler.canScheduleExactAlarms(context)
        val newCodes = mutableSetOf<String>()
        val firedKeys = prefs.getStringSet(KEY_FIRED_ONESHOTS, emptySet()).orEmpty()
        val activeOneShotKeys = alarms.filter { it.isOneShot }.map { oneShotKey(it.id, it.updatedAt) }.toSet()
        // 清理已不存在或 updatedAt 已變更（使用者已重新開啟或修改）的舊紀錄
        val prunedFired = firedKeys.filter { it in activeOneShotKeys }.toSet()
        if (prunedFired.size != firedKeys.size) {
            prefs.edit().putStringSet(KEY_FIRED_ONESHOTS, prunedFired).apply()
        }

        for (alarm in alarms) {
            if (shouldSkipFiredOneShot(prunedFired, alarm.id, alarm.updatedAt, alarm.isOneShot)) {
                continue
            }
            val triggerAt = computeNextTriggerMillis(
                hour = alarm.hour,
                minute = alarm.minute,
                daysOfWeek = alarm.daysOfWeek,
                nowMs = nowMs
            )
            scheduleAlarmAt(context, alarmManager, alarm, triggerAt, exactAllowed)
            newCodes.add(stableRequestCode(alarm.id).toString())
        }

        prefs.edit().putStringSet(KEY_ALARM_CODES, newCodes).apply()
        return newCodes.size
    }

    /** 安排單次鬧鐘或貪睡 */
    fun scheduleAlarmAt(
        context: Context,
        alarmManager: AlarmManager,
        alarm: NativeAlarmItem,
        triggerAtMs: Long,
        exactAllowed: Boolean = ReminderScheduler.canScheduleExactAlarms(context),
        fromSnooze: Boolean = false
    ) {
        val code = stableRequestCode(alarm.id)
        val intent = Intent(context, AlarmReceiver::class.java).apply {
            action = ACTION_ALARM_FIRE
            putExtra(EXTRA_ALARM_ID, alarm.id)
            putExtra(EXTRA_ALARM_LABEL, alarm.label)
            putExtra(EXTRA_ALARM_SNOOZE, alarm.snoozeMinutes)
            putExtra(EXTRA_ALARM_SOUND, alarm.soundMode)
            putExtra(EXTRA_ALARM_TEMPLATE, alarm.templateType)
            putExtra(EXTRA_ALARM_UPDATED_AT, alarm.updatedAt)
            putExtra(EXTRA_ALARM_IS_ONESHOT, alarm.isOneShot)
            putExtra(EXTRA_ALARM_FROM_SNOOZE, fromSnooze)
        }
        val pi = PendingIntent.getBroadcast(
            context,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        try {
            if (exactAllowed) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            }
        } catch (_: SecurityException) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
        }
    }

    /** 安排背景倒數計時器到期通知 */
    fun scheduleTimer(context: Context, endEpochMs: Long, label: String): Boolean {
        if (endEpochMs <= System.currentTimeMillis()) return false
        ensureAlarmChannels(context)
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        val intent = Intent(context, AlarmReceiver::class.java).apply {
            action = ACTION_TIMER_FIRE
            putExtra(EXTRA_TIMER_LABEL, label.ifBlank { "倒數計時" })
        }
        val pi = PendingIntent.getBroadcast(
            context,
            TIMER_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return try {
            if (ReminderScheduler.canScheduleExactAlarms(context)) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endEpochMs, pi)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endEpochMs, pi)
            }
            true
        } catch (_: SecurityException) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endEpochMs, pi)
            true
        }
    }

    /** 取消背景倒數計時器到期通知 */
    fun cancelTimer(context: Context): Boolean {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        val pi = PendingIntent.getBroadcast(
            context,
            TIMER_REQUEST_CODE,
            Intent(context, AlarmReceiver::class.java).apply { action = ACTION_TIMER_FIRE },
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        if (pi != null) {
            alarmManager.cancel(pi)
            pi.cancel()
        }
        return true
    }
}
