package app.motocare;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.SensorManager;
import android.hardware.TriggerEvent;
import android.hardware.TriggerEventListener;
import android.location.*;
import android.os.*;
import java.util.Locale;

/** 騎車時的背景定位。平常不執行；只有「常駐待命」時會留著等動作感測器。 */
public class RideService extends Service implements LocationListener {
  static final long WAIT = 5 * 60_000, WAIT_MOVING = 20 * 60_000, WAIT_BURST = 90_000, COOL = 120_000, LOST = 10 * 60_000;
  static RideService me;
  Tracker k; boolean gps, far, manual; String bike; long since, wait, lastFix, lastSave, lastBurst = -COOL;
  private PowerManager.WakeLock wake;
  private final Handler h = new Handler(Looper.getMainLooper());
  private final Runnable tick = this::check;
  private final TriggerEventListener motion = new TriggerEventListener() { @Override public void onTrigger(TriggerEvent e) { onMotion(); } };

  static boolean launch(Context c, String why) {
    try { c.startForegroundService(new Intent(c, RideService.class).setAction(why)); return true; }
    catch (RuntimeException e) { Store.log(c, "背景啟動被系統擋下：" + e.getClass().getSimpleName()); Notes.channels(c); Notes.problem(c, "系統擋下背景定位。請打開 App，到「設定 → 自動偵測」檢查權限和電池設定。"); return false; }
  }
  @Override public IBinder onBind(Intent i) { return null; }
  @Override public void onCreate() { me = this; Notes.channels(this); k = Tracker.load(Store.str(this, "k")); far = Store.flag(this, "far"); bike = Store.str(this, "rideBike"); }

