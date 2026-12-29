package tw.xiaolihua.calendar.widget

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Widget 讀取 SQLite 資料庫的快照結果（M5 前置 Spike 驗證用）
 */
data class WidgetSnapshot(
    val dbExists: Boolean,
    val dbPath: String,
    val eventCount: Int,
    val nextEventTitle: String?,
    val nextEventDate: String?,
    val nextEventTime: String?,
    val nextEventAllDay: Boolean,
    val statusMessage: String,
    val error: String?
)

/**
 * 原生 Kotlin 端 SQLite 唯讀讀取器
 * 依 tauri-plugin-sql 2.7.0 與 Tauri PathPlugin.kt 實作，Android（API 24+）實際資料庫位於
 * File(context.dataDir, "xiaolihua.db")。
 */
object WidgetDbReader {
    private const val DB_FILE_NAME = "xiaolihua.db"

    /** 取得目前本地日期字串（YYYY-MM-DD） */
    fun currentDateKey(now: Date = Date()): String {
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now)
    }

    /** 依序檢查可能的 SQLite 存放路徑，預設回傳 File(context.dataDir, "xiaolihua.db") */
    fun resolveDbFile(context: Context): File {
        val defaultDir = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            context.dataDir
        } else {
            File(context.applicationInfo.dataDir)
        }
        val candidates = listOf(
            File(defaultDir, DB_FILE_NAME),
            File(context.filesDir, DB_FILE_NAME),
            context.getDatabasePath(DB_FILE_NAME)
        )
        return candidates.firstOrNull { it.exists() } ?: candidates.first()
    }

    /** 以唯讀模式開啟 SQLite 並讀取未完成行程數與最近一筆行程 */
    fun readSnapshot(context: Context, todayKey: String = currentDateKey()): WidgetSnapshot {
        val dbFile = resolveDbFile(context)
        if (!dbFile.exists()) {
            return WidgetSnapshot(
                dbExists = false,
                dbPath = dbFile.absolutePath,
                eventCount = 0,
                nextEventTitle = null,
                nextEventDate = null,
                nextEventTime = null,
                nextEventAllDay = false,
                statusMessage = "尚未建立資料庫，請先開啟 App",
                error = null
            )
        }

        return try {
            SQLiteDatabase.openDatabase(
                dbFile.absolutePath,
                null,
                SQLiteDatabase.OPEN_READONLY
            ).use { db ->
                // 確認 events 資料表是否已由前端建立
                val tableExists = db.rawQuery(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'events' LIMIT 1",
                    null
                ).use { cursor -> cursor.moveToFirst() }

                if (!tableExists) {
                    return@use WidgetSnapshot(
                        dbExists = true,
                        dbPath = dbFile.absolutePath,
                        eventCount = 0,
                        nextEventTitle = null,
                        nextEventDate = null,
                        nextEventTime = null,
                        nextEventAllDay = false,
                        statusMessage = "資料庫存在，但尚未建立 events 表",
                        error = null
                    )
                }

                // 查詢未完成行程總數
                val count = db.rawQuery(
                    "SELECT COUNT(*) FROM events WHERE done = 0",
                    null
                ).use { cursor ->
                    if (cursor.moveToFirst()) cursor.getInt(0) else 0
                }

                // 優先查詢今天（含）以後第一筆未完成行程
                var title: String? = null
                var date: String? = null
                var startTime: String? = null
                var allDay = false

                db.rawQuery(
                    """
                    SELECT date, start_time, all_day, title
                    FROM events
                    WHERE done = 0 AND date >= ?
                    ORDER BY date ASC, all_day DESC, COALESCE(start_time, '') ASC
                    LIMIT 1
                    """.trimIndent(),
                    arrayOf(todayKey)
                ).use { cursor ->
                    if (cursor.moveToFirst()) {
                        date = cursor.getString(0)
                        startTime = if (cursor.isNull(1)) null else cursor.getString(1)
                        allDay = cursor.getInt(2) == 1
                        title = cursor.getString(3)
                    }
                }

                // 若未來無未完成行程，fallback 查最近更新的一筆紀錄以驗證讀寫通路
                if (title == null) {
                    db.rawQuery(
                        """
                        SELECT date, start_time, all_day, title
                        FROM events
                        ORDER BY updated_at DESC
                        LIMIT 1
                        """.trimIndent(),
                        null
                    ).use { cursor ->
                        if (cursor.moveToFirst()) {
                            date = cursor.getString(0)
                            startTime = if (cursor.isNull(1)) null else cursor.getString(1)
                            allDay = cursor.getInt(2) == 1
                            title = cursor.getString(3)
                        }
                    }
                }

                WidgetSnapshot(
                    dbExists = true,
                    dbPath = dbFile.absolutePath,
                    eventCount = count,
                    nextEventTitle = title,
                    nextEventDate = date,
                    nextEventTime = startTime,
                    nextEventAllDay = allDay,
                    statusMessage = "SQLite 正常・未完成 $count 筆",
                    error = null
                )
            }
        } catch (ex: Exception) {
            WidgetSnapshot(
                dbExists = dbFile.exists(),
                dbPath = dbFile.absolutePath,
                eventCount = 0,
                nextEventTitle = null,
                nextEventDate = null,
                nextEventTime = null,
                nextEventAllDay = false,
                statusMessage = "讀取 SQLite 失敗",
                error = ex.message ?: ex.javaClass.simpleName
            )
        }
    }

    /** 格式化單行行程顯示文字（供 RemoteViews 與單元測試共用） */
    fun formatEventLine(
        date: String,
        time: String?,
        allDay: Boolean,
        title: String,
        todayKey: String
    ): String {
        val datePart = if (date == todayKey) {
            "今天"
        } else if (date.length >= 10) {
            val month = date.substring(5, 7).trimStart('0').ifEmpty { "0" }
            val day = date.substring(8, 10).trimStart('0').ifEmpty { "0" }
            "$month/$day"
        } else {
            date
        }
        val timePart = if (allDay || time.isNullOrBlank()) "全天" else time
        val cleanTitle = title.trim()
        val displayTitle = if (cleanTitle.length > 24) {
            cleanTitle.take(24) + "…"
        } else {
            cleanTitle
        }
        return "$datePart $timePart $displayTitle"
    }

    /** 將字串跳脫並包成合法 JSON 字串值（null 回傳 null） */
    private fun jsonStr(value: String?): String {
        if (value == null) return "null"
        val sb = StringBuilder(value.length + 2)
        sb.append('"')
        for (ch in value) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> {
                    if (ch < ' ') sb.append(String.format(Locale.US, "\\u%04x", ch.code))
                    else sb.append(ch)
                }
            }
        }
        sb.append('"')
        return sb.toString()
    }

    /** 將快照結果轉為 JSON 字串，供 WebView 橋接診斷使用（純 Kotlin 實作以利 JVM 單元測試） */
    fun toJsonString(snapshot: WidgetSnapshot, updatedCount: Int? = null): String {
        val parts = mutableListOf(
            "\"dbExists\":${snapshot.dbExists}",
            "\"dbPath\":${jsonStr(snapshot.dbPath)}",
            "\"eventCount\":${snapshot.eventCount}",
            "\"nextEventTitle\":${jsonStr(snapshot.nextEventTitle)}",
            "\"nextEventDate\":${jsonStr(snapshot.nextEventDate)}",
            "\"nextEventTime\":${jsonStr(snapshot.nextEventTime)}",
            "\"nextEventAllDay\":${snapshot.nextEventAllDay}",
            "\"statusMessage\":${jsonStr(snapshot.statusMessage)}",
            "\"error\":${jsonStr(snapshot.error)}"
        )
        if (updatedCount != null) {
            parts.add("\"updatedCount\":$updatedCount")
        }
        return "{${parts.joinToString(",")}}"
    }
}
