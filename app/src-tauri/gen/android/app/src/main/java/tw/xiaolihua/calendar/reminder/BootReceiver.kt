package tw.xiaolihua.calendar.reminder

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import tw.xiaolihua.calendar.alarm.AlarmScheduler
import tw.xiaolihua.calendar.steps.StepCounterManager
import tw.xiaolihua.calendar.steps.StepSnapshotWorker
import tw.xiaolihua.calendar.widget.LihuaWidgetProvider
import tw.xiaolihua.calendar.widget.WidgetMidnightScheduler

/**
 * 開機、關機、App 更新、系統時間／時區變更或精確鬧鐘授權狀態變更後自動重排行程提醒、鬧鐘、更新小工具與計步快照
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_SHUTDOWN) {
            StepCounterManager.snapshotIfPermittedBlocking(context)
            return
        }
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == Intent.ACTION_TIMEZONE_CHANGED ||
            action == Intent.ACTION_TIME_CHANGED ||
            action == AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
        ) {
            ReminderScheduler.rescheduleAll(context)
            AlarmScheduler.rescheduleAll(context)
            LihuaWidgetProvider.triggerAllUpdates(context)
            WidgetMidnightScheduler.scheduleNext(context)
            StepCounterManager.snapshotIfPermittedBlocking(context)
            StepSnapshotWorker.ensureScheduled(context)
        }
    }
}
