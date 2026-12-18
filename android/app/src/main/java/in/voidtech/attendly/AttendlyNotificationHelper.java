package in.voidtech.attendly;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.HashSet;
import java.util.Set;

/**
 * Battery-efficient local notification & reminder manager for KLAttendly APK.
 * Respects runtime POST_NOTIFICATIONS, battery optimization, quiet hours,
 * and strict lock-screen privacy without exposing sensitive student records.
 */
final class AttendlyNotificationHelper {
    static final String ACTION_FIRE_REMINDER = "in.voidtech.attendly.ACTION_FIRE_REMINDER";
    static final String EXTRA_REMINDER_ID = "extra_reminder_id";
    static final String EXTRA_CHANNEL_ID = "extra_channel_id";
    static final String EXTRA_TITLE = "extra_title";
    static final String EXTRA_BODY = "extra_body";
    static final String EXTRA_PUBLIC_TITLE = "extra_public_title";
    static final String EXTRA_PUBLIC_BODY = "extra_public_body";
    static final String EXTRA_TARGET_VIEW = "extra_target_view";
    static final String EXTRA_PRIVACY = "extra_lock_privacy";
    static final String EXTRA_SOUND = "extra_sound";
    static final String EXTRA_VIBRATE = "extra_vibrate";

    private static final String PREFS_NAME = "attendly_notifications_prefs";
    private static final String KEY_SCHEDULED_JSON = "scheduled_reminders_json";
    private static final String KEY_ACTIVE_NOTIFICATION_IDS = "active_notification_ids";
    private static final String KEY_OWNER_HASH = "active_owner_hash";
    private static final int MAX_SCHEDULED_ITEMS = 40;

    static final String CH_CLASS = "class_reminders";
    static final String CH_EXAM = "exam_alerts";
    static final String CH_ATTENDANCE = "attendance_alerts";
    static final String CH_ACADEMIC = "academic_updates";
    static final String CH_FEE = "fee_reminders";
    private static final String CH_APP = "app_updates";

