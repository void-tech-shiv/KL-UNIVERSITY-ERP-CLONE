package in.voidtech.attendly;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Delivers scheduled class/exam/briefing reminders and reschedules non-expired reminders
 * cleanly across device reboots, timezone updates, clock changes, and package replacements.
 */
public class AttendlyNotificationReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        if (AttendlyNotificationHelper.ACTION_FIRE_REMINDER.equals(action)) {
            String reminderId = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_REMINDER_ID);
            String channelId = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_CHANNEL_ID);
            String title = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_TITLE);
            String body = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_BODY);
            String pubTitle = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_PUBLIC_TITLE);
            String pubBody = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_PUBLIC_BODY);
            String targetView = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_TARGET_VIEW);
            boolean lockPrivacy = intent.getBooleanExtra(AttendlyNotificationHelper.EXTRA_PRIVACY, true);
            boolean sound = intent.getBooleanExtra(AttendlyNotificationHelper.EXTRA_SOUND, true);
            boolean vibrate = intent.getBooleanExtra(AttendlyNotificationHelper.EXTRA_VIBRATE, true);

            AttendlyNotificationHelper.showNotification(
                    context.getApplicationContext(),
                    reminderId,
                    channelId,
                    title,
                    body,
                    pubTitle,
                    pubBody,
                    targetView,
                    lockPrivacy,
                    sound,
                    vibrate
            );
            return;
        }

        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            AttendlyNotificationHelper.rescheduleFromStorage(context.getApplicationContext());
        }
    }
}
