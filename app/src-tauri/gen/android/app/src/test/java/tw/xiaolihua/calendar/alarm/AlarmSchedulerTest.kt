package tw.xiaolihua.calendar.alarm

import java.util.Calendar
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlarmSchedulerTest {
    private val zone = TimeZone.getTimeZone("Asia/Taipei")

    @Test
    fun singleAlarmLaterTodayOrTomorrow() {
        val base = Calendar.getInstance(zone).apply {
            clear()
            set(2027, Calendar.JANUARY, 2, 10, 0, 0)
        }.timeInMillis

        val todayMs = AlarmScheduler.computeNextTriggerMillis(12, 30, emptySet(), base, zone)
        val todayCal = Calendar.getInstance(zone).apply { timeInMillis = todayMs }
        assertEquals(2, todayCal.get(Calendar.DAY_OF_MONTH))
        assertEquals(12, todayCal.get(Calendar.HOUR_OF_DAY))

        val tomMs = AlarmScheduler.computeNextTriggerMillis(8, 0, emptySet(), base, zone)
        val tomCal = Calendar.getInstance(zone).apply { timeInMillis = tomMs }
        assertEquals(3, tomCal.get(Calendar.DAY_OF_MONTH))
        assertEquals(8, tomCal.get(Calendar.HOUR_OF_DAY))
    }

    @Test
    fun weeklyAlarmSkipsToNextMatchingWeekday() {
        // 2027-01-02 是週六 (6)，只設週一 (1)
        val base = Calendar.getInstance(zone).apply {
            clear()
            set(2027, Calendar.JANUARY, 2, 10, 0, 0)
        }.timeInMillis

        val nextMs = AlarmScheduler.computeNextTriggerMillis(9, 15, setOf(1), base, zone)
        val nextCal = Calendar.getInstance(zone).apply { timeInMillis = nextMs }
        assertEquals(4, nextCal.get(Calendar.DAY_OF_MONTH))
        assertEquals(Calendar.MONDAY, nextCal.get(Calendar.DAY_OF_WEEK))
        assertEquals(9, nextCal.get(Calendar.HOUR_OF_DAY))
        assertEquals(15, nextCal.get(Calendar.MINUTE))
    }

    @Test
    fun firedOneShotAlarmIsSkippedUntilReenabled() {
        val fired = setOf(AlarmScheduler.oneShotKey("alarm-1", "2027-01-02T01:00:00Z"))
        // 相同 updatedAt 的單次鬧鐘應略過
        assertTrue(
            AlarmScheduler.shouldSkipFiredOneShot(
                firedKeys = fired,
                alarmId = "alarm-1",
                updatedAt = "2027-01-02T01:00:00Z",
                isOneShot = true
            )
        )
        // 使用者重新開啟後 updatedAt 變更，應恢復排程
        assertFalse(
            AlarmScheduler.shouldSkipFiredOneShot(
                firedKeys = fired,
                alarmId = "alarm-1",
                updatedAt = "2027-01-02T08:00:00Z",
                isOneShot = true
            )
        )
        // 重複鬧鐘永不因此略過
        assertFalse(
            AlarmScheduler.shouldSkipFiredOneShot(
                firedKeys = fired,
                alarmId = "alarm-1",
                updatedAt = "2027-01-02T01:00:00Z",
                isOneShot = false
            )
        )
    }

    @Test
    fun resolveChannelIdMatchesSoundMode() {
        assertEquals(AlarmScheduler.CHANNEL_ID_MEOW, AlarmScheduler.resolveChannelId("meow"))
        assertEquals(AlarmScheduler.CHANNEL_ID_VIBRATE, AlarmScheduler.resolveChannelId("vibrate"))
        assertEquals(AlarmScheduler.CHANNEL_ID, AlarmScheduler.resolveChannelId("default"))
        assertEquals(AlarmScheduler.CHANNEL_ID, AlarmScheduler.resolveChannelId("unknown"))
    }
}
