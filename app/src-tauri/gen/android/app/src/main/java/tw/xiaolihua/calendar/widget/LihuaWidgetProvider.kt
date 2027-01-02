package tw.xiaolihua.calendar.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import tw.xiaolihua.calendar.MainActivity
import tw.xiaolihua.calendar.R
import tw.xiaolihua.calendar.reminder.ReminderScheduler
import java.util.Calendar
import java.util.Date

/**
 * 《小狸花陪你過日子》4×2 桌面小工具（M5 完整版）
 * 顯示今日國曆、農曆、假日標籤、天氣貓咪、精簡天氣膠囊與最多 3 筆可個別點擊的未來行程。
 * 支援 API 31+ 響應式縮放切換 2×2／4×2，以及 API < 31 依尺寸選項切換。
 */
class LihuaWidgetProvider : AppWidgetProvider() {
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
            val views = buildResponsiveViews(
                context = context,
                appWidgetId = appWidgetId,
                snapshot = snapshot,
                now = now,
                options = options,
                defaultIsWide = true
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
        val views = buildResponsiveViews(
            context = context,
            appWidgetId = appWidgetId,
            snapshot = snapshot,
            now = now,
            options = newOptions,
            defaultIsWide = true
        )
        appWidgetManager.updateAppWidget(appWidgetId, views)
    }

    companion object {
        private val WEEK_NAMES = arrayOf("日", "一", "二", "三", "四", "五", "六")
        private const val WIDE_THRESHOLD_DP = 210

        /** 取得目前桌面上實際已放置的所有小工具總數量（日曆 3 款＋時間／記事／計步 3 款） */
        fun getPlacedCount(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            val wideIds = manager.getAppWidgetIds(
                ComponentName(context, LihuaWidgetProvider::class.java)
            )
            val smallIds = manager.getAppWidgetIds(
                ComponentName(context, LihuaSmallWidgetProvider::class.java)
            )
            val largeIds = manager.getAppWidgetIds(
                ComponentName(context, LihuaLargeWidgetProvider::class.java)
            )
            return wideIds.size + smallIds.size + largeIds.size +
                LihuaClockWidgetProvider.getPlacedCount(context) +
                LihuaNotesWidgetProvider.getPlacedCount(context) +
                LihuaStepsWidgetProvider.getPlacedCount(context)
        }

        /** 相容舊呼叫入口：更新所有桌面小工具實例 */
        fun triggerUpdate(context: Context): Int {
            return triggerAllUpdates(context)
        }

        /** 主動觸發所有已放置的日曆（2×2／4×2／5×3）與功能（時間／記事／計步）小工具重新繪製，回傳總更新數量 */
        fun triggerAllUpdates(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            val now = Date()
            val todayKey = WidgetDbReader.currentDateKey(now)
            val wideIds = manager.getAppWidgetIds(
                ComponentName(context, LihuaWidgetProvider::class.java)
            )
            val smallIds = manager.getAppWidgetIds(
                ComponentName(context, LihuaSmallWidgetProvider::class.java)
            )
            val largeIds = manager.getAppWidgetIds(
                ComponentName(context, LihuaLargeWidgetProvider::class.java)
            )
            var updatedCount = 0

            if (wideIds.isNotEmpty() || smallIds.isNotEmpty() || largeIds.isNotEmpty()) {
                val snapshot = WidgetDbReader.readSnapshot(context, todayKey)
                for (id in wideIds) {
                    val options = manager.getAppWidgetOptions(id)
                    manager.updateAppWidget(
                        id,
                        buildResponsiveViews(context, id, snapshot, now, options, defaultIsWide = true)
                    )
                }
                for (id in smallIds) {
                    val options = manager.getAppWidgetOptions(id)
                    manager.updateAppWidget(
                        id,
                        buildResponsiveViews(context, id, snapshot, now, options, defaultIsWide = false)
                    )
                }
                for (id in largeIds) {
                    val options = manager.getAppWidgetOptions(id)
                    manager.updateAppWidget(
                        id,
                        buildResponsiveLargeViews(context, id, snapshot, now, options)
                    )
                }
                updatedCount += wideIds.size + smallIds.size + largeIds.size
            }

            updatedCount += LihuaClockWidgetProvider.updateAll(context, now)
            updatedCount += LihuaNotesWidgetProvider.updateAll(context)
            updatedCount += LihuaStepsWidgetProvider.updateAll(context, todayKey)
            return updatedCount
        }

        /** 依 API 等級與目前寬度建立響應式 RemoteViews */
        fun buildResponsiveViews(
            context: Context,
            appWidgetId: Int,
            snapshot: WidgetSnapshot,
            now: Date,
            options: Bundle?,
            defaultIsWide: Boolean
        ): RemoteViews {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val smallViews = buildSmallViews(context, appWidgetId, snapshot, now)
                val wideViews = buildWideViews(context, appWidgetId, snapshot, now)
                RemoteViews(
                    mapOf(
                        SizeF(110f, 110f) to smallViews,
                        SizeF(230f, 110f) to wideViews
                    )
                )
            } else {
                val minWidth = options?.getInt(
                    AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,
                    if (defaultIsWide) 250 else 110
                ) ?: if (defaultIsWide) 250 else 110
                if (minWidth >= WIDE_THRESHOLD_DP) {
                    buildWideViews(context, appWidgetId, snapshot, now)
                } else {
                    buildSmallViews(context, appWidgetId, snapshot, now)
                }
            }
        }

