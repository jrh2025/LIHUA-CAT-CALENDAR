package tw.xiaolihua.calendar.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * WidgetDbReader 純邏輯單元測試（M5 前置 Spike）
 */
class WidgetDbReaderTest {
    @Test
    fun formatEventLine_todayWithTime() {
        val line = WidgetDbReader.formatEventLine(
            date = "2026-12-29",
            time = "09:30",
            allDay = false,
            title = "小狸花回診",
            todayKey = "2026-12-29"
        )
        assertEquals("今天 09:30 小狸花回診", line)
    }

    @Test
    fun formatEventLine_todayAllDay() {
        val line = WidgetDbReader.formatEventLine(
            date = "2026-12-29",
            time = null,
            allDay = true,
            title = "跨年採買",
            todayKey = "2026-12-29"
        )
        assertEquals("今天 全天 跨年採買", line)
    }

    @Test
    fun formatEventLine_otherDate() {
        val line = WidgetDbReader.formatEventLine(
            date = "2027-01-05",
            time = "14:00",
            allDay = false,
            title = "公園散步",
            todayKey = "2026-12-29"
        )
        assertEquals("1/5 14:00 公園散步", line)
    }

    @Test
    fun formatEventLine_truncatesLongTitle() {
        val longTitle = "一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十"
        val line = WidgetDbReader.formatEventLine(
            date = "2026-12-29",
            time = "10:00",
            allDay = false,
            title = longTitle,
            todayKey = "2026-12-29"
        )
        assertTrue(line.endsWith("…"))
        assertEquals("今天 10:00 一二三四五六七八九十一二三四五六七八九十一二三四…", line)
    }

    @Test
    fun toJsonString_containsExpectedFields() {
        val snapshot = WidgetSnapshot(
            dbExists = true,
            dbPath = "/data/user/0/tw.xiaolihua.calendar/xiaolihua.db",
            eventCount = 2,
            nextEventTitle = "測試行程",
            nextEventDate = "2026-12-29",
            nextEventTime = "09:00",
            nextEventAllDay = false,
            statusMessage = "SQLite 正常・未完成 2 筆",
            error = null
        )
        val json = WidgetDbReader.toJsonString(snapshot, updatedCount = 1)
        assertTrue(json.contains("\"dbExists\":true"))
        assertTrue(json.contains("\"eventCount\":2"))
        assertTrue(json.contains("\"nextEventTitle\":\"測試行程\""))
        assertTrue(json.contains("\"updatedCount\":1"))
    }
}
