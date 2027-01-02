package tw.xiaolihua.calendar

import java.util.Calendar
import java.util.Locale

/** 純 Kotlin 國曆循環規則 */
data class NativeRecurrenceRule(
    val freq: String,
    val interval: Int = 1,
    val byWeekday: Set<Int>? = null,
    val until: String? = null,
    val count: Int? = null
)

/** 循環行程單日覆寫欄位（與 SQLite event_overrides 表對齊） */
data class NativeEventOverride(
    val eventId: String,
    val occurrenceDate: String,
    val status: String,
    val title: String? = null,
    val startTime: String? = null,
    val endTime: String? = null,
    val allDay: Boolean? = null,
    /** null = 未覆寫沿用主行程；-1 = 明確覆寫為不提醒 */
    val reminderMinutes: Int? = null
)

/** 主行程原始資料（含 recurrence JSON） */
data class NativeBaseEvent(
    val id: String,
    val title: String,
    val date: String,
    val startTime: String?,
    val allDay: Boolean,
    val reminderMinutes: Int?,
    val done: Boolean,
    val recurrenceJson: String?
)

/** 展開並合併覆寫後的單日行程實例 */
data class NativeExpandedOccurrence(
    val id: String,
    val title: String,
    val date: String,
    val startTime: String?,
    val allDay: Boolean,
    val reminderMinutes: Int?,
    val done: Boolean
)

/**
 * 純 Kotlin 國曆循環展開器（與前端 app/src/lib/recurrence.ts 演算法完全一致）
 * - 不依賴 org.json 或 Android Framework，利於 JVM 單元測試。
 */
object RecurrenceExpander {
    private const val MAX_ITERATIONS = 50_000
    private val FREQ_REGEX = Regex("\"freq\"\\s*:\\s*\"(daily|weekly|monthly|yearly)\"")
    private val INTERVAL_REGEX = Regex("\"interval\"\\s*:\\s*(\\d+)")
    private val BYDAY_REGEX = Regex("\"byWeekday\"\\s*:\\s*\\[([^\\]]*)\\]")
    private val UNTIL_REGEX = Regex("\"until\"\\s*:\\s*\"(\\d{4}-\\d{2}-\\d{2})\"")
    private val COUNT_REGEX = Regex("\"count\"\\s*:\\s*(\\d+)")
    private val DATE_REGEX = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$")

    /** 解析 recurrence JSON 字串 */
    fun parseRule(raw: String?): NativeRecurrenceRule? {
        if (raw.isNullOrBlank()) return null
        val freq = FREQ_REGEX.find(raw)?.groupValues?.get(1) ?: return null
        val interval = INTERVAL_REGEX.find(raw)?.groupValues?.get(1)?.toIntOrNull()
            ?.takeIf { it in 1..365 } ?: 1
        val byWeekday = BYDAY_REGEX.find(raw)?.groupValues?.get(1)?.let { inside ->
            inside.split(",")
                .mapNotNull { it.trim().toIntOrNull() }
                .filter { it in 0..6 }
                .toSet()
                .takeIf { it.isNotEmpty() }
        }
        val until = UNTIL_REGEX.find(raw)?.groupValues?.get(1)
        val count = COUNT_REGEX.find(raw)?.groupValues?.get(1)?.toIntOrNull()
            ?.takeIf { it in 1..999 }
        return NativeRecurrenceRule(
            freq = freq,
            interval = interval,
            byWeekday = byWeekday,
            until = until,
            count = count
        )
    }

    /** 取得某西元年月的天數（month: 1–12） */
    fun daysInMonth(year: Int, month: Int): Int {
        return when (month) {
            1, 3, 5, 7, 8, 10, 12 -> 31
            4, 6, 9, 11 -> 30
            2 -> if ((year % 4 == 0 && year % 100 != 0) || year % 400 == 0) 29 else 28
            else -> 30
        }
    }

    private fun parseYmd(dateKey: String): Triple<Int, Int, Int>? {
        val m = DATE_REGEX.matchEntire(dateKey) ?: return null
        return Triple(m.groupValues[1].toInt(), m.groupValues[2].toInt(), m.groupValues[3].toInt())
    }

