package tw.xiaolihua.calendar.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle
import java.util.Date

/**
 * 《小狸花陪你過日子》5×3 大字護眼版桌面小工具
 * 顯示內容與 4×2 相同（最多 3 筆未完成行程），全面放大字級與貓咪插畫。
 */
class LihuaLargeWidgetProvider : AppWidgetProvider() {
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        WidgetMidnightScheduler.scheduleNext(context)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val now = Date()
        val snapshot = WidgetDbReader.readSnapshot(context, WidgetDbReader.currentDateKey(now))
        for (appWidgetId in appWidgetIds) {
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            val views = LihuaWidgetProvider.buildResponsiveLargeViews(
                context = context,
                appWidgetId = appWidgetId,
                snapshot = snapshot,
                now = now,
                options = options
            )
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
        WidgetMidnightScheduler.scheduleNext(context, now.time)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        val now = Date()
        val snapshot = WidgetDbReader.readSnapshot(context, WidgetDbReader.currentDateKey(now))
        val views = LihuaWidgetProvider.buildResponsiveLargeViews(
            context = context,
            appWidgetId = appWidgetId,
            snapshot = snapshot,
            now = now,
            options = newOptions
        )
        appWidgetManager.updateAppWidget(appWidgetId, views)
    }
}
