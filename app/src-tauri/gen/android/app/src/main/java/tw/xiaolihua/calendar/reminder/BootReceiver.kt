package tw.xiaolihua.calendar.reminder

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.concurrent.Executors
import tw.xiaolihua.calendar.alarm.AlarmScheduler
import tw.xiaolihua.calendar.steps.StepCounterManager
import tw.xiaolihua.calendar.steps.StepSnapshotWorker
import tw.xiaolihua.calendar.widget.LihuaWidgetProvider
import tw.xiaolihua.calendar.widget.WidgetMidnightScheduler

/**
 * 開機、關機、App 更新、系統時間／時區變更或精確鬧鐘授權狀態變更後自動重排行程提醒、鬧鐘、更新小工具與計步快照
 * 使用 goAsync() 於背景執行緒處理，避免阻塞 BroadcastReceiver 主執行緒導致死鎖或逾時。
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val isShutdown = action == Intent.ACTION_SHUTDOWN
        val isReschedule =
            action == Intent.ACTION_BOOT_COMPLETED ||
                action == Intent.ACTION_MY_PACKAGE_REPLACED ||
                action == Intent.ACTION_TIMEZONE_CHANGED ||
                action == Intent.ACTION_TIME_CHANGED ||
                action == AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
        if (!isShutdown && !isReschedule) return

        val appCtx = context.applicationContext
        val pendingResult = goAsync()
        executor.execute {
            try {
                if (isShutdown) {
                    StepCounterManager.snapshotIfPermittedBlocking(appCtx, timeoutMs = 800L)
                } else {
                    ReminderScheduler.rescheduleAll(appCtx)
                    AlarmScheduler.rescheduleAll(appCtx)
                    WidgetMidnightScheduler.scheduleNext(appCtx)
                    StepSnapshotWorker.ensureScheduled(appCtx)
                    StepCounterManager.snapshotIfPermittedBlocking(appCtx, timeoutMs = 2500L)
                    LihuaWidgetProvider.triggerAllUpdates(appCtx)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        private val executor = Executors.newSingleThreadExecutor()
    }
}
