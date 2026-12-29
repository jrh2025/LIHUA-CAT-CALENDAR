package tw.xiaolihua.calendar.reminder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import tw.xiaolihua.calendar.widget.LihuaWidgetProvider
import tw.xiaolihua.calendar.widget.WidgetMidnightScheduler

/**
 * 開機、App 更新或系統時間／時區變更後自動重排行程提醒、更新小工具與預約跨午夜刷新（M2＋M5）
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == Intent.ACTION_TIMEZONE_CHANGED ||
            action == Intent.ACTION_TIME_CHANGED
        ) {
            ReminderScheduler.rescheduleAll(context)
            LihuaWidgetProvider.triggerAllUpdates(context)
            WidgetMidnightScheduler.scheduleNext(context)
        }
    }
}
