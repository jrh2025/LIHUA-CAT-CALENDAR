package tw.xiaolihua.calendar.widget

import java.util.Calendar
import java.util.TimeZone

/** 農曆日期資料結構 */
data class LunarDateInfo(
    val year: Int,
    val month: Int,
    val day: Int,
    val isLeap: Boolean
)

/**
 * 原生 Kotlin 端農曆換算器（1900–2100）
 * 完整移植自前端 app/src/lib/lunar.ts，使用修正後的 201 筆 LUNAR_INFO（含 2074–2100）。
 * 僅使用 java.util.Calendar(UTC) 以相容 minSdk 24 且避免時區／日光節約偏移。
 */
object LunarCalendar {
    const val MIN_YEAR = 1900
    const val MAX_YEAR = 2100
    private const val MS_PER_DAY = 86_400_000L

    /** 1900–2100 農曆年編碼表（精確 201 筆） */
    val LUNAR_INFO: IntArray = intArrayOf(
        // 1900–1909
        0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
        // 1910–1919
        0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
        // 1920–1929
        0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
        // 1930–1939
        0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
        // 1940–1949
        0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
        // 1950–1959
        0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
        // 1960–1969
        0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
        // 1970–1979
        0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
        // 1980–1989
        0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
        // 1990–1999
        0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0,
        // 2000–2009
        0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
        // 2010–2019
        0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
        // 2020–2029
        0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
        // 2030–2039
        0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
        // 2040–2049
        0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
        // 2050–2059
        0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06aa0, 0x1a6c4, 0x0aae0,
        // 2060–2069
        0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
        // 2070–2079（2074 起已修正）
        0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
        // 2080–2089（已修正）
        0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
        // 2090–2099（已修正）
        0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
        // 2100（已修正）
        0x0d520
    )

    private val LUNAR_MONTHS = arrayOf(
        "正月", "二月", "三月", "四月", "五月", "六月",
        "七月", "八月", "九月", "十月", "冬月", "臘月"
    )

    private val LUNAR_DAYS = arrayOf(
        "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
        "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
        "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"
    )

    private val UTC_ZONE: TimeZone = TimeZone.getTimeZone("UTC")
    private val BASE_UTC_MS: Long = utcMillis(1900, 1, 31)
    private val MAX_UTC_MS: Long = utcMillis(2100, 12, 31)

    private fun utcMillis(year: Int, month: Int, day: Int): Long {
        val cal = Calendar.getInstance(UTC_ZONE)
        cal.clear()
        cal.set(year, month - 1, day, 0, 0, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    /** 取得某農曆年的閏月月份（1–12），無閏月回傳 0 */
    fun leapMonth(year: Int): Int {
        if (year < MIN_YEAR || year > MAX_YEAR) return 0
        return LUNAR_INFO[year - MIN_YEAR] and 0xf
    }

    /** 取得某農曆年閏月天數（29 或 30），無閏月回傳 0 */
    fun leapDays(year: Int): Int {
        if (leapMonth(year) == 0) return 0
        return if ((LUNAR_INFO[year - MIN_YEAR] and 0x10000) != 0) 30 else 29
    }

    /** 取得某農曆年非閏月 month（1–12）的天數（29 或 30） */
    fun lunarMonthDays(year: Int, month: Int): Int {
        if (year < MIN_YEAR || year > MAX_YEAR) return 29
        return if ((LUNAR_INFO[year - MIN_YEAR] and (0x10000 shr month)) != 0) 30 else 29
    }

    /** 取得某農曆年的總天數 */
    fun lunarYearDays(year: Int): Int {
        if (year < MIN_YEAR || year > MAX_YEAR) return 0
        val info = LUNAR_INFO[year - MIN_YEAR]
        var sum = 348
        var mask = 0x8000
        while (mask > 0x8) {
            if ((info and mask) != 0) sum += 1
            mask = mask shr 1
        }
        return sum + leapDays(year)
    }

    /**
     * 將國曆年月日（month 為 1–12）換算為農曆日期；超出 1900-01-31 ～ 2100-12-31 回傳 null。
     */
    fun toLunar(year: Int, month: Int, day: Int): LunarDateInfo? {
        if (year < MIN_YEAR || year > MAX_YEAR || month !in 1..12 || day !in 1..31) return null
        val targetUtc = utcMillis(year, month, day)
        if (targetUtc < BASE_UTC_MS || targetUtc > MAX_UTC_MS) return null

        var offset = ((targetUtc - BASE_UTC_MS) / MS_PER_DAY).toInt()
        var y = MIN_YEAR
        var temp = 0

        while (y <= MAX_YEAR && offset > 0) {
            temp = lunarYearDays(y)
            offset -= temp
            if (offset >= 0) {
                y++
            }
        }
        if (offset < 0) {
            offset += temp
        }

        val lm = leapMonth(y)
        var isLeap = false
        var m = 1

        while (m < 13 && offset > 0) {
            if (lm > 0 && m == lm + 1 && !isLeap) {
                m--
                isLeap = true
                temp = leapDays(y)
            } else {
                temp = lunarMonthDays(y, m)
            }
            if (isLeap && m == lm + 1) {
                isLeap = false
            }
            offset -= temp
            if (offset >= 0) {
                m++
            }
        }

        if (offset == 0 && lm > 0 && m == lm + 1) {
            if (isLeap) {
                isLeap = false
            } else {
                isLeap = true
                m--
            }
        }
        if (offset < 0) {
            offset += temp
        }

        return LunarDateInfo(year = y, month = m, day = offset + 1, isLeap = isLeap)
    }

    /** 格式化農曆完整標籤，如「冬月廿一」、「閏六月初一」 */
    fun lunarLabel(info: LunarDateInfo): String {
        val monthIdx = (info.month - 1).coerceIn(0, 11)
        val dayIdx = (info.day - 1).coerceIn(0, 29)
        return (if (info.isLeap) "閏" else "") + LUNAR_MONTHS[monthIdx] + LUNAR_DAYS[dayIdx]
    }
}
