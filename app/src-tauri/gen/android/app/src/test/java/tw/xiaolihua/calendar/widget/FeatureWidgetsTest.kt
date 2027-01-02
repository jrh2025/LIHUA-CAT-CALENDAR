package tw.xiaolihua.calendar.widget

import java.util.Calendar
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 時間、記事、計步三款專屬桌面小工具純 Kotlin 邏輯單元測試
 */
class FeatureWidgetsTest {
    private val taipeiZone: TimeZone = TimeZone.getTimeZone("Asia/Taipei")

    private fun epochOf(year: Int, month: Int, day: Int, hour: Int, minute: Int): Long {
        return Calendar.getInstance(taipeiZone).apply {
            clear()
            set(year, month - 1, day, hour, minute, 0)
        }.timeInMillis
    }

    @Test
    fun formatNextAlarmWhen_todayTomorrowAndWeekday() {
        val now = epochOf(2027, 1, 2, 10, 0) // 2027-01-02 為週六
        assertEquals("今天 14:30", WidgetDbReader.formatNextAlarmWhen(epochOf(2027, 1, 2, 14, 30), now, taipeiZone))
        assertEquals("明天 07:05", WidgetDbReader.formatNextAlarmWhen(epochOf(2027, 1, 3, 7, 5), now, taipeiZone))
        assertEquals("週一 08:15", WidgetDbReader.formatNextAlarmWhen(epochOf(2027, 1, 4, 8, 15), now, taipeiZone))
    }

    @Test
    fun formatAlarmRepeatShort_coversAllPatterns() {
        assertEquals("單次", WidgetDbReader.formatAlarmRepeatShort(emptySet()))
        assertEquals("每天", WidgetDbReader.formatAlarmRepeatShort(setOf(0, 1, 2, 3, 4, 5, 6)))
        assertEquals("平日", WidgetDbReader.formatAlarmRepeatShort(setOf(1, 2, 3, 4, 5)))
        assertEquals("週末", WidgetDbReader.formatAlarmRepeatShort(setOf(0, 6)))
        assertEquals("週一、週三、週五", WidgetDbReader.formatAlarmRepeatShort(setOf(5, 1, 3)))
    }

    @Test
    fun parseNoteChecklistSummary_normalEscapedAndEdgeCases() {
        assertEquals(Triple(0, 0, ""), WidgetDbReader.parseNoteChecklistSummary(null))
        assertEquals(Triple(0, 0, ""), WidgetDbReader.parseNoteChecklistSummary("[]"))

        val json = """
            [
              {"id":"1","text":"買\"貓砂\"","checked":true},
              {"id":"2","text":"拿藥\n早晚各一次","checked":false},
              {"id":"3","text":"買牛奶","checked":false}
            ]
        """.trimIndent()
        val (done, total, preview) = WidgetDbReader.parseNoteChecklistSummary(json)
        assertEquals(1, done)
        assertEquals(3, total)
        assertEquals("拿藥 早晚各一次", preview)

        val allDoneJson = """[{"id":"1","text":"已完成項目","checked":true}]"""
        assertEquals(Triple(1, 1, "已完成項目"), WidgetDbReader.parseNoteChecklistSummary(allDoneJson))
    }

    @Test
    fun stepsFormatters_matchFrontendLogic() {
        assertEquals(0, WidgetDbReader.computeStepPercent(0, 6000))
        assertEquals(50, WidgetDbReader.computeStepPercent(3000, 6000))
        assertEquals(100, WidgetDbReader.computeStepPercent(6000, 6000))
        assertEquals(100, WidgetDbReader.computeStepPercent(12500, 6000))
        assertEquals(0, WidgetDbReader.computeStepPercent(500, 0))

        assertEquals("0 km", WidgetDbReader.formatStepDistanceKm(0))
        assertEquals("0.7 km", WidgetDbReader.formatStepDistanceKm(1000))
        assertEquals("4.2 km", WidgetDbReader.formatStepDistanceKm(6000))
        assertEquals("7.35 km", WidgetDbReader.formatStepDistanceKm(10500))

        assertEquals(0, WidgetDbReader.estimateStepCaloriesKcal(0))
        assertEquals(240, WidgetDbReader.estimateStepCaloriesKcal(6000))
        assertEquals(420, WidgetDbReader.estimateStepCaloriesKcal(10500))

        assertEquals("0", WidgetDbReader.formatStepsCount(0))
        assertEquals("6,000", WidgetDbReader.formatStepsCount(6000))
        assertEquals("12,345", WidgetDbReader.formatStepsCount(12345))
    }
}
