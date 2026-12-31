package tw.xiaolihua.calendar.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import tw.xiaolihua.calendar.reminder.ReminderScheduler

/**
 * 接收跨午夜鬧鐘或系統日期變更廣播，立即刷新所有桌面小工具、重排未來 31 天行程提醒並預約隔日 00:05 鬧鐘（M5＋P1 修復）
 */
class WidgetMidnightReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action == WidgetMidnightScheduler.ACTION_WIDGET_MIDNIGHT_REFRESH ||
            action == Intent.ACTION_DATE_CHANGED
        ) {
            ReminderScheduler.rescheduleAll(context)
            LihuaWidgetProvider.triggerAllUpdates(context)
            WidgetMidnightScheduler.scheduleNext(context)
        }
    }
}
