package tw.xiaolihua.calendar.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle
import java.util.Date

/**
 * 《小狸花陪你過日子》2×2 緊湊版桌面小工具（M5 完整版）
 * 與 LihuaWidgetProvider 共用響應式繪製與跨午夜排程邏輯。
 */
class LihuaSmallWidgetProvider : AppWidgetProvider() {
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
            val views = LihuaWidgetProvider.buildResponsiveViews(
                context = context,
                appWidgetId = appWidgetId,
                snapshot = snapshot,
                now = now,
                options = options,
                defaultIsWide = false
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
        val views = LihuaWidgetProvider.buildResponsiveViews(
            context = context,
            appWidgetId = appWidgetId,
            snapshot = snapshot,
            now = now,
            options = newOptions,
            defaultIsWide = false
        )
        appWidgetManager.updateAppWidget(appWidgetId, views)
    }
}