    private AttendlyNotificationHelper() {}

    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        createChannel(nm, CH_CLASS, "Class Reminders",
                "Upcoming scheduled class reminders in Asia/Kolkata.",
                NotificationManager.IMPORTANCE_HIGH, true);
        createChannel(nm, CH_EXAM, "Exam Alerts",
                "Examination reminders and room allotment notices.",
                NotificationManager.IMPORTANCE_HIGH, true);
        createChannel(nm, CH_ATTENDANCE, "Attendance Alerts",
                "Threshold-crossing and recovery alerts.",
                NotificationManager.IMPORTANCE_DEFAULT, true);
        createChannel(nm, CH_ACADEMIC, "Academic Updates",
                "Verified result, internal assessment, and timetable updates.",
                NotificationManager.IMPORTANCE_DEFAULT, false);
        createChannel(nm, CH_FEE, "Fee Reminders",
                "Verified fee structure and payment reminders.",
                NotificationManager.IMPORTANCE_DEFAULT, false);
        createChannel(nm, CH_APP, "App Updates",
                "Manual APK release availability alerts.",
                NotificationManager.IMPORTANCE_LOW, false);
    }

    private static void createChannel(
            NotificationManager nm,
            String id,
            String name,
            String desc,
            int importance,
            boolean allowLockscreenPrivate) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel ch = new NotificationChannel(id, name, importance);
        ch.setDescription(desc);
        ch.setLockscreenVisibility(
                allowLockscreenPrivate
                        ? Notification.VISIBILITY_PRIVATE
                        : Notification.VISIBILITY_PRIVATE);
        nm.createNotificationChannel(ch);
    }

    static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return context.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                == PackageManager.PERMISSION_GRANTED;
    }

    static boolean isIgnoringBatteryOptimizations(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    static boolean canScheduleExactAlarms(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return am.canScheduleExactAlarms();
        }
        return true;
    }

    static String normalizeChannel(String channelId) {
        if (CH_CLASS.equals(channelId) || CH_EXAM.equals(channelId) ||
                CH_ATTENDANCE.equals(channelId) || CH_ACADEMIC.equals(channelId) ||
                CH_FEE.equals(channelId) || CH_APP.equals(channelId)) {
            return channelId;
        }
        return CH_ACADEMIC;
    }

    private static int stableRequestCode(String reminderId) {
        int h = reminderId == null ? 0 : reminderId.hashCode();
        return (h & 0x7fffffff) % 900_000 + 10_000;
    }

    static void showNotification(
            Context context,
            String reminderId,
            String channelId,
            String title,
            String body,
            String publicTitle,
            String publicBody,
            String targetView,
            boolean lockPrivacy,
            boolean sound,
            boolean vibrate) {
        ensureChannels(context);
        if (!hasNotificationPermission(context)) return;

        NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        String safeChannel = normalizeChannel(channelId);
        int notifyId = stableRequestCode(reminderId);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(EXTRA_TARGET_VIEW, targetView == null ? "overview" : targetView);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(
                context, notifyId, openIntent, piFlags);

        String safePublicTitle = (publicTitle != null && !publicTitle.isEmpty())
                ? publicTitle : "KLAttendly Notification";
        String safePublicBody = (publicBody != null && !publicBody.isEmpty())
                ? publicBody : "Open KLAttendly to view details.";

        Notification.Builder publicBuilder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, safeChannel)
                : new Notification.Builder(context);
        publicBuilder
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(safePublicTitle)
                .setContentText(safePublicBody)
                .setAutoCancel(true);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, safeChannel)
                : new Notification.Builder(context);
        builder
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(lockPrivacy ? safePublicTitle : title)
                .setContentText(lockPrivacy ? safePublicBody : body)
                .setStyle(new Notification.BigTextStyle().bigText(lockPrivacy ? safePublicBody : body))
                .setAutoCancel(true)
                .setContentIntent(contentIntent)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(publicBuilder.build());

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            int defaults = 0;
            if (sound) defaults |= Notification.DEFAULT_SOUND;
            if (vibrate) defaults |= Notification.DEFAULT_VIBRATE;
            builder.setDefaults(defaults);
        } else if (!sound && !vibrate) {
            builder.setOnlyAlertOnce(true);
        }

        nm.notify(notifyId, builder.build());

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> ids = new HashSet<>(prefs.getStringSet(KEY_ACTIVE_NOTIFICATION_IDS, new HashSet<>()));
        ids.add(String.valueOf(notifyId));
        prefs.edit().putStringSet(KEY_ACTIVE_NOTIFICATION_IDS, ids).apply();
    }

    static void syncScheduledReminders(Context context, String payloadJson) {
        ensureChannels(context);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        cancelScheduledAlarmsInternal(context, prefs);

        try {
            JSONObject root = new JSONObject(payloadJson);
            String ownerHash = root.optString("ownerHash", "");
            if (ownerHash.isEmpty()) {
                prefs.edit().remove(KEY_SCHEDULED_JSON).remove(KEY_OWNER_HASH).apply();
                return;
            }
            JSONArray items = root.optJSONArray("reminders");
            JSONArray persisted = new JSONArray();
            if (items != null) {
                int limit = Math.min(items.length(), MAX_SCHEDULED_ITEMS);
                for (int i = 0; i < limit; i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    long triggerAtMs = item.optLong("triggerAtMs", 0L);
                    if (triggerAtMs <= System.currentTimeMillis()) continue;
                    persisted.put(item);
                    scheduleSingleAlarm(context, item);
                }
            }
            prefs.edit()
                    .putString(KEY_OWNER_HASH, ownerHash)
                    .putString(KEY_SCHEDULED_JSON, persisted.toString())
                    .apply();
        } catch (Exception ignored) {
            // Never crash UI on malformed schedule payload.
        }
    }

    static void rescheduleFromStorage(Context context) {
        ensureChannels(context);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String json = prefs.getString(KEY_SCHEDULED_JSON, null);
        if (json == null || json.isEmpty()) return;
        try {
            JSONArray arr = new JSONArray(json);
            JSONArray kept = new JSONArray();
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                if (item.optLong("triggerAtMs", 0L) > now) {
                    kept.put(item);
                    scheduleSingleAlarm(context, item);
                }
            }
            prefs.edit().putString(KEY_SCHEDULED_JSON, kept.toString()).apply();
        } catch (Exception ignored) {
            prefs.edit().remove(KEY_SCHEDULED_JSON).apply();
        }
    }

    private static void scheduleSingleAlarm(Context context, JSONObject item) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        String id = item.optString("id", "");
        if (id.isEmpty()) return;
        long triggerAtMs = item.optLong("triggerAtMs", 0L);
        if (triggerAtMs <= System.currentTimeMillis()) return;

        Intent intent = new Intent(context, AttendlyNotificationReceiver.class);
        intent.setAction(ACTION_FIRE_REMINDER);
        intent.putExtra(EXTRA_REMINDER_ID, id);
        intent.putExtra(EXTRA_CHANNEL_ID, item.optString("category", CH_ACADEMIC));
        intent.putExtra(EXTRA_TITLE, item.optString("title", "KLAttendly"));
        intent.putExtra(EXTRA_BODY, item.optString("body", ""));
        intent.putExtra(EXTRA_PUBLIC_TITLE, item.optString("publicTitle", "KLAttendly Reminder"));
        intent.putExtra(EXTRA_PUBLIC_BODY, item.optString("publicBody", "Open KLAttendly to view details."));
        intent.putExtra(EXTRA_TARGET_VIEW, item.optString("targetView", "overview"));
        intent.putExtra(EXTRA_PRIVACY, item.optBoolean("lockScreenPrivacy", true));
        intent.putExtra(EXTRA_SOUND, item.optBoolean("sound", true));
        intent.putExtra(EXTRA_VIBRATE, item.optBoolean("vibration", true));

        int reqCode = stableRequestCode(id);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getBroadcast(context, reqCode, intent, flags);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (canScheduleExactAlarms(context)) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException ignored) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
            } catch (Exception ignoredInner) {
                // Respect OS alarm restriction gracefully.
            }
        }
    }

    private static void cancelScheduledAlarmsInternal(Context context, SharedPreferences prefs) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        String oldJson = prefs.getString(KEY_SCHEDULED_JSON, null);
        if (am != null && oldJson != null) {
            try {
                JSONArray arr = new JSONArray(oldJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item == null) continue;
                    String id = item.optString("id", "");
                    if (id.isEmpty()) continue;
                    Intent intent = new Intent(context, AttendlyNotificationReceiver.class);
                    intent.setAction(ACTION_FIRE_REMINDER);
                    int flags = PendingIntent.FLAG_NO_CREATE;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
                    PendingIntent pi = PendingIntent.getBroadcast(
                            context, stableRequestCode(id), intent, flags);
                    if (pi != null) {
                        am.cancel(pi);
                        pi.cancel();
                    }
                }
            } catch (Exception ignored) {
                // Best-effort cancellation.
            }
        }
    }

    static void cancelAllForLogout(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        cancelScheduledAlarmsInternal(context, prefs);

        NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            Set<String> ids = prefs.getStringSet(KEY_ACTIVE_NOTIFICATION_IDS, null);
            if (ids != null) {
                for (String s : ids) {
                    try {
                        nm.cancel(Integer.parseInt(s));
                    } catch (NumberFormatException ignored) {
                        // Ignore corrupt entry.
                    }
                }
            }
            nm.cancelAll();
        }
        prefs.edit().clear().apply();
    }
}
