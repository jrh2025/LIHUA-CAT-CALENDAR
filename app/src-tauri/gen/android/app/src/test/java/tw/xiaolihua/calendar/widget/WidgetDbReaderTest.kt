package tw.xiaolihua.calendar.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * WidgetDbReader 純邏輯單元測試（M5 完整版）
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
    fun formatEventShortWhen_handlesTodayTomorrowAndDate() {
        assertEquals(
            "今天 09:30",
            WidgetDbReader.formatEventShortWhen("2026-12-29", "09:30", false, "2026-12-29", "2026-12-30")
        )
        assertEquals(
            "明天 全天",
            WidgetDbReader.formatEventShortWhen("2026-12-30", null, true, "2026-12-29", "2026-12-30")
        )
        assertEquals(
            "1/5 14:00",
            WidgetDbReader.formatEventShortWhen("2027-01-05", "14:00", false, "2026-12-29", "2026-12-30")
        )
    }

    @Test
    fun parseWeatherSummary_parsesCurrentBlockOnly() {
        val json = """
            {"city":"台南","current":{"temp":23.6,"apparentTemp":23.2,"humidity":61,"code":1,"windSpeed":15.7},"daily":[{"date":"2026-12-29","code":61,"tempMax":25,"tempMin":18}]}
        """.trimIndent()
        val wx = WidgetDbReader.parseWeatherSummary("台南", json)
        assertEquals("台南", wx?.city)
        assertEquals(23.6, wx!!.temp, 0.001)
        assertEquals(1, wx.code)
        assertEquals("台南 24°", WidgetDbReader.formatWeatherChip(wx))
        assertNull(WidgetDbReader.parseWeatherSummary("台南", "{}"))
        assertNull(WidgetDbReader.parseWeatherSummary("台南", null))
    }

    @Test
    fun selectWidgetCatKey_matchesColdThresholdAndWmoCodes() {
        assertEquals("sit", WidgetDbReader.selectWidgetCatKey(null))
        assertEquals("roll", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("台北", 12.0, 0)))
        assertEquals("roll", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("台北", 9.5, 61)))
        assertEquals("stretch", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("台南", 24.0, 0)))
        assertEquals("stretch", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("台南", 22.0, 1)))
        assertEquals("jump", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("合歡山", 13.0, 71)))
        assertEquals("sit", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("高雄", 26.0, 61)))
        assertEquals("sit", WidgetDbReader.selectWidgetCatKey(WidgetWeatherSummary("台中", 20.0, 3)))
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
            error = null,
            upcomingEvents = listOf(
                WidgetEventItem("e1", "2026-12-29", "09:00", false, "測試行程")
            ),
            weather = WidgetWeatherSummary("台南", 23.6, 1)
        )
        val json = WidgetDbReader.toJsonString(snapshot, updatedCount = 1)
        assertTrue(json.contains("\"dbExists\":true"))
        assertTrue(json.contains("\"eventCount\":2"))
        assertTrue(json.contains("\"nextEventTitle\":\"測試行程\""))
        assertTrue(json.contains("\"upcomingCount\":1"))
        assertTrue(json.contains("\"weatherChip\":\"台南 24°\""))
        assertTrue(json.contains("\"updatedCount\":1"))
    }
}
