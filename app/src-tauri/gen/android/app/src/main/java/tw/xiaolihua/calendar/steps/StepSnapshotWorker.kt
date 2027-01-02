package tw.xiaolihua.calendar.steps

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import tw.xiaolihua.calendar.widget.LihuaWidgetProvider

/**
 * 省電定時步數快照 Worker（每 4 小時讀取一次硬體計數晶片並寫入 SharedPreferences，無常駐通知）
 */
class StepSnapshotWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    override fun doWork(): Result {
        return try {
            StepCounterManager.snapshotIfPermittedBlocking(applicationContext)
            LihuaWidgetProvider.triggerAllUpdates(applicationContext)
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        private const val WORK_NAME = "lihua_step_snapshot_periodic"

        /** 若裝置支援感測器且已授權，啟用每 4 小時一次的省電背景快照 */
        fun ensureScheduled(context: Context) {
            if (!StepCounterManager.isSensorSupported(context) ||
                !StepCounterManager.isPermissionGranted(context)
            ) {
                return
            }
            val request = PeriodicWorkRequestBuilder<StepSnapshotWorker>(4, TimeUnit.HOURS).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }
    }
}
