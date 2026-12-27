package app.motocare;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.*;

/** 通知與保養提醒。 */
final class Notes {
  static final int RIDE = 1, PROBLEM = 2;
  static NotificationManager nm(Context c) { return c.getSystemService(NotificationManager.class); }
  static void channels(Context c) {
    nm(c).createNotificationChannels(Arrays.asList(
        new NotificationChannel("ride", "騎車記錄中", NotificationManager.IMPORTANCE_LOW),
        new NotificationChannel("trip", "行程結果", NotificationManager.IMPORTANCE_DEFAULT),
        new NotificationChannel("care", "保養到期", NotificationManager.IMPORTANCE_HIGH)));
  }
  static Notification.Builder base(Context c, String ch, String title, String text) {
    PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    return new Notification.Builder(c, ch).setSmallIcon(R.drawable.ic_note).setContentTitle(title).setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true);
  }
  static Notification ride(Context c, String title, String text) {
    Notification.Builder b = base(c, "ride", title, text).setOngoing(true).setOnlyAlertOnce(true).setAutoCancel(false).setCategory(Notification.CATEGORY_SERVICE);
    if (android.os.Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
    return b.build();
  }
  private static Notification.Action act(Context c, String id, boolean yes, String label) {
    Intent i = new Intent(c, EventReceiver.class).setAction(yes ? "yes" : "no").putExtra("id", id);
    return new Notification.Action.Builder(null, label, PendingIntent.getBroadcast(c, (id + yes).hashCode(), i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build();
  }
  static void trip(Context c, String id, String bike, double km, boolean ask) {
    String plate = Store.bikeCfg(c, bike).optString("plate", ""), pre = plate.isEmpty() ? "" : plate + "，";
    Notification.Builder b = ask
        ? base(c, "trip", String.format(Locale.US, "這趟是騎機車嗎？%.1f km", km), pre + "出發點離機車上次停的地方較遠，還沒算進里程").addAction(act(c, id, true, "算進里程")).addAction(act(c, id, false, "不是機車"))
        : base(c, "trip", String.format(Locale.US, "已記錄 %.1f km", km), pre + String.format(Locale.US, "目前約 %,.0f km", Store.odo(c, bike))).addAction(act(c, id, false, "不是機車"));
    nm(c).notify(id, 10, b.build());
  }
  static void problem(Context c, String text) { nm(c).notify(PROBLEM, base(c, "trip", "無法自動記錄里程", text).build()); }

  /** 依畫面交來的到期表檢查；同一項同一燈號只通知一次。 */
  static synchronized void due(Context c) {
    JSONObject bikes = Store.obj(c, "cfg").optJSONObject("bikes"), done = Store.obj(c, "alerted"), keep = new JSONObject(); if (bikes == null) return;
    String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    try {
      for (Iterator<String> it = bikes.keys(); it.hasNext(); ) {
        String id = it.next(); JSONObject b = bikes.getJSONObject(id); JSONArray due = b.optJSONArray("due"); if (due == null) continue;
        double odo = Store.odo(c, id); List<String> red = new ArrayList<>(), yellow = new ArrayList<>(); boolean fresh = false;
        for (int i = 0; i < due.length(); i++) {
          JSONObject d = due.getJSONObject(i); String key = id + "|" + d.toString();
          int lv = hit(d, "red", odo, today) ? 2 : hit(d, "yellow", odo, today) ? 1 : 0, was = done.optInt(key, 0);
          if (lv == 2) red.add(d.getString("name")); else if (lv == 1) yellow.add(d.getString("name"));
          if (lv > was) fresh = true;
          keep.put(key, Math.max(lv, was));
        }
        if (!fresh) continue;
        String plate = b.optString("plate", ""), title = (plate.isEmpty() ? "機車" : plate) + (red.isEmpty() ? " 保養快到了" : " 該保養了");
        String text = (red.isEmpty() ? "" : "該換了：" + String.join("、", red)) + (red.isEmpty() || yellow.isEmpty() ? "" : "\n") + (yellow.isEmpty() ? "" : "快到了：" + String.join("、", yellow));
        nm(c).notify("care" + id, 20, base(c, "care", title, text).build());
      }
      Store.str(c, "alerted", keep.toString());
    } catch (JSONException ignored) { }
  }
  private static boolean hit(JSONObject d, String lv, double odo, String today) {
    String date = d.optString(lv + "Date", ""); double km = d.optDouble(lv + "Km", -1);
    return (km >= 0 && odo >= km) || (!date.isEmpty() && today.compareTo(date) >= 0);
  }
  static void schedule(Context c) {
    Calendar t = Calendar.getInstance(); t.set(Calendar.HOUR_OF_DAY, 9); t.set(Calendar.MINUTE, 0); if (t.getTimeInMillis() < System.currentTimeMillis()) t.add(Calendar.DATE, 1);
    c.getSystemService(AlarmManager.class).setInexactRepeating(AlarmManager.RTC, t.getTimeInMillis(), AlarmManager.INTERVAL_DAY,
        PendingIntent.getBroadcast(c, 1, new Intent(c, EventReceiver.class).setAction("daily"), PendingIntent.FLAG_IMMUTABLE));
  }
}
