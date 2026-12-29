package tw.xiaolihua.calendar.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import tw.xiaolihua.calendar.reminder.ReminderScheduler
import java.util.Calendar
import java.util.TimeZone

/**
 * 桌面小工具跨午夜自動更新排程器（M5）
 * 排定每日本地時間 00:05:00 喚醒更新所有 2×2／4×2 小工具實例，避免系統半小時輪詢延遲換日。
 */
object WidgetMidnightScheduler {
    const val ACTION_WIDGET_MIDNIGHT_REFRESH = "tw.xiaolihua.calendar.ACTION_WIDGET_MIDNIGHT_REFRESH"
    const val MIDNIGHT_REQUEST_CODE = 50005

    /** 計算下一個本地 00:05:00.000 的時間戳（毫秒） */
    fun computeNextMidnightRefreshMillis(
        nowMs: Long,
        zone: TimeZone = TimeZone.getDefault()
    ): Long {
        val cal = Calendar.getInstance(zone).apply {
            timeInMillis = nowMs
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 5)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (cal.timeInMillis <= nowMs) {
            cal.add(Calendar.DAY_OF_YEAR, 1)
        }
        return cal.timeInMillis
    }

    /** 向 AlarmManager 排程下一次跨午夜小工具刷新（安全降級避免精確鬧鐘未授權崩潰） */
    fun scheduleNext(context: Context, nowMs: Long = System.currentTimeMillis()) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val triggerAt = computeNextMidnightRefreshMillis(nowMs)
        val intent = Intent(context, WidgetMidnightReceiver::class.java).apply {
            action = ACTION_WIDGET_MIDNIGHT_REFRESH
        }
        val pi = PendingIntent.getBroadcast(
            context,
            MIDNIGHT_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val exactAllowed = ReminderScheduler.canScheduleExactAlarms(context)
        try {
            if (exactAllowed) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            }
        } catch (_: SecurityException) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
        }
    }
}
