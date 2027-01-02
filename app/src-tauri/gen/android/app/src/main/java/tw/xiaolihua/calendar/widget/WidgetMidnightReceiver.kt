package tw.xiaolihua.calendar.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import tw.xiaolihua.calendar.alarm.AlarmScheduler
import tw.xiaolihua.calendar.reminder.ReminderScheduler
import tw.xiaolihua.calendar.steps.StepCounterManager

/**
 * 接收跨午夜鬧鐘或系統日期變更廣播，立即刷新所有桌面小工具、重排提醒與鬧鐘、執行計步快照並預約隔日 00:05 鬧鐘
 */
class WidgetMidnightReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action == WidgetMidnightScheduler.ACTION_WIDGET_MIDNIGHT_REFRESH ||
            action == Intent.ACTION_DATE_CHANGED
        ) {
            ReminderScheduler.rescheduleAll(context)
            AlarmScheduler.rescheduleAll(context)
            LihuaWidgetProvider.triggerAllUpdates(context)
            WidgetMidnightScheduler.scheduleNext(context)
            StepCounterManager.snapshotIfPermittedBlocking(context)
        }
    }
}
