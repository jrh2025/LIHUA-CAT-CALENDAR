package tw.xiaolihua.calendar.widget

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt
import tw.xiaolihua.calendar.NativeBaseEvent
import tw.xiaolihua.calendar.NativeEventOverride
import tw.xiaolihua.calendar.RecurrenceExpander

/** 單筆小工具行程項目（M5 完整版 4×2 顯示與個別點擊用） */
data class WidgetEventItem(
    val id: String,
    val date: String,
    val startTime: String?,
    val allDay: Boolean,
    val title: String
)

/** 小工具精簡天氣摘要（讀取 weather_cache） */
data class WidgetWeatherSummary(
    val city: String,
    val temp: Double,
    val code: Int
)

/** 今日國定假日或紀念日資訊（讀取 holidays 表） */
data class WidgetHolidayInfo(
    val name: String,
    val type: String,
    val isHoliday: Boolean
)

/**
 * Widget 讀取 SQLite 資料庫的完整快照結果（保留 M5 前置 Spike 診斷欄位）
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
    val error: String?,
    val upcomingEvents: List<WidgetEventItem> = emptyList(),
    val todayHoliday: WidgetHolidayInfo? = null,
    val weather: WidgetWeatherSummary? = null
)

/**
 * 原生 Kotlin 端 SQLite 唯讀讀取器（M5 完整版）
 * 依 tauri-plugin-sql 2.7.0 與 Tauri PathPlugin.kt 實作，Android（API 24+）實際資料庫位於
 * File(context.dataDir, "xiaolihua.db")。
 */
object WidgetDbReader {
    private const val DB_FILE_NAME = "xiaolihua.db"
    const val DEFAULT_CITY = "台南"
    const val COLD_TEMP_THRESHOLD_C = 12.0

    private val CURRENT_BLOCK_REGEX = Regex("\"current\"\\s*:\\s*\\{([^}]*)\\}")
    private val TEMP_REGEX = Regex("\"temp\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)")
    private val CODE_REGEX = Regex("\"code\"\\s*:\\s*(-?\\d+)")

