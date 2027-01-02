package tw.xiaolihua.calendar.steps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StepCounterManagerTest {
    @Test
    fun firstReadInitializesBaselineOnly() {
        val r = StepCounterManager.computeStepDelta(
            sensorTotal = 5000L,
            lastCounter = -1L,
            lastDateKey = "",
            existingTodaySteps = 0L,
            currentDateKey = "2027-01-02"
        )
        assertEquals(5000L, r.nextLastCounter)
        assertEquals(0L, r.nextTodaySteps)
        assertNull(r.previousDateKeyToSave)
    }

    @Test
    fun normalIncrementSameDay() {
        val r = StepCounterManager.computeStepDelta(
            sensorTotal = 5420L,
            lastCounter = 5000L,
            lastDateKey = "2027-01-02",
            existingTodaySteps = 1200L,
            currentDateKey = "2027-01-02"
        )
        assertEquals(1620L, r.nextTodaySteps)
        assertEquals(5420L, r.nextLastCounter)
    }

    @Test
    fun handlesRebootCounterReset() {
        val r = StepCounterManager.computeStepDelta(
            sensorTotal = 300L,
            lastCounter = 5420L,
            lastDateKey = "2027-01-02",
            existingTodaySteps = 1620L,
            currentDateKey = "2027-01-02"
        )
        assertEquals(1920L, r.nextTodaySteps)
        assertEquals(300L, r.nextLastCounter)
    }

    @Test
    fun rollsOverAtMidnightAndPreservesPreviousDay() {
        val r = StepCounterManager.computeStepDelta(
            sensorTotal = 5600L,
            lastCounter = 5420L,
            lastDateKey = "2027-01-01",
            existingTodaySteps = 6100L,
            currentDateKey = "2027-01-02"
        )
        assertEquals("2027-01-01", r.previousDateKeyToSave)
        assertEquals(6100L, r.previousDateSteps)
        assertEquals("2027-01-02", r.nextDateKey)
        assertEquals(180L, r.nextTodaySteps)
    }

    @Test
    fun parsesBackupHistoryJsonProperly() {
        val parsed = StepCounterManager.parseBackupHistoryJson(
            "{\"2027-01-01\": 5432, \"2027-01-02\": 8000, \"invalid\": 99}"
        )
        assertEquals(2, parsed.size)
        assertEquals(5432L, parsed["2027-01-01"])
        assertEquals(8000L, parsed["2027-01-02"])
    }

    @Test
    fun incrementSingleStepHandlesSameDayAndRollover() {
        val same = StepCounterManager.incrementSingleStep("2027-01-02", 42L, "2027-01-02")
        assertEquals(43L, same.nextTodaySteps)
        assertNull(same.previousDateKeyToSave)

        val rollover = StepCounterManager.incrementSingleStep("2027-01-01", 3200L, "2027-01-02")
        assertEquals("2027-01-01", rollover.previousDateKeyToSave)
        assertEquals(3200L, rollover.previousDateSteps)
        assertEquals(1L, rollover.nextTodaySteps)
    }
}
