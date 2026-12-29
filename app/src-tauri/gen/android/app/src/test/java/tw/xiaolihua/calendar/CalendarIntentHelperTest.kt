package tw.xiaolihua.calendar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

/**
 * CalendarIntentHelper 純邏輯單元測試（M6 零權限分享與系統日曆 Intent）
 */
class CalendarIntentHelperTest {
    private val taipeiZone: TimeZone = TimeZone.getTimeZone("Asia/Taipei")

    @Test
    fun sanitizeExportFilename_blocksPathTraversalAndBadChars() {
        assertEquals(
            "xiaolihua-backup-20261229.json",
            CalendarIntentHelper.sanitizeExportFilename("xiaolihua-backup-20261229.json")
        )
        assertEquals(
            "secret.json",
            CalendarIntentHelper.sanitizeExportFilename("../../etc/secret.json")
        )
        assertEquals(
            "my_export.ics",
            CalendarIntentHelper.sanitizeExportFilename("dir\\my export.ics")
        )
        assertTrue(
            CalendarIntentHelper.sanitizeExportFilename("noext").endsWith(".json")
        )
    }

    @Test
    fun computeCalendarTimes_allDayUsesUtcMidnight() {
        val range = CalendarIntentHelper.computeCalendarTimes(
            dateKey = "2027-02-06",
            startTime = null,
            endTime = null,
            allDay = true,
            zone = taipeiZone
        )
        assertNotNull(range)
        assertTrue(range!!.allDay)
        assertEquals(86_400_000L, range.endMillis - range.beginMillis)
        assertEquals(0L, range.beginMillis % 86_400_000L)
    }

    @Test
    fun computeCalendarTimes_timedUsesLocalAndDefaultsOneHour() {
        val withEnd = CalendarIntentHelper.computeCalendarTimes(
            dateKey = "2027-01-05",
            startTime = "09:30",
            endTime = "11:00",
            allDay = false,
            zone = taipeiZone
        )
        assertNotNull(withEnd)
        assertFalse(withEnd!!.allDay)
        assertEquals(90 * 60_000L, withEnd.endMillis - withEnd.beginMillis)

        val defaultEnd = CalendarIntentHelper.computeCalendarTimes(
            dateKey = "2027-01-05",
            startTime = "09:30",
            endTime = "08:00",
            allDay = false,
            zone = taipeiZone
        )
        assertNotNull(defaultEnd)
        assertEquals(60 * 60_000L, defaultEnd!!.endMillis - defaultEnd.beginMillis)

        assertNull(
            CalendarIntentHelper.computeCalendarTimes("2026-02-30", null, null, true, taipeiZone)
        )
    }
}
