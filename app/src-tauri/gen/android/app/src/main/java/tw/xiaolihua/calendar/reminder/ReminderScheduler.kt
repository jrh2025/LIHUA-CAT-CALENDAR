package tw.xiaolihua.calendar.reminder

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import tw.xiaolihua.calendar.NativeBaseEvent
import tw.xiaolihua.calendar.NativeEventOverride
import tw.xiaolihua.calendar.RecurrenceExpander
import tw.xiaolihua.calendar.widget.WidgetDbReader
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** 待排程的行程提醒欄位 */
data class ScheduledEvent(
    val id: String,
    val title: String,
    val date: String,
    val startTime: String?,
    val allDay: Boolean,
    val reminderMinutes: Int
)

/** 提醒全量重排結果 */
data class RescheduleResult(
    val scheduledCount: Int,
    val skippedPastCount: Int,
    val exactAlarmAllowed: Boolean,
    val notificationsGranted: Boolean,
    val error: String?
)

/**
 * 原生 Android 行程提醒排程器（M2）
 * 策略對齊 docs/06 第 2.1 節：全量重排未來 30 天內有提醒且未完成的行程。
 */
object ReminderScheduler {
    const val CHANNEL_ID = "lihua_event_reminders"
    const val CHANNEL_NAME = "行程提醒"
    const val ACTION_EVENT_REMINDER = "tw.xiaolihua.calendar.ACTION_EVENT_REMINDER"
    const val EXTRA_EVENT_ID = "extra_event_id"
    const val EXTRA_EVENT_TITLE = "extra_event_title"
    const val EXTRA_EVENT_DATE = "extra_event_date"
    const val EXTRA_EVENT_TIME_TEXT = "extra_event_time_text"
    const val EXTRA_LAUNCH_DATE = "extra_date"

    private const val PREFS_NAME = "lihua_reminder_prefs"
    private const val KEY_SCHEDULED_CODES = "scheduled_request_codes"
    private const val LOOKAHEAD_DAYS = 31

    /** 取得穩定且非負的 PendingIntent requestCode */
    fun stableRequestCode(eventId: String): Int {
        return eventId.hashCode() and 0x7FFFFFFF
    }

