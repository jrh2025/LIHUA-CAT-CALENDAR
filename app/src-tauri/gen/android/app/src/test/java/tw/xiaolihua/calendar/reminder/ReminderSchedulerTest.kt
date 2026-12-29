package tw.xiaolihua.calendar.reminder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/**
 * ReminderScheduler 純邏輯單元測試（M2）
 */
class ReminderSchedulerTest {
    private val taipeiZone: TimeZone = TimeZone.getTimeZone("Asia/Taipei")

    @Test
    fun computeTriggerAtMillis_timedEventSubtractsReminder() {
        val actual = ReminderScheduler.computeTriggerAtMillis(
            dateKey = "2027-01-05",
            startTime = "09:30",
            allDay = false,
            reminderMinutes = 10,
            zone = taipeiZone
        )
        val expected = Calendar.getInstance(taipeiZone).apply {
            clear()
            set(2027, Calendar.JANUARY, 5, 9, 20, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        assertEquals(expected, actual)
    }

    @Test
    fun computeTriggerAtMillis_allDayUses0900AndHandlesPreviousDay() {
        val actual = ReminderScheduler.computeTriggerAtMillis(
            dateKey = "2027-01-05",
            startTime = null,
            allDay = true,
            reminderMinutes = 1440,
            zone = taipeiZone
        )
        val expected = Calendar.getInstance(taipeiZone).apply {
            clear()
            set(2027, Calendar.JANUARY, 4, 9, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        assertEquals(expected, actual)
    }

    @Test
    fun computeTriggerAtMillis_invalidDateReturnsNull() {
        assertNull(
            ReminderScheduler.computeTriggerAtMillis("2027-99-99", "09:00", false, 0, taipeiZone)
        )
        assertNull(
            ReminderScheduler.computeTriggerAtMillis("bad", "09:00", false, 0, taipeiZone)
        )
    }

    @Test
    fun stableRequestCode_isDeterministicAndNonNegative() {
        val code1 = ReminderScheduler.stableRequestCode("event-abc-123")
        val code2 = ReminderScheduler.stableRequestCode("event-abc-123")
        assertEquals(code1, code2)
        assertTrue(code1 >= 0)
    }

    @Test
    fun formatNotificationBody_formatsTimedAndAllDay() {
        assertEquals(
            "09:30 回診拿藥",
            ReminderScheduler.formatNotificationBody("回診拿藥", "09:30", false)
        )
        assertEquals(
            "全天 家庭聚餐",
            ReminderScheduler.formatNotificationBody("家庭聚餐", null, true)
        )
    }

    @Test
    fun jsonSerializers_returnValidJsonFields() {
        val rJson = ReminderScheduler.rescheduleResultToJson(
            RescheduleResult(
                scheduledCount = 3,
                skippedPastCount = 1,
                exactAlarmAllowed = true,
                notificationsGranted = false,
                error = null
            )
        )
        assertNotNull(rJson)
        assertTrue(rJson.contains("\"scheduledCount\":3"))
        assertTrue(rJson.contains("\"skippedPastCount\":1"))
        assertTrue(rJson.contains("\"exactAlarmAllowed\":true"))
        assertTrue(rJson.contains("\"notificationsGranted\":false"))

        val sJson = ReminderScheduler.notificationStatusToJson(true, false, 35)
        assertEquals("{\"granted\":true,\"exactAlarmAllowed\":false,\"apiLevel\":35}", sJson)
    }
}