        /** 建立 2×2 緊湊版面 */
        fun buildSmallViews(
            context: Context,
            appWidgetId: Int,
            snapshot: WidgetSnapshot,
            now: Date
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lihua_2x2)
            val todayKey = WidgetDbReader.currentDateKey(now)
            bindDateHeaderAndCat(views, snapshot, now)
            views.setOnClickPendingIntent(
                R.id.widget_root,
                createLaunchPendingIntent(context, appWidgetId * 16, todayKey)
            )
            return views
        }

        /** 建立 5×3 大字護眼版響應式 RemoteViews（API 31+ 依尺寸自動切換 2×2／4×2／5×3） */
        fun buildResponsiveLargeViews(
            context: Context,
            appWidgetId: Int,
            snapshot: WidgetSnapshot,
            now: Date,
            options: Bundle?
        ): RemoteViews {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val smallViews = buildSmallViews(context, appWidgetId, snapshot, now)
                val wideViews = buildWideViews(context, appWidgetId, snapshot, now)
                val largeViews = buildLargeViews(context, appWidgetId, snapshot, now)
                RemoteViews(
                    mapOf(
                        SizeF(110f, 110f) to smallViews,
                        SizeF(230f, 110f) to wideViews,
                        SizeF(270f, 165f) to largeViews
                    )
                )
            } else {
                val minWidth = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 280) ?: 280
                val minHeight = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180) ?: 180
                when {
                    minWidth < WIDE_THRESHOLD_DP -> buildSmallViews(context, appWidgetId, snapshot, now)
                    minHeight >= 150 -> buildLargeViews(context, appWidgetId, snapshot, now)
                    else -> buildWideViews(context, appWidgetId, snapshot, now)
                }
            }
        }

        /** 建立 4×2 寬版面（含天氣膠囊與最多 3 筆獨立點擊行程） */
        fun buildWideViews(
            context: Context,
            appWidgetId: Int,
            snapshot: WidgetSnapshot,
            now: Date
        ): RemoteViews {
            return bindWideContent(context, R.layout.widget_lihua_spike, appWidgetId, snapshot, now)
        }

        /** 建立 5×3 大字護眼版面（與 4×2 同內容、全面放大字級與間距） */
        fun buildLargeViews(
            context: Context,
            appWidgetId: Int,
            snapshot: WidgetSnapshot,
            now: Date
        ): RemoteViews {
            return bindWideContent(context, R.layout.widget_lihua_5x3, appWidgetId, snapshot, now)
        }

        private fun bindWideContent(
            context: Context,
            layoutResId: Int,
            appWidgetId: Int,
            snapshot: WidgetSnapshot,
            now: Date
        ): RemoteViews {
            val views = RemoteViews(context.packageName, layoutResId)
            val todayKey = WidgetDbReader.currentDateKey(now)
            val tomorrowKey = WidgetDbReader.tomorrowDateKey(now)
            bindDateHeaderAndCat(views, snapshot, now)

            // 精簡天氣膠囊（例：「台南 24°」）
            val weatherChip = WidgetDbReader.formatWeatherChip(snapshot.weather)
            if (weatherChip != null) {
                views.setTextViewText(R.id.widget_weather, weatherChip)
                views.setViewVisibility(R.id.widget_weather, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.widget_weather, View.GONE)
            }

            // 右欄：最多 3 筆未來未完成行程，點擊可跳至該行程日期
            val rowIds = intArrayOf(R.id.widget_row_1, R.id.widget_row_2, R.id.widget_row_3)
            val timeIds = intArrayOf(
                R.id.widget_row_1_time,
                R.id.widget_row_2_time,
                R.id.widget_row_3_time
            )
            val titleIds = intArrayOf(
                R.id.widget_row_1_title,
                R.id.widget_row_2_title,
                R.id.widget_row_3_title
            )

            val events = snapshot.upcomingEvents.take(3)
            if (events.isEmpty()) {
                val emptyText = if (!snapshot.dbExists) {
                    "輕點開啟 App 開始陪伴"
                } else {
                    "今天沒有行程，陪小狸花曬太陽"
                }
                views.setTextViewText(R.id.widget_empty, emptyText)
                views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
                for (rowId in rowIds) {
                    views.setViewVisibility(rowId, View.GONE)
                }
            } else {
                views.setViewVisibility(R.id.widget_empty, View.GONE)
                for (i in 0 until 3) {
                    val item = events.getOrNull(i)
                    if (item != null) {
                        val whenText = WidgetDbReader.formatEventShortWhen(
                            date = item.date,
                            time = item.startTime,
                            allDay = item.allDay,
                            todayKey = todayKey,
                            tomorrowKey = tomorrowKey
                        )
                        views.setTextViewText(timeIds[i], whenText)
                        views.setTextViewText(titleIds[i], item.title.trim())
                        views.setViewVisibility(rowIds[i], View.VISIBLE)
                        views.setOnClickPendingIntent(
                            rowIds[i],
                            createLaunchPendingIntent(context, appWidgetId * 16 + (i + 1), item.date)
                        )
                    } else {
                        views.setViewVisibility(rowIds[i], View.GONE)
                    }
                }
            }

            // 根容器點擊開啟今日
            views.setOnClickPendingIntent(
                R.id.widget_root,
                createLaunchPendingIntent(context, appWidgetId * 16, todayKey)
            )
            return views
        }

        private fun bindDateHeaderAndCat(
            views: RemoteViews,
            snapshot: WidgetSnapshot,
            now: Date
        ) {
            val cal = Calendar.getInstance().apply { time = now }
            val year = cal.get(Calendar.YEAR)
            val month = cal.get(Calendar.MONTH) + 1
            val day = cal.get(Calendar.DAY_OF_MONTH)
            val weekday = WEEK_NAMES[(cal.get(Calendar.DAY_OF_WEEK) - 1).coerceIn(0, 6)]

            views.setTextViewText(R.id.widget_day, day.toString())
            views.setTextViewText(R.id.widget_month_week, "${month}月・週$weekday")

            val lunarInfo = LunarCalendar.toLunar(year, month, day)
            if (lunarInfo != null) {
                views.setTextViewText(R.id.widget_lunar, LunarCalendar.lunarLabel(lunarInfo))
                views.setViewVisibility(R.id.widget_lunar, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.widget_lunar, View.GONE)
            }

            val holiday = snapshot.todayHoliday
            if (holiday != null && holiday.name.isNotBlank()) {
                views.setTextViewText(R.id.widget_holiday, holiday.name)
                views.setViewVisibility(R.id.widget_holiday, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.widget_holiday, View.GONE)
            }

            val catRes = when (WidgetDbReader.selectWidgetCatKey(snapshot.weather)) {
                "roll" -> R.drawable.widget_cat_roll
                "stretch" -> R.drawable.widget_cat_stretch
                "jump" -> R.drawable.widget_cat_jump
                else -> R.drawable.widget_cat_sit
            }
            views.setImageViewResource(R.id.widget_cat_icon, catRes)
        }

        private fun createLaunchPendingIntent(
            context: Context,
            requestCode: Int,
            dateKey: String
        ): PendingIntent {
            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(ReminderScheduler.EXTRA_LAUNCH_DATE, dateKey)
            }
            return PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        /** 建立開啟指定分頁（clock / notes / steps）的 PendingIntent，供三款功能小工具共用 */
        fun createTabLaunchPendingIntent(
            context: Context,
            requestCode: Int,
            tabId: String
        ): PendingIntent {
            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(tw.xiaolihua.calendar.alarm.AlarmScheduler.EXTRA_LAUNCH_TAB, tabId)
            }
            return PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }
    }
}
