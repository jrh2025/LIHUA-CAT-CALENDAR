package tw.xiaolihua.calendar.reminder

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import tw.xiaolihua.calendar.MainActivity
import tw.xiaolihua.calendar.R

/**
 * 接收 AlarmManager 廣播並發送本機行程提醒通知（M2）
 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ReminderScheduler.ACTION_EVENT_REMINDER) return

        ReminderScheduler.ensureNotificationChannel(context)
        if (!ReminderScheduler.isNotificationGranted(context)) return

        val eventId = intent.getStringExtra(ReminderScheduler.EXTRA_EVENT_ID) ?: return
        val eventDate = intent.getStringExtra(ReminderScheduler.EXTRA_EVENT_DATE) ?: ""
        val body = intent.getStringExtra(ReminderScheduler.EXTRA_EVENT_TIME_TEXT)
            ?: intent.getStringExtra(ReminderScheduler.EXTRA_EVENT_TITLE)
            ?: "你有一個行程提醒"

        val notifId = ReminderScheduler.stableRequestCode(eventId)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (eventDate.isNotEmpty()) {
                putExtra(ReminderScheduler.EXTRA_LAUNCH_DATE, eventDate)
            }
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, ReminderScheduler.CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("小狸花提醒你")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()

        try {
            NotificationManagerCompat.from(context).notify(notifId, notification)
        } catch (_: SecurityException) {
            // 使用者在廣播觸發前撤銷權限時安靜忽略
        }
    }
}