    /**
     * 計算行程提醒觸發時間戳（毫秒）
     * 規則：全天以當日 09:00 計，非全天以 HH:mm（異常則 09:00）計，減去提前分鐘數。
     */
    fun computeTriggerAtMillis(
        dateKey: String,
        startTime: String?,
        allDay: Boolean,
        reminderMinutes: Int,
        zone: TimeZone = TimeZone.getDefault()
    ): Long? {
        val parts = dateKey.split("-")
        if (parts.size != 3) return null
        val year = parts[0].toIntOrNull() ?: return null
        val month = parts[1].toIntOrNull() ?: return null
        val day = parts[2].toIntOrNull() ?: return null
        if (year < 1900 || year > 2100 || month !in 1..12 || day !in 1..31) return null

        var hour = 9
        var minute = 0
        if (!allDay && !startTime.isNullOrBlank()) {
            val tp = startTime.split(":")
            if (tp.size == 2) {
                val hh = tp[0].toIntOrNull()
                val mm = tp[1].toIntOrNull()
                if (hh != null && mm != null && hh in 0..23 && mm in 0..59) {
                    hour = hh
                    minute = mm
                }
            }
        }

        val cal = Calendar.getInstance(zone).apply {
            isLenient = false
            clear()
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return try {
            val baseMs = cal.timeInMillis
            baseMs - reminderMinutes * 60_000L
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    /** 格式化通知內文（時間＋行程標題） */
    fun formatNotificationBody(title: String, startTime: String?, allDay: Boolean): String {
        val timeText = if (allDay || startTime.isNullOrBlank()) "全天" else startTime
        return "$timeText ${title.trim()}"
    }

    /** 建立「行程提醒」通知頻道（Android 8+，使用系統預設提示音） */
    fun ensureNotificationChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "《小狸花陪你過日子》的本機行程提醒通知"
            enableVibration(true)
        }
        manager.createNotificationChannel(channel)
    }

    /** 檢查通知權限與總開關是否皆已開啟 */
    fun isNotificationGranted(context: Context): Boolean {
        val enabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
        if (!enabled) return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    /** 檢查是否允許精確鬧鐘（Android 12+） */
    fun canScheduleExactAlarms(context: Context): Boolean {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            alarmManager.canScheduleExactAlarms()
        } else {
            true
        }
    }

    /** 全量取消舊鬧鐘並重排未來 30 天內所有未完成且有提醒的行程 */
    fun rescheduleAll(context: Context, nowMs: Long = System.currentTimeMillis()): RescheduleResult {
        ensureNotificationChannel(context)
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            ?: return RescheduleResult(
                scheduledCount = 0,
                skippedPastCount = 0,
                exactAlarmAllowed = false,
                notificationsGranted = isNotificationGranted(context),
                error = "無法取得系統 AlarmManager"
            )

        val granted = isNotificationGranted(context)
        val exactAllowed = canScheduleExactAlarms(context)
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

        // 先取消先前已排程的所有鬧鐘，避免刪除／完成後仍響鈴
        val oldCodes = prefs.getStringSet(KEY_SCHEDULED_CODES, emptySet()).orEmpty()
        for (codeStr in oldCodes) {
            val code = codeStr.toIntOrNull() ?: continue
            val cancelIntent = Intent(context, ReminderReceiver::class.java).apply {
                action = ACTION_EVENT_REMINDER
            }
            val pi = PendingIntent.getBroadcast(
                context,
                code,
                cancelIntent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (pi != null) {
                alarmManager.cancel(pi)
                pi.cancel()
            }
        }

        val dbFile = WidgetDbReader.resolveDbFile(context)
        if (!dbFile.exists()) {
            prefs.edit().putStringSet(KEY_SCHEDULED_CODES, emptySet()).apply()
            return RescheduleResult(
                scheduledCount = 0,
                skippedPastCount = 0,
                exactAlarmAllowed = exactAllowed,
                notificationsGranted = granted,
                error = null
            )
        }

        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val cal = Calendar.getInstance().apply { timeInMillis = nowMs }
        val todayKey = fmt.format(cal.time)
        cal.add(Calendar.DAY_OF_YEAR, LOOKAHEAD_DAYS)
        val endDateKey = fmt.format(cal.time)

        val events = mutableListOf<ScheduledEvent>()
        try {
            SQLiteDatabase.openDatabase(
                dbFile.absolutePath,
                null,
                SQLiteDatabase.OPEN_READONLY
            ).use { db ->
                val tableExists = db.rawQuery(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'events' LIMIT 1",
                    null
                ).use { c -> c.moveToFirst() }
                if (!tableExists) {
                    prefs.edit().putStringSet(KEY_SCHEDULED_CODES, emptySet()).apply()
                    return RescheduleResult(0, 0, exactAllowed, granted, null)
                }

                val overrides = mutableMapOf<String, NativeEventOverride>()
                val ovTableExists = db.rawQuery(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'event_overrides' LIMIT 1",
                    null
                ).use { c -> c.moveToFirst() }
                if (ovTableExists) {
                    db.rawQuery(
                        """
                        SELECT event_id, occurrence_date, status, title, start_time, end_time, all_day, reminder_minutes
                        FROM event_overrides
                        WHERE occurrence_date >= ? AND occurrence_date <= ?
                        """.trimIndent(),
                        arrayOf(todayKey, endDateKey)
                    ).use { cursor ->
                        while (cursor.moveToNext()) {
                            val ov = NativeEventOverride(
                                eventId = cursor.getString(0),
                                occurrenceDate = cursor.getString(1),
                                status = cursor.getString(2),
                                title = if (cursor.isNull(3)) null else cursor.getString(3),
                                startTime = if (cursor.isNull(4)) null else cursor.getString(4),
                                endTime = if (cursor.isNull(5)) null else cursor.getString(5),
                                allDay = if (cursor.isNull(6)) null else cursor.getInt(6) == 1,
                                reminderMinutes = if (cursor.isNull(7)) null else cursor.getInt(7)
                            )
                            overrides[RecurrenceExpander.overrideKey(ov.eventId, ov.occurrenceDate)] = ov
                        }
                    }
                }

                db.rawQuery(
                    """
                    SELECT id, title, date, start_time, all_day, reminder_minutes, done, recurrence
                    FROM events
                    WHERE (recurrence IS NULL AND done = 0 AND reminder_minutes IS NOT NULL AND date >= ? AND date <= ?)
                       OR (recurrence IS NOT NULL AND date <= ?)
                    ORDER BY date ASC, COALESCE(start_time, '') ASC
                    """.trimIndent(),
                    arrayOf(todayKey, endDateKey, endDateKey)
                ).use { cursor ->
                    while (cursor.moveToNext()) {
                        val base = NativeBaseEvent(
                            id = cursor.getString(0),
                            title = cursor.getString(1),
                            date = cursor.getString(2),
                            startTime = if (cursor.isNull(3)) null else cursor.getString(3),
                            allDay = cursor.getInt(4) == 1,
                            reminderMinutes = if (cursor.isNull(5)) null else cursor.getInt(5),
                            done = cursor.getInt(6) == 1,
                            recurrenceJson = if (cursor.isNull(7)) null else cursor.getString(7)
                        )
                        val expanded = RecurrenceExpander.expand(base, todayKey, endDateKey, overrides)
                        for (occ in expanded) {
                            if (!occ.done && occ.reminderMinutes != null) {
                                events.add(
                                    ScheduledEvent(
                                        id = if (base.recurrenceJson != null) "${occ.id}@${occ.date}" else occ.id,
                                        title = occ.title,
                                        date = occ.date,
                                        startTime = occ.startTime,
                                        allDay = occ.allDay,
                                        reminderMinutes = occ.reminderMinutes
                                    )
                                )
                            }
                        }
                    }
                }
            }
        } catch (ex: Exception) {
            return RescheduleResult(
                scheduledCount = 0,
                skippedPastCount = 0,
                exactAlarmAllowed = exactAllowed,
                notificationsGranted = granted,
                error = ex.message ?: ex.javaClass.simpleName
            )
        }

        val newCodes = mutableSetOf<String>()
        var scheduledCount = 0
        var skippedPastCount = 0

        for (ev in events) {
            val triggerAt = computeTriggerAtMillis(
                dateKey = ev.date,
                startTime = ev.startTime,
                allDay = ev.allDay,
                reminderMinutes = ev.reminderMinutes
            )
            if (triggerAt == null || triggerAt <= nowMs) {
                skippedPastCount += 1
                continue
            }

            val reqCode = stableRequestCode(ev.id)
            val intent = Intent(context, ReminderReceiver::class.java).apply {
                action = ACTION_EVENT_REMINDER
                putExtra(EXTRA_EVENT_ID, ev.id)
                putExtra(EXTRA_EVENT_TITLE, ev.title)
                putExtra(EXTRA_EVENT_DATE, ev.date)
                putExtra(EXTRA_EVENT_TIME_TEXT, formatNotificationBody(ev.title, ev.startTime, ev.allDay))
            }
            val pi = PendingIntent.getBroadcast(
                context,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            try {
                if (exactAllowed) {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
                } else {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
                }
                newCodes.add(reqCode.toString())
                scheduledCount += 1
            } catch (_: SecurityException) {
                // 若系統即時撤銷精確鬧鐘權限，降級非精確排程避免崩潰
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
                newCodes.add(reqCode.toString())
                scheduledCount += 1
            }
        }

        prefs.edit().putStringSet(KEY_SCHEDULED_CODES, newCodes).apply()
        return RescheduleResult(
            scheduledCount = scheduledCount,
            skippedPastCount = skippedPastCount,
            exactAlarmAllowed = exactAllowed,
            notificationsGranted = granted,
            error = null
        )
    }

    private fun jsonStr(value: String?): String {
        if (value == null) return "null"
        val sb = StringBuilder(value.length + 2)
        sb.append('"')
        for (ch in value) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch < ' ') sb.append(String.format(Locale.US, "\\u%04x", ch.code)) else sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    /** 將重排結果轉為 JSON 字串（純 Kotlin，利於 JVM 單元測試） */
    fun rescheduleResultToJson(res: RescheduleResult): String {
        return "{" +
            "\"scheduledCount\":${res.scheduledCount}," +
            "\"skippedPastCount\":${res.skippedPastCount}," +
            "\"exactAlarmAllowed\":${res.exactAlarmAllowed}," +
            "\"notificationsGranted\":${res.notificationsGranted}," +
            "\"error\":${jsonStr(res.error)}" +
            "}"
    }

    /** 將通知權限狀態轉為 JSON 字串（純 Kotlin，利於 JVM 單元測試） */
    fun notificationStatusToJson(granted: Boolean, exactAllowed: Boolean, apiLevel: Int): String {
        return "{\"granted\":$granted,\"exactAlarmAllowed\":$exactAllowed,\"apiLevel\":$apiLevel}"
    }
}
