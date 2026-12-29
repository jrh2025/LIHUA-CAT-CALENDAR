package tw.xiaolihua.calendar

import java.util.Calendar
import java.util.TimeZone

/** Android CalendarContract 所需的起訖毫秒時間區間 */
data class CalendarTimeRange(
    val beginMillis: Long,
    val endMillis: Long,
    val allDay: Boolean
)

/**
 * 零權限檔案分享與系統日曆 Intent 純 Kotlin 計算輔助類別（M6＋方案 A）
 */
object CalendarIntentHelper {
    private val DATE_RE = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$")
    private val TIME_RE = Regex("^([01]\\d|2[0-3]):([0-5]\\d)$")
    private val SAFE_NAME_RE = Regex("[^A-Za-z0-9._-]")
    private val UTC_ZONE: TimeZone = TimeZone.getTimeZone("UTC")

    /**
     * 淨化匯出檔名，阻擋路徑穿越（..、/、\）與異常字元，僅允許 .json 或 .ics 副檔名
     */
    fun sanitizeExportFilename(rawName: String): String {
        val base = rawName.substringAfterLast('/').substringAfterLast('\\').trim()
        val replaced = SAFE_NAME_RE.replace(base, "_").replace("..", "_")
        val trimmed = replaced.trimStart('.', '_').ifEmpty { "xiaolihua-export.json" }
        val lower = trimmed.lowercase()
        val withExt = if (lower.endsWith(".json") || lower.endsWith(".ics")) {
            trimmed
        } else {
            "$trimmed.json"
        }
        return if (withExt.length > 80) {
            val ext = withExt.substringAfterLast('.')
            val stem = withExt.substringBeforeLast('.').take(80 - ext.length - 1)
            "$stem.$ext"
        } else {
            withExt
        }
    }

    /**
     * 計算 CalendarContract ACTION_INSERT 所需的起訖毫秒數
     * - 全天行程：依 Android CalendarContract 規範使用 UTC 午夜至隔日 UTC 午夜（避免跨時區偏一天）
     * - 時段行程：使用本地時區；無結束時間或結束時間不晚於開始時間時預設 +1 小時
     */
    fun computeCalendarTimes(
        dateKey: String,
        startTime: String?,
        endTime: String?,
        allDay: Boolean,
        zone: TimeZone = TimeZone.getDefault()
    ): CalendarTimeRange? {
        val dm = DATE_RE.matchEntire(dateKey.trim()) ?: return null
        val year = dm.groupValues[1].toIntOrNull() ?: return null
        val month = dm.groupValues[2].toIntOrNull() ?: return null
        val day = dm.groupValues[3].toIntOrNull() ?: return null
        if (year !in 1900..2100 || month !in 1..12 || day !in 1..31) return null

        if (allDay) {
            val startCal = Calendar.getInstance(UTC_ZONE).apply {
                isLenient = false
                clear()
                set(year, month - 1, day, 0, 0, 0)
                set(Calendar.MILLISECOND, 0)
            }
            return try {
                val begin = startCal.timeInMillis
                startCal.add(Calendar.DAY_OF_YEAR, 1)
                val end = startCal.timeInMillis
                CalendarTimeRange(beginMillis = begin, endMillis = end, allDay = true)
            } catch (_: IllegalArgumentException) {
                null
            }
        }

        val startStr = startTime?.trim().orEmpty()
        val sm = TIME_RE.matchEntire(startStr)
        val sh = sm?.groupValues?.get(1)?.toIntOrNull() ?: 9
        val smin = sm?.groupValues?.get(2)?.toIntOrNull() ?: 0

        val startCal = Calendar.getInstance(zone).apply {
            isLenient = false
            clear()
            set(year, month - 1, day, sh, smin, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val begin = try {
            startCal.timeInMillis
        } catch (_: IllegalArgumentException) {
            return null
        }

        val endStr = endTime?.trim().orEmpty()
        val em = TIME_RE.matchEntire(endStr)
        val end = if (em != null) {
            val eh = em.groupValues[1].toInt()
            val emin = em.groupValues[2].toInt()
            val endCal = Calendar.getInstance(zone).apply {
                isLenient = false
                clear()
                set(year, month - 1, day, eh, emin, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val candidate = endCal.timeInMillis
            if (candidate > begin) candidate else begin + 3_600_000L
        } else {
            begin + 3_600_000L
        }

        return CalendarTimeRange(beginMillis = begin, endMillis = end, allDay = false)
    }

    /** 將簡單字串跳脫為 JSON 字串值（純 Kotlin 利於 JVM 單元測試） */
    fun jsonEscape(value: String?): String {
        if (value == null) return "null"
        val sb = StringBuilder(value.length + 2)
        sb.append('"')
        for (ch in value) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }
}
