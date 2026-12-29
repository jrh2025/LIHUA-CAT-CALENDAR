package tw.xiaolihua.calendar.widget

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/**
 * WidgetMidnightScheduler 跨午夜 00:05 排程計算單元測試（M5）
 */
class WidgetMidnightSchedulerTest {
    private val taipeiZone: TimeZone = TimeZone.getTimeZone("Asia/Taipei")

    private fun localMillis(y: Int, m: Int, d: Int, hh: Int, mm: Int, ss: Int = 0): Long {
        val cal = Calendar.getInstance(taipeiZone).apply {
            clear()
            set(y, m - 1, d, hh, mm, ss)
            set(Calendar.MILLISECOND, 0)
        }
        return cal.timeInMillis
    }

    @Test
    fun beforeMidnight_schedulesNextDay0005() {
        val now = localMillis(2026, 12, 29, 23, 50)
        val expected = localMillis(2026, 12, 30, 0, 5)
        assertEquals(expected, WidgetMidnightScheduler.computeNextMidnightRefreshMillis(now, taipeiZone))
    }

    @Test
    fun afterMidnightBefore0005_schedulesSameDay0005() {
        val now = localMillis(2026, 12, 30, 0, 2)
        val expected = localMillis(2026, 12, 30, 0, 5)
        assertEquals(expected, WidgetMidnightScheduler.computeNextMidnightRefreshMillis(now, taipeiZone))
    }

    @Test
    fun exactlyAt0005_schedulesNextDay0005() {
        val now = localMillis(2026, 12, 30, 0, 5)
        val expected = localMillis(2026, 12, 31, 0, 5)
        assertEquals(expected, WidgetMidnightScheduler.computeNextMidnightRefreshMillis(now, taipeiZone))
    }

    @Test
    fun monthEndAndYearEnd_rollOverProperly() {
        val monthEnd = localMillis(2026, 11, 30, 23, 59)
        assertEquals(
            localMillis(2026, 12, 1, 0, 5),
            WidgetMidnightScheduler.computeNextMidnightRefreshMillis(monthEnd, taipeiZone)
        )

        val yearEnd = localMillis(2026, 12, 31, 22, 0)
        assertEquals(
            localMillis(2027, 1, 1, 0, 5),
            WidgetMidnightScheduler.computeNextMidnightRefreshMillis(yearEnd, taipeiZone)
        )
    }
}