  @Override public int onStartCommand(Intent i, int f, int id) {
    String why = i == null || i.getAction() == null ? "resume" : i.getAction();
    try {
      var n = Notes.ride(this, "機車保養", "正在確認是不是騎車");
      if (Build.VERSION.SDK_INT >= 29) startForeground(Notes.RIDE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(Notes.RIDE, n);
    } catch (RuntimeException e) {
      Store.log(this, "無法啟動定位服務：" + e.getClass().getSimpleName()); Notes.problem(this, "缺少定位權限，請打開 App 到「設定 → 自動偵測」檢查。"); stopSelf(); return START_NOT_STICKY;
    }
    boolean stopping = why.equals("stop");
    if (stopping) { end("手動結束"); return START_NOT_STICKY; }
    if (gps && k.phase == Tracker.RIDING) { if (why.equals("manual")) manual = true; show(); return START_STICKY; }
    if (why.equals("standby") || (why.equals("resume") && k.phase != Tracker.RIDING)) { if (!gps) idle("待命"); return START_STICKY; }
    if (why.equals("manual")) manual = true;
    startGps(manual || Store.flag(this, "moving") ? WAIT_MOVING : WAIT, why); return START_STICKY;
  }

  @SuppressWarnings("MissingPermission")
  private void startGps(long w, String why) {
    since = SystemClock.elapsedRealtime(); wait = w; if (gps) return;
    if (k.phase != Tracker.RIDING) { k = new Tracker(); bike = Store.bike(this); Store.str(this, "rideBike", bike); }
    LocationManager lm = getSystemService(LocationManager.class);
    try { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this, Looper.getMainLooper()); }
    catch (RuntimeException e) { Store.log(this, "無法定位：" + e.getClass().getSimpleName()); Notes.problem(this, "缺少定位權限或手機沒有 GPS。"); idle("無法定位"); return; }
    gps = true; lastFix = since; Notes.nm(this).cancel(Notes.PROBLEM);
    if (wake == null) { wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "motocare:ride"); wake.setReferenceCounted(false); }
    wake.acquire(12 * 3600_000L);
    Store.log(this, "開始定位（" + why + "）" + (lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? "" : "，但手機定位是關的"));
    if (!lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) Notes.problem(this, "手機的「定位」沒開，打開後才能記錄里程。");
    h.removeCallbacks(tick); h.postDelayed(tick, 15_000); show();
  }

  @Override public void onLocationChanged(Location l) {
    long now = SystemClock.elapsedRealtime(); lastFix = now;
    Tracker.Out o = k.feed(new Tracker.Fix(l.getTime(), l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 999, l.hasSpeed() ? l.getSpeed() : Double.NaN));
    if (o.began) began();
    handle(o);
    if (o.began || o.parked || now - lastSave > 5000) { lastSave = now; Store.str(this, "k", k.save()); show(); }
    if (o.stop) idle("停車後沒有再騎");
  }
  @Override public void onProviderDisabled(String p) { Store.log(this, "手機定位被關閉"); }
  @Override public void onProviderEnabled(String p) { }
  @Override public void onStatusChanged(String p, int s, Bundle b) { }

  /** 系統通常晚一點才認出騎車：用機車上次停的位置補上開頭這段（推估）。 */
  private void began() {
    Tracker.Fix at = Store.pos(this, bike); double d = at == null ? 0 : Tracker.distance(at, k.startFix);
    far = !manual && d > Store.NEAR; Store.flag(this, "far", far);
    double add = !far && d <= Store.NEAR && d >= 100 ? d * Tracker.DETOUR : 0; k.m += add; k.gapM += add;
    Store.log(this, "確認騎車" + (at == null ? "" : String.format(Locale.US, "，離上次停車 %.0f 公尺", d)) + (far ? "，先列為待確認" : ""));
  }
  private void handle(Tracker.Out o) {
    if (o.trip != null) {
      String id = Store.add(this, bike, o.trip, k.parkFix, far);
      Store.log(this, String.format(Locale.US, "結束一趟 %.2f km（推估 %.2f）", o.trip.km, o.trip.gapKm));
      Notes.trip(this, id, bike, o.trip.km, far); if (!far) Notes.due(this); MainActivity.poke();
    } else if (o.parked && !far) Store.pos(this, bike, k.parkFix);
    if (o.ask != null && o.parked) { String id = Store.add(this, bike, o.ask, k.last, true); Notes.trip(this, id, bike, o.ask.km, true); }
  }
  private void check() {
    long now = SystemClock.elapsedRealtime(); if (!gps) return;
    if (k.phase == Tracker.RIDING && now - lastFix > LOST) { handle(k.finish()); idle("10 分鐘收不到 GPS"); return; }
    if (k.phase == Tracker.PARKED && now - lastFix > LOST) { idle("停車後收不到 GPS"); return; }
    if (k.phase == Tracker.WAITING && now - since > wait) { idle("沒有偵測到騎車"); return; }
    show(); h.postDelayed(tick, 15_000);
  }
  void end(String why) { if (k.phase == Tracker.RIDING) handle(k.finish()); idle(why); }
  void resetMeter() { k.resetMeter(System.currentTimeMillis()); Store.str(this, "k", k.save()); }

  private void idle(String why) {
    if (gps) { getSystemService(LocationManager.class).removeUpdates(this); gps = false; Store.log(this, "停止定位：" + why); }
    h.removeCallbacks(tick); if (wake != null && wake.isHeld()) wake.release();
    k = new Tracker(); Store.str(this, "k", ""); manual = far = false; MainActivity.poke();
    if (Detector.standby(this)) { arm(); show(); } else { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
  }
  private void arm() { SensorManager s = getSystemService(SensorManager.class); s.cancelTriggerSensor(motion, Detector.motion(this)); s.requestTriggerSensor(motion, Detector.motion(this)); }
  private void onMotion() {
    if (gps) return; long left = lastBurst + COOL - SystemClock.elapsedRealtime();
    if (left > 0) { h.postDelayed(() -> { if (!gps && Detector.standby(this)) arm(); }, left); return; }
    lastBurst = SystemClock.elapsedRealtime(); startGps(WAIT_BURST, "感測到移動");
  }
  private void show() {
    String t, s;
    if (!gps) { t = "自動偵測待命中"; s = "騎車時會自動開始記錄"; }
    else if (k.phase == Tracker.RIDING) { t = String.format(Locale.US, "騎車中 %.1f km", k.m / 1000); s = "停車後會自動結算"; }
    else if (k.phase == Tracker.PARKED) { t = "已停車"; s = "再騎會自動算下一趟"; }
    else { t = "正在確認是不是騎車"; s = k.last == null ? "正在找 GPS" : "騎起來就會開始計算"; }
    Notes.nm(this).notify(Notes.RIDE, Notes.ride(this, t, s));
  }
  @Override public void onDestroy() {
    if (gps) { getSystemService(LocationManager.class).removeUpdates(this); Store.str(this, "k", k.save()); }
    if (Detector.motion(this) != null) getSystemService(SensorManager.class).cancelTriggerSensor(motion, Detector.motion(this));
    h.removeCallbacksAndMessages(null); if (wake != null && wake.isHeld()) wake.release(); me = null;
  }
}
