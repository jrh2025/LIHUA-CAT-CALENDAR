package tw.xiaolihua.calendar.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * LunarCalendar 原生農曆換算器單元測試（對齊 frontend lunar.test.ts 與 docs/03 基準表）
 */
class LunarCalendarTest {
    @Test
    fun lunarInfo_hasExact201Entries() {
        assertEquals(201, LunarCalendar.LUNAR_INFO.size)
        assertEquals(0x0b6a6, LunarCalendar.LUNAR_INFO[2074 - 1900])
        assertEquals(6, LunarCalendar.leapMonth(2074))
        assertEquals(0x14b55, LunarCalendar.LUNAR_INFO[2085 - 1900])
        assertEquals(5, LunarCalendar.leapMonth(2085))
        assertEquals(0x0d520, LunarCalendar.LUNAR_INFO[2100 - 1900])
        assertEquals(0, LunarCalendar.leapMonth(2100))
    }

    @Test
    fun docs03_benchmarkDatesMatch() {
        assertEquals(
            LunarDateInfo(2026, 1, 1, false),
            LunarCalendar.toLunar(2026, 2, 17)
        )
        assertEquals("正月初一", LunarCalendar.lunarLabel(LunarCalendar.toLunar(2026, 2, 17)!!))

        assertEquals(
            LunarDateInfo(2026, 5, 5, false),
            LunarCalendar.toLunar(2026, 6, 19)
        )
        assertEquals(
            LunarDateInfo(2026, 8, 15, false),
            LunarCalendar.toLunar(2026, 9, 25)
        )
        assertEquals(
            LunarDateInfo(2026, 11, 21, false),
            LunarCalendar.toLunar(2026, 12, 29)
        )
        assertEquals("冬月廿一", LunarCalendar.lunarLabel(LunarCalendar.toLunar(2026, 12, 29)!!))

        assertEquals(
            LunarDateInfo(2026, 11, 24, false),
            LunarCalendar.toLunar(2027, 1, 1)
        )
        assertEquals(
            LunarDateInfo(2027, 1, 1, false),
            LunarCalendar.toLunar(2027, 2, 6)
        )
    }

    @Test
    fun leapMonths_2025And2028And2074() {
        assertEquals(
            LunarDateInfo(2025, 6, 30, false),
            LunarCalendar.toLunar(2025, 7, 24)
        )
        val leap2025 = LunarCalendar.toLunar(2025, 7, 25)
        assertEquals(LunarDateInfo(2025, 6, 1, true), leap2025)
        assertEquals("閏六月初一", LunarCalendar.lunarLabel(leap2025!!))

        assertEquals(
            LunarDateInfo(2028, 5, 1, true),
            LunarCalendar.toLunar(2028, 6, 23)
        )
        assertEquals(
            LunarDateInfo(2074, 6, 1, true),
            LunarCalendar.toLunar(2074, 7, 24)
        )
        assertEquals(
            LunarDateInfo(2074, 6, 2, true),
            LunarCalendar.toLunar(2074, 7, 25)
        )
    }

    @Test
    fun boundsAndOutOfRangeReturnNull() {
        assertEquals(
            LunarDateInfo(1900, 1, 1, false),
            LunarCalendar.toLunar(1900, 1, 31)
        )
        assertNull(LunarCalendar.toLunar(1900, 1, 30))
        assertNull(LunarCalendar.toLunar(1899, 12, 31))

        val end2100 = LunarCalendar.toLunar(2100, 12, 31)
        assertNotNull(end2100)
        assertEquals(2100, end2100!!.year)
        assertNull(LunarCalendar.toLunar(2101, 5, 1))
    }
}
