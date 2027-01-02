package tw.xiaolihua.calendar.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.widget.RemoteViews
import tw.xiaolihua.calendar.R

/**
 * 《小狸花陪你過日子》計步器桌面小工具
 * 顯示今日步數、目標進度條、估算距離與熱量，並支援 2×2 與 4×2 響應式縮放切換。
 */
class LihuaStepsWidgetProvider : AppWidgetProvider() {
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        WidgetMidnightScheduler.scheduleNext(context)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val snapshot = WidgetDbReader.readStepsSnapshot(context)
        for (appWidgetId in appWidgetIds) {
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            appWidgetManager.updateAppWidget(
                appWidgetId,
                buildResponsiveViews(context, appWidgetId, snapshot, options)
            )
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        val snapshot = WidgetDbReader.readStepsSnapshot(context)
        appWidgetManager.updateAppWidget(
            appWidgetId,
            buildResponsiveViews(context, appWidgetId, snapshot, newOptions)
        )
    }

    companion object {
        private const val REQUEST_CODE_BASE = 300_000
        private const val WIDE_THRESHOLD_DP = 210

        /** 取得桌面已放置的計步小工具數量 */
        fun getPlacedCount(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            return manager.getAppWidgetIds(
                ComponentName(context, LihuaStepsWidgetProvider::class.java)
            ).size
        }

        /** 立即更新所有計步小工具實例，回傳更新數量 */
        fun updateAll(context: Context, todayKey: String = WidgetDbReader.currentDateKey()): Int {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, LihuaStepsWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return 0
            val snapshot = WidgetDbReader.readStepsSnapshot(context, todayKey)
            for (id in ids) {
                val options = manager.getAppWidgetOptions(id)
                manager.updateAppWidget(
                    id,
                    buildResponsiveViews(context, id, snapshot, options)
                )
            }
            return ids.size
        }

        /** 依 API 等級與寬度建立 2×2／4×2 響應式 RemoteViews */
        fun buildResponsiveViews(
            context: Context,
            appWidgetId: Int,
            snapshot: StepsWidgetSnapshot,
            options: Bundle?
        ): RemoteViews {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                RemoteViews(
                    mapOf(
                        SizeF(110f, 110f) to buildSmallViews(context, appWidgetId, snapshot),
                        SizeF(230f, 110f) to buildWideViews(context, appWidgetId, snapshot)
                    )
                )
            } else {
                val minWidth = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250) ?: 250
                if (minWidth >= WIDE_THRESHOLD_DP) {
                    buildWideViews(context, appWidgetId, snapshot)
                } else {
                    buildSmallViews(context, appWidgetId, snapshot)
                }
            }
        }

        private fun buildSmallViews(
            context: Context,
            appWidgetId: Int,
            snapshot: StepsWidgetSnapshot
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lihua_steps_2x2)
            bindCommon(context, views, appWidgetId, snapshot, isWide = false)
            return views
        }

        private fun buildWideViews(
            context: Context,
            appWidgetId: Int,
            snapshot: StepsWidgetSnapshot
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lihua_steps)
            bindCommon(context, views, appWidgetId, snapshot, isWide = true)
            return views
        }

        private fun bindCommon(
            context: Context,
            views: RemoteViews,
            appWidgetId: Int,
            snapshot: StepsWidgetSnapshot,
            isWide: Boolean
        ) {
            val pct = WidgetDbReader.computeStepPercent(snapshot.todaySteps, snapshot.stepGoal)
            val reached = snapshot.stepGoal > 0 && snapshot.todaySteps >= snapshot.stepGoal

            views.setTextViewText(R.id.widget_steps_count, WidgetDbReader.formatStepsCount(snapshot.todaySteps))
            views.setTextViewText(R.id.widget_steps_pct, "$pct%")
            views.setProgressBar(R.id.widget_steps_progress, 100, pct, false)
            views.setImageViewResource(
                R.id.widget_steps_cat,
                if (reached) R.drawable.widget_cat_jump else R.drawable.widget_cat_sit
            )

            val formattedGoal = WidgetDbReader.formatStepsCount(snapshot.stepGoal.toLong())
            if (isWide) {
                val goalText = if (reached) {
                    "已達成目標 $formattedGoal 步！"
                } else {
                    "目標 $formattedGoal 步"
                }
                views.setTextViewText(R.id.widget_steps_goal, goalText)

                val detailText = when {
                    !snapshot.sensorSupported && snapshot.todaySteps == 0L -> "此裝置無硬體計步晶片"
                    !snapshot.permissionGranted && snapshot.todaySteps == 0L -> "輕點開啟計步權限"
                    else -> {
                        val dist = WidgetDbReader.formatStepDistanceKm(snapshot.todaySteps)
                        val kcal = WidgetDbReader.estimateStepCaloriesKcal(snapshot.todaySteps)
                        "$dist・$kcal kcal"
                    }
                }
                views.setTextViewText(R.id.widget_steps_metrics, detailText)
            } else {
                views.setTextViewText(
                    R.id.widget_steps_goal,
                    if (reached) "達標！" else "目標 $formattedGoal"
                )
            }

            views.setOnClickPendingIntent(
                R.id.widget_root,
                LihuaWidgetProvider.createTabLaunchPendingIntent(
                    context = context,
                    requestCode = REQUEST_CODE_BASE + appWidgetId,
                    tabId = "steps"
                )
            )
        }
    }
}
