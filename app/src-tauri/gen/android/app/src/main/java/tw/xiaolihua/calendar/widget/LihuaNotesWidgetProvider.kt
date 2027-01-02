package tw.xiaolihua.calendar.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import tw.xiaolihua.calendar.R

/**
 * 《小狸花陪你過日子》記事本桌面小工具
 * 顯示置頂與最新編輯的最多 3 則記事及核取清單完成進度。
 */
class LihuaNotesWidgetProvider : AppWidgetProvider() {
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        WidgetMidnightScheduler.scheduleNext(context)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val snapshot = WidgetDbReader.readNotesSnapshot(context)
        for (appWidgetId in appWidgetIds) {
            appWidgetManager.updateAppWidget(appWidgetId, buildViews(context, appWidgetId, snapshot))
        }
    }

    companion object {
        private const val REQUEST_CODE_BASE = 200_000

        /** 取得桌面已放置的記事小工具數量 */
        fun getPlacedCount(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            return manager.getAppWidgetIds(
                ComponentName(context, LihuaNotesWidgetProvider::class.java)
            ).size
        }

        /** 立即更新所有記事小工具實例，回傳更新數量 */
        fun updateAll(context: Context): Int {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(
                ComponentName(context, LihuaNotesWidgetProvider::class.java)
            )
            if (ids.isEmpty()) return 0
            val snapshot = WidgetDbReader.readNotesSnapshot(context)
            for (id in ids) {
                manager.updateAppWidget(id, buildViews(context, id, snapshot))
            }
            return ids.size
        }

        /** 建立記事小工具 RemoteViews */
        fun buildViews(
            context: Context,
            appWidgetId: Int,
            snapshot: NotesWidgetSnapshot
        ): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_lihua_notes)
            views.setTextViewText(R.id.widget_notes_count, "共 ${snapshot.totalCount} 則")

            val rowIds = intArrayOf(
                R.id.widget_note_row_1,
                R.id.widget_note_row_2,
                R.id.widget_note_row_3
            )
            val badgeIds = intArrayOf(
                R.id.widget_note_row_1_badge,
                R.id.widget_note_row_2_badge,
                R.id.widget_note_row_3_badge
            )
            val titleIds = intArrayOf(
                R.id.widget_note_row_1_title,
                R.id.widget_note_row_2_title,
                R.id.widget_note_row_3_title
            )
            val previewIds = intArrayOf(
                R.id.widget_note_row_1_preview,
                R.id.widget_note_row_2_preview,
                R.id.widget_note_row_3_preview
            )

            val items = snapshot.items.take(3)
            if (items.isEmpty()) {
                val emptyText = if (!snapshot.dbExists) {
                    "輕點開啟 App 記下重要想法"
                } else {
                    "還沒有記事，輕點記下重要想法"
                }
                views.setTextViewText(R.id.widget_notes_empty, emptyText)
                views.setViewVisibility(R.id.widget_notes_empty, View.VISIBLE)
                for (rowId in rowIds) {
                    views.setViewVisibility(rowId, View.GONE)
                }
            } else {
                views.setViewVisibility(R.id.widget_notes_empty, View.GONE)
                for (i in 0 until 3) {
                    val note = items.getOrNull(i)
                    if (note != null) {
                        views.setViewVisibility(rowIds[i], View.VISIBLE)
                        views.setTextViewText(titleIds[i], note.title)

                        val badgeText = when {
                            note.pinned && note.mode == "checklist" && note.checklistTotal > 0 ->
                                "置頂 ${note.checklistDone}/${note.checklistTotal}"
                            note.pinned -> "置頂"
                            note.mode == "checklist" && note.checklistTotal > 0 ->
                                "${note.checklistDone}/${note.checklistTotal}"
                            else -> ""
                        }
                        if (badgeText.isNotEmpty()) {
                            views.setTextViewText(badgeIds[i], badgeText)
                            views.setViewVisibility(badgeIds[i], View.VISIBLE)
                        } else {
                            views.setViewVisibility(badgeIds[i], View.GONE)
                        }

                        if (note.preview.isNotBlank()) {
                            views.setTextViewText(previewIds[i], note.preview)
                            views.setViewVisibility(previewIds[i], View.VISIBLE)
                        } else {
                            views.setViewVisibility(previewIds[i], View.GONE)
                        }
                    } else {
                        views.setViewVisibility(rowIds[i], View.GONE)
                    }
                }
            }

            views.setOnClickPendingIntent(
                R.id.widget_root,
                LihuaWidgetProvider.createTabLaunchPendingIntent(
                    context = context,
                    requestCode = REQUEST_CODE_BASE + appWidgetId,
                    tabId = "notes"
                )
            )
            return views
        }
    }
}
