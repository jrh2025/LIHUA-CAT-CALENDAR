package tw.xiaolihua.calendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RecurrenceExpanderTest {
    @Test
    fun monthlyClampToMonthEnd() {
        val base = NativeBaseEvent(
            id = "m1",
            title = "繳費",
            date = "2027-01-31",
            startTime = "10:00",
            allDay = false,
            reminderMinutes = 10,
            done = false,
            recurrenceJson = "{\"freq\":\"monthly\",\"interval\":1}"
        )
        val res = RecurrenceExpander.expand(base, "2027-01-01", "2027-04-30")
        assertEquals(
            listOf("2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"),
            res.map { it.date }
        )
    }

    @Test
    fun yearlyLeapDayClamp() {
        val base = NativeBaseEvent(
            id = "y1",
            title = "閏日紀念",
            date = "2024-02-29",
            startTime = null,
            allDay = true,
            reminderMinutes = null,
            done = false,
            recurrenceJson = "{\"freq\":\"yearly\",\"interval\":1}"
        )
        val res = RecurrenceExpander.expand(base, "2024-01-01", "2028-12-31")
        assertEquals(
            listOf("2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"),
            res.map { it.date }
        )
    }

    @Test
    fun overridesSkipAndDoneWorkIndependently() {
        val base = NativeBaseEvent(
            id = "d1",
            title = "吃藥",
            date = "2027-01-01",
            startTime = "08:00",
            allDay = false,
            reminderMinutes = 0,
            done = false,
            recurrenceJson = "{\"freq\":\"daily\",\"interval\":1,\"until\":\"2027-01-03\"}"
        )
        val overrides = mapOf(
            RecurrenceExpander.overrideKey("d1", "2027-01-02") to NativeEventOverride(
                eventId = "d1",
                occurrenceDate = "2027-01-02",
                status = "done",
                title = "吃藥（已完成）"
            ),
            RecurrenceExpander.overrideKey("d1", "2027-01-03") to NativeEventOverride(
                eventId = "d1",
                occurrenceDate = "2027-01-03",
                status = "skipped"
            )
        )
        val res = RecurrenceExpander.expand(base, "2027-01-01", "2027-01-05", overrides)
        assertEquals(listOf("2027-01-01", "2027-01-02"), res.map { it.date })
        assertFalse(res[0].done)
        assertTrue(res[1].done)
        assertEquals("吃藥（已完成）", res[1].title)
    }
}
