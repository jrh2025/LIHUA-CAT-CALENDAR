package tw.xiaolihua.calendar.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.concurrent.Executors
import tw.xiaolihua.calendar.alarm.AlarmScheduler
import tw.xiaolihua.calendar.reminder.ReminderScheduler
import tw.xiaolihua.calendar.steps.StepCounterManager

/**
 * 接收跨午夜鬧鐘或系統日期變更廣播，立即刷新所有桌面小工具、重排提醒與鬧鐘、執行計步快照並預約隔日 00:05 鬧鐘
 * 使用 goAsync() 於背景執行緒處理，避免阻塞主執行緒或死鎖感測器回呼。
 */
class WidgetMidnightReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action != WidgetMidnightScheduler.ACTION_WIDGET_MIDNIGHT_REFRESH &&
            action != Intent.ACTION_DATE_CHANGED
        ) {
            return
        }

        val appCtx = context.applicationContext
        val pendingResult = goAsync()
        executor.execute {
            try {
                StepCounterManager.snapshotIfPermittedBlocking(appCtx, timeoutMs = 2500L)
                ReminderScheduler.rescheduleAll(appCtx)
                AlarmScheduler.rescheduleAll(appCtx)
                LihuaWidgetProvider.triggerAllUpdates(appCtx)
                WidgetMidnightScheduler.scheduleNext(appCtx)
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        private val executor = Executors.newSingleThreadExecutor()
    }
}
