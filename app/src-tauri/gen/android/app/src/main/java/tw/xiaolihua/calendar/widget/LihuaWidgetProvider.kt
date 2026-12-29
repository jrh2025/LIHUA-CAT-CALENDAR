package tw.xiaolihua.calendar.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import tw.xiaolihua.calendar.MainActivity
import tw.xiaolihua.calendar.R
import java.util.Calendar

/**
 * 《小狸花陪你過日子》桌面小工具（M5 SQLite 讀取前置 Spike）
 */
class LihuaWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val snapshot = WidgetDbReader.readSnapshot(context)
        val todayKey = WidgetDbReader.currentDateKey()
        for (appWidgetId in appWidgetIds) {
            val views = buildRemoteViews(context, snapshot, todayKey)
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }

    companion object {
        private val WEEK_NAMES = arrayOf("日", "一", "二", "三", "四", "五", "六")

        /** 主動觸發所有已放置的小工具實例重新繪製，回傳更新數量 */
        fun triggerUpdate(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, LihuaWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isNotEmpty()) {
                val snapshot = WidgetDbReader.readSnapshot(context)
                val todayKey = WidgetDbReader.currentDateKey()
                for (id in ids) {
                    manager.updateAppWidget(id, buildRemoteViews(context, snapshot, todayKey))
                }
            }
            return ids.size
        }

        private fun buildRemoteViews(
            context: Context,
            snapshot: WidgetSnapshot,
            todayKey: String
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lihua_spike)

            // 左欄：今天國曆日期
            val cal = Calendar.getInstance()
            val month = cal.get(Calendar.MONTH) + 1
            val day = cal.get(Calendar.DAY_OF_MONTH)
            val weekday = WEEK_NAMES[(cal.get(Calendar.DAY_OF_WEEK) - 1).coerceIn(0, 6)]
            views.setTextViewText(R.id.widget_day, day.toString())
            views.setTextViewText(R.id.widget_month_week, "${month}月・週$weekday")

            // 右欄：從 SQLite 讀出的行程與狀態
            val eventText = if (snapshot.nextEventTitle != null && snapshot.nextEventDate != null) {
                WidgetDbReader.formatEventLine(
                    date = snapshot.nextEventDate,
                    time = snapshot.nextEventTime,
                    allDay = snapshot.nextEventAllDay,
                    title = snapshot.nextEventTitle,
                    todayKey = todayKey
                )
            } else {
                "今天沒有行程，陪小狸花曬太陽"
            }
            views.setTextViewText(R.id.widget_event_text, eventText)

            val statusText = if (snapshot.error != null) {
                "${snapshot.statusMessage}：${snapshot.error}"
            } else {
                snapshot.statusMessage
            }
            views.setTextViewText(R.id.widget_status_text, statusText)

            // 點擊小工具開啟主畫面
            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

            return views
        }
    }
}
