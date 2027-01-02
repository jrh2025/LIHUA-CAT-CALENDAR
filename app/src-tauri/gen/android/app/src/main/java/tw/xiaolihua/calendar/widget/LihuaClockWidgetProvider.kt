package tw.xiaolihua.calendar.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import java.util.Calendar
import java.util.Date
import tw.xiaolihua.calendar.R

/**
 * 《小狸花陪你過日子》時間（鬧鐘）桌面小工具
 * 顯示原生 TextClock 即時時鐘、今日國農曆，以及下一個即將響鈴的鬧鐘或吃藥提醒。
 */
class LihuaClockWidgetProvider : AppWidgetProvider() {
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
        val snapshot = WidgetDbReader.readClockSnapshot(context, now.time)
        for (appWidgetId in appWidgetIds) {
            appWidgetManager.updateAppWidget(appWidgetId, buildViews(context, appWidgetId, snapshot, now))
        }
        WidgetMidnightScheduler.scheduleNext(context, now.time)
    }

    companion object {
        private val WEEK_NAMES = arrayOf("日", "一", "二", "三", "四", "五", "六")
        private const val REQUEST_CODE_BASE = 100_000

        /** 取得桌面已放置的時間小工具數量 */
        fun getPlacedCount(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            return manager.getAppWidgetIds(
                ComponentName(context, LihuaClockWidgetProvider::class.java)
            ).size
        }

        /** 立即更新所有時間小工具實例，回傳更新數量 */
        fun updateAll(context: Context, now: Date = Date()): Int {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, LihuaClockWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return 0
            val snapshot = WidgetDbReader.readClockSnapshot(context, now.time)
            for (id in ids) {
                manager.updateAppWidget(id, buildViews(context, id, snapshot, now))
            }
            return ids.size
        }

        /** 建立時間小工具 RemoteViews */
        fun buildViews(
            context: Context,
            appWidgetId: Int,
            snapshot: ClockWidgetSnapshot,
            now: Date = Date()
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lihua_clock)

            val cal = Calendar.getInstance().apply { time = now }
            val year = cal.get(Calendar.YEAR)
            val month = cal.get(Calendar.MONTH) + 1
            val day = cal.get(Calendar.DAY_OF_MONTH)
            val weekday = WEEK_NAMES[(cal.get(Calendar.DAY_OF_WEEK) - 1).coerceIn(0, 6)]
            views.setTextViewText(R.id.widget_clock_date, "${month}月${day}日・週$weekday")

            val lunarInfo = LunarCalendar.toLunar(year, month, day)
            if (lunarInfo != null) {
                views.setTextViewText(R.id.widget_clock_lunar, LunarCalendar.lunarLabel(lunarInfo))
                views.setViewVisibility(R.id.widget_clock_lunar, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.widget_clock_lunar, View.GONE)
            }

            views.setTextViewText(R.id.widget_clock_badge, "啟用 ${snapshot.enabledAlarmCount} 個")

            val next = snapshot.nextAlarm
            if (next != null) {
                views.setViewVisibility(R.id.widget_clock_empty, View.GONE)
                views.setViewVisibility(R.id.widget_clock_next_group, View.VISIBLE)
                views.setTextViewText(
                    R.id.widget_clock_next_when,
                    WidgetDbReader.formatNextAlarmWhen(next.triggerAtMs, now.time)
                )
                val labelText = if (next.isMedicine) "吃藥・${next.label}" else next.label
                views.setTextViewText(R.id.widget_clock_next_label, labelText)
                views.setTextViewText(
                    R.id.widget_clock_next_repeat,
                    WidgetDbReader.formatAlarmRepeatShort(next.daysOfWeek)
                )
                views.setImageViewResource(
                    R.id.widget_clock_cat,
                    if (next.isMedicine) R.drawable.widget_cat_jump else R.drawable.widget_cat_sit
                )
            } else {
                views.setViewVisibility(R.id.widget_clock_empty, View.VISIBLE)
                views.setViewVisibility(R.id.widget_clock_next_group, View.GONE)
                val emptyText = if (!snapshot.dbExists) {
                    "輕點開啟 App\n設定鬧鐘或吃藥提醒"
                } else {
                    "目前沒有開啟中的鬧鐘\n輕點新增鬧鐘或吃藥提醒"
                }
                views.setTextViewText(R.id.widget_clock_empty, emptyText)
                views.setImageViewResource(R.id.widget_clock_cat, R.drawable.widget_cat_sit)
            }

            views.setOnClickPendingIntent(
                R.id.widget_root,
                LihuaWidgetProvider.createTabLaunchPendingIntent(
                    context = context,
                    requestCode = REQUEST_CODE_BASE + appWidgetId,
                    tabId = "clock"
                )
            )
            return views
        }
    }
}
