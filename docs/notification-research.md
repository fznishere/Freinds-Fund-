# Notification API references consulted

- Capacitor Local Notifications API: https://capacitorjs.com/docs/apis/local-notifications — Android 13 requires runtime notification permission; Android 12+ exact alarms require `SCHEDULE_EXACT_ALARM` and the plugin's exact-permission check; scheduling can fall back to inexact unless exact is mandatory; `allowWhileIdle` has Doze constraints.
- Firebase Admin FCM sending: https://firebase.google.com/docs/cloud-messaging/send/admin-sdk — use the server-side Admin SDK with service-account credentials for token/topic messages.
- Firebase topic messaging: https://firebase.google.com/docs/cloud-messaging/topic-messaging — topic sends are throughput-optimized rather than low-latency; target tokens for private notifications.
- GitHub Actions scheduled workflows: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule — cron is UTC by default, shortest interval five minutes, scheduled runs can be delayed or dropped under load, scheduled workflows run from the default branch, and public-repo schedules can be disabled after 60 days without activity.