    /** 取得目前本地日期字串（YYYY-MM-DD） */
    fun currentDateKey(now: Date = Date()): String {
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now)
    }

    /** 取得明日日期字串（YYYY-MM-DD），供行程顯示「明天」判斷 */
    fun tomorrowDateKey(now: Date = Date()): String {
        val cal = Calendar.getInstance().apply {
            time = now
            add(Calendar.DAY_OF_YEAR, 1)
        }
        return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(cal.time)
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

    private fun hasTable(db: SQLiteDatabase, tableName: String): Boolean {
        return db.rawQuery(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
            arrayOf(tableName)
        ).use { cursor -> cursor.moveToFirst() }
    }

    /** 以唯讀模式開啟 SQLite，讀取最多 3 筆未來未完成行程、今日假日與天氣快取 */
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
                if (!hasTable(db, "events")) {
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

                // 查詢未來 180 天內的單次與循環未完成行程（含單日覆寫展開），最多取前 3 筆
                val rangeEndCal = Calendar.getInstance().apply {
                    val parts = todayKey.split("-")
                    if (parts.size == 3) {
                        clear()
                        set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt())
                    }
                    add(Calendar.DAY_OF_YEAR, 180)
                }
                val rangeEndKey = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(rangeEndCal.time)

                val overrides = mutableMapOf<String, NativeEventOverride>()
                if (hasTable(db, "event_overrides")) {
                    db.rawQuery(
                        """
                        SELECT event_id, occurrence_date, status, title, start_time, end_time, all_day, reminder_minutes
                        FROM event_overrides
                        WHERE occurrence_date >= ? AND occurrence_date <= ?
                        """.trimIndent(),
                        arrayOf(todayKey, rangeEndKey)
                    ).use { cursor ->
                        while (cursor.moveToNext()) {
                            val ov = NativeEventOverride(
                                eventId = cursor.getString(0),
                                occurrenceDate = cursor.getString(1),
                                status = cursor.getString(2),
                                title = if (cursor.isNull(3)) null else cursor.getString(3),
                                startTime = if (cursor.isNull(4)) null else cursor.getString(4),
                                endTime = if (cursor.isNull(5)) null else cursor.getString(5),
                                allDay = if (cursor.isNull(6)) null else cursor.getInt(6) == 1,
                                reminderMinutes = if (cursor.isNull(7)) null else cursor.getInt(7)
                            )
                            overrides[RecurrenceExpander.overrideKey(ov.eventId, ov.occurrenceDate)] = ov
                        }
                    }
                }

                val expandedList = mutableListOf<WidgetEventItem>()
                db.rawQuery(
                    """
                    SELECT id, date, start_time, all_day, title, done, recurrence
                    FROM events
                    WHERE (recurrence IS NULL AND done = 0 AND date >= ?)
                       OR (recurrence IS NOT NULL AND date <= ?)
                    ORDER BY date ASC, all_day DESC, COALESCE(start_time, '') ASC
                    """.trimIndent(),
                    arrayOf(todayKey, rangeEndKey)
                ).use { cursor ->
                    while (cursor.moveToNext()) {
                        val base = NativeBaseEvent(
                            id = cursor.getString(0),
                            date = cursor.getString(1),
                            startTime = if (cursor.isNull(2)) null else cursor.getString(2),
                            allDay = cursor.getInt(3) == 1,
                            title = cursor.getString(4),
                            done = cursor.getInt(5) == 1,
                            reminderMinutes = null,
                            recurrenceJson = if (cursor.isNull(6)) null else cursor.getString(6)
                        )
                        val occs = RecurrenceExpander.expand(base, todayKey, rangeEndKey, overrides)
                        for (occ in occs) {
                            if (!occ.done) {
                                expandedList.add(
                                    WidgetEventItem(
                                        id = if (base.recurrenceJson != null) "${occ.id}@${occ.date}" else occ.id,
                                        date = occ.date,
                                        startTime = occ.startTime,
                                        allDay = occ.allDay,
                                        title = occ.title
                                    )
                                )
                            }
                        }
                    }
                }
                val upcoming = expandedList
                    .sortedWith(
                        compareBy<WidgetEventItem> { it.date }
                            .thenByDescending { it.allDay }
                            .thenBy { it.startTime ?: "" }
                    )
                    .take(3)

                val firstUpcoming = upcoming.firstOrNull()
                // 若未來無未完成行程，診斷欄位 fallback 查最近更新的一筆紀錄以利驗證讀寫通路
                var diagTitle = firstUpcoming?.title
                var diagDate = firstUpcoming?.date
                var diagTime = firstUpcoming?.startTime
                var diagAllDay = firstUpcoming?.allDay ?: false

                if (diagTitle == null) {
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
                            diagDate = cursor.getString(0)
                            diagTime = if (cursor.isNull(1)) null else cursor.getString(1)
                            diagAllDay = cursor.getInt(2) == 1
                            diagTitle = cursor.getString(3)
                        }
                    }
                }

                // 查詢今日假日資訊
                val todayHoliday = if (hasTable(db, "holidays")) {
                    db.rawQuery(
                        "SELECT name, type, is_holiday FROM holidays WHERE date = ? LIMIT 1",
                        arrayOf(todayKey)
                    ).use { cursor ->
                        if (cursor.moveToFirst()) {
                            WidgetHolidayInfo(
                                name = cursor.getString(0),
                                type = cursor.getString(1),
                                isHoliday = cursor.getInt(2) == 1
                            )
                        } else null
                    }
                } else null

                // 查詢設定的預設城市並讀取天氣快取
                var weatherCity = DEFAULT_CITY
                if (hasTable(db, "settings")) {
                    db.rawQuery(
                        "SELECT value FROM settings WHERE key = 'weather_city' LIMIT 1",
                        null
                    ).use { cursor ->
                        if (cursor.moveToFirst()) {
                            val raw = cursor.getString(0)?.trim().orEmpty()
                            val unquoted = raw.removeSurrounding("\"").trim()
                            if (unquoted.isNotEmpty()) {
                                weatherCity = unquoted
                            }
                        }
                    }
                }

                val weather = if (hasTable(db, "weather_cache")) {
                    db.rawQuery(
                        "SELECT payload FROM weather_cache WHERE city = ? LIMIT 1",
                        arrayOf(weatherCity)
                    ).use { cursor ->
                        if (cursor.moveToFirst()) {
                            parseWeatherSummary(weatherCity, cursor.getString(0))
                        } else null
                    }
                } else null

                WidgetSnapshot(
                    dbExists = true,
                    dbPath = dbFile.absolutePath,
                    eventCount = count,
                    nextEventTitle = diagTitle,
                    nextEventDate = diagDate,
                    nextEventTime = diagTime,
                    nextEventAllDay = diagAllDay,
                    statusMessage = "SQLite 正常・未完成 $count 筆",
                    error = null,
                    upcomingEvents = upcoming,
                    todayHoliday = todayHoliday,
                    weather = weather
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

    /**
     * 解析 weather_cache.payload 內之 parsed JSON（純 Kotlin，不依賴 org.json 以利 JVM 單元測試）
     * 格式範例：{"city":"台南","current":{"temp":23.6,"apparentTemp":23.2,"humidity":61,"code":1,"windSpeed":15.7},"daily":[...]}
     */
    fun parseWeatherSummary(city: String, payloadJson: String?): WidgetWeatherSummary? {
        if (payloadJson.isNullOrBlank()) return null
        val currentMatch = CURRENT_BLOCK_REGEX.find(payloadJson) ?: return null
        val block = currentMatch.groupValues[1]
        val temp = TEMP_REGEX.find(block)?.groupValues?.get(1)?.toDoubleOrNull() ?: return null
        val code = CODE_REGEX.find(block)?.groupValues?.get(1)?.toIntOrNull() ?: return null
        return WidgetWeatherSummary(city = city, temp = temp, code = code)
    }

    /**
     * 依天氣挑選小工具貓咪姿勢資源鍵（與 M4 冷天閾值 12°C 對齊）
     * 回傳：roll（縮成一團）、stretch（曬太陽伸懶腰）、jump（雪花跳跳）、sit（一般坐姿）
     */
    fun selectWidgetCatKey(weather: WidgetWeatherSummary?): String {
        if (weather == null) return "sit"
        if (weather.temp <= COLD_TEMP_THRESHOLD_C) return "roll"
        return when (weather.code) {
            0, 1 -> "stretch"
            in 71..77, 85, 86 -> "jump"
            else -> "sit"
        }
    }

    /** WMO 代碼轉簡短繁中天氣文字 */
    fun weatherLabelForCode(code: Int): String {
        return when (code) {
            0 -> "晴天"
            1 -> "晴時多雲"
            2 -> "多雲"
            3 -> "陰天"
            45, 48 -> "有霧"
            in 51..57 -> "毛毛雨"
            in 61..67 -> "下雨"
            in 71..77 -> "下雪"
            in 80..82 -> "陣雨"
            85, 86 -> "陣雪"
            in 95..99 -> "雷雨"
            else -> "多雲"
        }
    }

    /** 格式化小工具精簡天氣標籤（例：「台南 24°」或「永康區 24°」） */
    fun formatWeatherChip(weather: WidgetWeatherSummary?): String? {
        if (weather == null) return null
        val shortName = if (weather.city.contains("・")) {
            weather.city.substringAfter("・").trim().ifEmpty { weather.city }
        } else {
            weather.city
        }
        return "$shortName ${weather.temp.roundToInt()}°"
    }

    /** 格式化單列行程的時間前綴（例：「今天 09:30」、「明天 全天」、「1/5 14:00」） */
    fun formatEventShortWhen(
        date: String,
        time: String?,
        allDay: Boolean,
        todayKey: String,
        tomorrowKey: String
    ): String {
        val datePart = when {
            date == todayKey -> "今天"
            date == tomorrowKey -> "明天"
            date.length >= 10 -> {
                val month = date.substring(5, 7).trimStart('0').ifEmpty { "0" }
                val day = date.substring(8, 10).trimStart('0').ifEmpty { "0" }
                "$month/$day"
            }
            else -> date
        }
        val timePart = if (allDay || time.isNullOrBlank()) "全天" else time
        return "$datePart $timePart"
    }

    /** 格式化單行行程顯示文字（供診斷與單元測試共用） */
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
            "\"upcomingCount\":${snapshot.upcomingEvents.size}",
            "\"weatherChip\":${jsonStr(formatWeatherChip(snapshot.weather))}",
            "\"statusMessage\":${jsonStr(snapshot.statusMessage)}",
            "\"error\":${jsonStr(snapshot.error)}"
        )
        if (updatedCount != null) {
            parts.add("\"updatedCount\":$updatedCount")
        }
        return "{${parts.joinToString(",")}}"
    }
}