    private fun formatYmd(cal: Calendar): String {
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        )
    }

    /** 產生覆寫查詢鍵 */
    fun overrideKey(eventId: String, occurrenceDate: String): String = "$eventId|$occurrenceDate"

    private fun applyOverride(
        base: NativeBaseEvent,
        occDate: String,
        isRecurring: Boolean,
        ov: NativeEventOverride?
    ): NativeExpandedOccurrence? {
        if (ov?.status == "skipped") return null
        val isDone = when (ov?.status) {
            "done" -> true
            "normal" -> false
            else -> if (isRecurring) false else base.done
        }
        val allDay = ov?.allDay ?: base.allDay
        val startTime = if (allDay) null else (ov?.startTime ?: base.startTime)
        val reminder = when {
            ov?.reminderMinutes == null -> base.reminderMinutes
            ov.reminderMinutes == -1 -> null
            else -> ov.reminderMinutes
        }
        return NativeExpandedOccurrence(
            id = base.id,
            title = ov?.title ?: base.title,
            date = occDate,
            startTime = startTime,
            allDay = allDay,
            reminderMinutes = reminder,
            done = isDone
        )
    }

    /** 展開單筆行程於 [rangeStart, rangeEnd] 區間內的實例（已合併覆寫） */
    fun expand(
        base: NativeBaseEvent,
        rangeStart: String,
        rangeEnd: String,
        overrides: Map<String, NativeEventOverride> = emptyMap()
    ): List<NativeExpandedOccurrence> {
        val rule = parseRule(base.recurrenceJson)
        if (rule == null) {
            if (base.date < rangeStart || base.date > rangeEnd) return emptyList()
            val ov = overrides[overrideKey(base.id, base.date)]
            return listOfNotNull(applyOverride(base, base.date, false, ov))
        }

        if (rangeEnd < base.date) return emptyList()
        val effectiveEnd = if (rule.until != null && rule.until < rangeEnd) rule.until else rangeEnd
        if (effectiveEnd < base.date) return emptyList()

        val (sy, sm, sd) = parseYmd(base.date) ?: return emptyList()
        val maxCount = rule.count ?: Int.MAX_VALUE
        val results = mutableListOf<NativeExpandedOccurrence>()
        var emitted = 0

        fun pushIfInRange(key: String): Boolean {
            emitted += 1
            if (key in rangeStart..effectiveEnd) {
                val ov = overrides[overrideKey(base.id, key)]
                applyOverride(base, key, true, ov)?.let { results.add(it) }
            }
            return emitted >= maxCount
        }

        val cal = Calendar.getInstance().apply {
            clear()
            set(sy, sm - 1, sd, 0, 0, 0)
        }

        when (rule.freq) {
            "daily" -> {
                for (i in 0 until MAX_ITERATIONS) {
                    val cur = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, i * rule.interval) }
                    val key = formatYmd(cur)
                    if (key > effectiveEnd) break
                    if (pushIfInRange(key)) break
                }
            }

            "weekly" -> {
                val startDow = cal.get(Calendar.DAY_OF_WEEK) - 1 // 0=週日 .. 6=週六
                val weekdays = rule.byWeekday ?: setOf(startDow)
                val anchorSunday = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, -startDow) }
                for (w in 0 until MAX_ITERATIONS) {
                    val weekStart = (anchorSunday.clone() as Calendar).apply {
                        add(Calendar.DAY_OF_YEAR, w * rule.interval * 7)
                    }
                    if (formatYmd(weekStart) > effectiveEnd) break
                    var stop = false
                    for (d in 0..6) {
                        if (d !in weekdays) continue
                        val cur = (weekStart.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, d) }
                        val key = formatYmd(cur)
                        if (key < base.date) continue
                        if (key > effectiveEnd) {
                            stop = true
                            break
                        }
                        if (pushIfInRange(key)) {
                            stop = true
                            break
                        }
                    }
                    if (stop) break
                }
            }

            "monthly" -> {
                for (i in 0 until MAX_ITERATIONS) {
                    val totalMonths = (sm - 1) + i * rule.interval
                    val targetYear = sy + totalMonths / 12
                    val targetMonth = (totalMonths % 12) + 1
                    if (targetYear > 2100) break
                    val clampedDay = minOf(sd, daysInMonth(targetYear, targetMonth))
                    val key = String.format(Locale.US, "%04d-%02d-%02d", targetYear, targetMonth, clampedDay)
                    if (key > effectiveEnd) break
                    if (pushIfInRange(key)) break
                }
            }

            "yearly" -> {
                for (i in 0 until MAX_ITERATIONS) {
                    val targetYear = sy + i * rule.interval
                    if (targetYear > 2100) break
                    val clampedDay = minOf(sd, daysInMonth(targetYear, sm))
                    val key = String.format(Locale.US, "%04d-%02d-%02d", targetYear, sm, clampedDay)
                    if (key > effectiveEnd) break
                    if (pushIfInRange(key)) break
                }
            }
        }
        return results
    }
}
