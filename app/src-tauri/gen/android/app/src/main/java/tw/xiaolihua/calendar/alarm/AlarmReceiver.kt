package tw.xiaolihua.calendar.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import tw.xiaolihua.calendar.MainActivity
import tw.xiaolihua.calendar.R
import tw.xiaolihua.calendar.reminder.ReminderScheduler

/**
 * 接收鬧鐘、貪睡、關閉與倒數計時器到期廣播，發送高優先通知（免 USE_FULL_SCREEN_INTENT）
 */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        AlarmScheduler.ensureAlarmChannels(context)

        when (action) {
            AlarmScheduler.ACTION_ALARM_DISMISS -> {
                val id = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: return
                NotificationManagerCompat.from(context).cancel(AlarmScheduler.stableRequestCode(id))
                return
            }

            AlarmScheduler.ACTION_ALARM_SNOOZE -> {
                val id = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: return
                val label = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_LABEL) ?: "鬧鐘"
                val snooze = intent.getIntExtra(AlarmScheduler.EXTRA_ALARM_SNOOZE, 10).coerceIn(1, 60)
                val sound = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_SOUND) ?: "default"
                val tpl = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TEMPLATE) ?: "general"
                val updatedAt = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_UPDATED_AT) ?: ""

                NotificationManagerCompat.from(context).cancel(AlarmScheduler.stableRequestCode(id))
                val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
                val tempAlarm = NativeAlarmItem(
                    id = id,
                    label = "$label（貪睡）",
                    hour = 0,
                    minute = 0,
                    daysOfWeek = emptySet(),
                    enabled = true,
                    snoozeMinutes = snooze,
                    soundMode = sound,
                    templateType = tpl,
                    updatedAt = updatedAt
                )
                AlarmScheduler.scheduleAlarmAt(
                    context = context,
                    alarmManager = alarmManager,
                    alarm = tempAlarm,
                    triggerAtMs = System.currentTimeMillis() + snooze * 60_000L,
                    fromSnooze = true
                )
                return
            }

            AlarmScheduler.ACTION_ALARM_FIRE -> {
                if (!ReminderScheduler.isNotificationGranted(context)) return
                val id = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: return
                val label = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_LABEL) ?: "鬧鐘"
                val snooze = intent.getIntExtra(AlarmScheduler.EXTRA_ALARM_SNOOZE, 10).coerceIn(1, 60)
                val sound = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_SOUND) ?: "default"
                val tpl = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TEMPLATE) ?: "general"
                val updatedAt = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_UPDATED_AT) ?: ""
                val isOneShot = intent.getBooleanExtra(AlarmScheduler.EXTRA_ALARM_IS_ONESHOT, false)
                val fromSnooze = intent.getBooleanExtra(AlarmScheduler.EXTRA_ALARM_FROM_SNOOZE, false)
                val notifId = AlarmScheduler.stableRequestCode(id)

                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(AlarmScheduler.EXTRA_LAUNCH_TAB, "clock")
                }
                val contentPi = PendingIntent.getActivity(
                    context,
                    notifId,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val snoozeIntent = Intent(context, AlarmReceiver::class.java).apply {
                    this.action = AlarmScheduler.ACTION_ALARM_SNOOZE
                    putExtra(AlarmScheduler.EXTRA_ALARM_ID, id)
                    putExtra(AlarmScheduler.EXTRA_ALARM_LABEL, label.removeSuffix("（貪睡）"))
                    putExtra(AlarmScheduler.EXTRA_ALARM_SNOOZE, snooze)
                    putExtra(AlarmScheduler.EXTRA_ALARM_SOUND, sound)
                    putExtra(AlarmScheduler.EXTRA_ALARM_TEMPLATE, tpl)
                    putExtra(AlarmScheduler.EXTRA_ALARM_UPDATED_AT, updatedAt)
                }
                val snoozePi = PendingIntent.getBroadcast(
                    context,
                    notifId + 1,
                    snoozeIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val dismissIntent = Intent(context, AlarmReceiver::class.java).apply {
                    this.action = AlarmScheduler.ACTION_ALARM_DISMISS
                    putExtra(AlarmScheduler.EXTRA_ALARM_ID, id)
                }
                val dismissPi = PendingIntent.getBroadcast(
                    context,
                    notifId + 2,
                    dismissIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val channelId = if (sound == "vibrate") AlarmScheduler.CHANNEL_ID_VIBRATE else AlarmScheduler.CHANNEL_ID
                val title = if (tpl == "medicine") "小狸花吃藥提醒" else "小狸花鬧鐘"

                val notif = NotificationCompat.Builder(context, channelId)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(label)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setContentIntent(contentPi)
                    .addAction(0, "貪睡 $snooze 分", snoozePi)
                    .addAction(0, "關閉", dismissPi)
                    .build()

                try {
                    NotificationManagerCompat.from(context).notify(notifId, notif)
                } catch (_: SecurityException) {
                    // 忽略權限遭撤銷
                }

                // 單次鬧鐘觸發後標記已觸發，避免 rescheduleAll 又排回隔天
                if (isOneShot && !fromSnooze) {
                    AlarmScheduler.markOneShotFired(context, id, updatedAt)
                }

                // 若為重複鬧鐘，自動排下一次觸發
                AlarmScheduler.rescheduleAll(context)
            }

            AlarmScheduler.ACTION_TIMER_FIRE -> {
                if (!ReminderScheduler.isNotificationGranted(context)) return
                val label = intent.getStringExtra(AlarmScheduler.EXTRA_TIMER_LABEL) ?: "倒數計時"
                val notifId = 8899002
                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(AlarmScheduler.EXTRA_LAUNCH_TAB, "clock")
                }
                val contentPi = PendingIntent.getActivity(
                    context,
                    notifId,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val notif = NotificationCompat.Builder(context, AlarmScheduler.CHANNEL_ID)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle("時間到了！")
                    .setContentText("「$label」計時結束囉，小狸花提醒你")
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setContentIntent(contentPi)
                    .build()
                try {
                    NotificationManagerCompat.from(context).notify(notifId, notif)
                } catch (_: SecurityException) {
                    // 忽略
                }
            }
        }
    }
}
