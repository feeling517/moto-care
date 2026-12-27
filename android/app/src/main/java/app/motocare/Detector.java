package app.motocare;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.os.Build;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.location.*;
import java.util.ArrayList;
import java.util.List;

/** 何時叫醒定位。上車／騎車只是訊號，算不算里程由 Tracker 依時速判斷。 */
final class Detector {
  static boolean has(Context c, String perm) { return c.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED; }
  static boolean fine(Context c) { return has(c, Manifest.permission.ACCESS_FINE_LOCATION); }
  static boolean background(Context c) { return Build.VERSION.SDK_INT < 29 ? fine(c) : has(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION); }
  static boolean activity(Context c) { return Build.VERSION.SDK_INT < 29 || has(c, Manifest.permission.ACTIVITY_RECOGNITION); }
  static boolean google(Context c) { return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(c) == ConnectionResult.SUCCESS; }
  static Sensor motion(Context c) { return c.getSystemService(SensorManager.class).getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION); }
  /** 常駐待命：沒有 Google 服務，或使用者開了加強偵測。 */
  static boolean standby(Context c) { return Store.flag(c, "auto") && motion(c) != null && (Store.flag(c, "enh") || !google(c)); }

  private static PendingIntent pi(Context c) {
    return PendingIntent.getBroadcast(c, 2, new Intent(c, EventReceiver.class).setAction("transition"), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
  }
  @SuppressWarnings("MissingPermission")
  static void sync(Context c) {
    if (!google(c) || !activity(c)) return;
    ActivityRecognitionClient a = ActivityRecognition.getClient(c);
    if (!Store.flag(c, "auto")) { a.removeActivityTransitionUpdates(pi(c)); return; }
    List<ActivityTransition> l = new ArrayList<>();
    for (int type : new int[]{DetectedActivity.IN_VEHICLE, DetectedActivity.ON_BICYCLE})
      for (int dir : new int[]{ActivityTransition.ACTIVITY_TRANSITION_ENTER, ActivityTransition.ACTIVITY_TRANSITION_EXIT})
        l.add(new ActivityTransition.Builder().setActivityType(type).setActivityTransition(dir).build());
    a.requestActivityTransitionUpdates(new ActivityTransitionRequest(l), pi(c))
        .addOnSuccessListener(x -> Store.str(c, "reg", "ok"))
        .addOnFailureListener(e -> { Store.str(c, "reg", "fail"); Store.log(c, "活動辨識註冊失敗：" + e.getMessage()); });
  }
}
