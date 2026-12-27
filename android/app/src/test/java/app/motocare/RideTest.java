package app.motocare;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.*;
import android.content.*;
import android.location.*;
import android.os.*;
import android.webkit.WebView;
import org.json.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.*;
import java.time.Duration;

/** 在電腦上跑真正的服務、通知與接收器；定位由測試餵入。 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = {28, 35})
public class RideTest {
  Application c; ServiceController<RideService> sc; RideService s; double y;
  static final double M = 1 / 111195.0;

  @Before public void setup() throws Exception {
    c = RuntimeEnvironment.getApplication();
    shadowOf(c).grantPermissions("android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_BACKGROUND_LOCATION", "android.permission.ACTIVITY_RECOGNITION", "android.permission.POST_NOTIFICATIONS");
    shadowOf((LocationManager) c.getSystemService(Context.LOCATION_SERVICE)).setProviderEnabled(LocationManager.GPS_PROVIDER, true);
    Notes.channels(c); Store.flag(c, "auto", true);
    Store.str(c, "cfg", new JSONObject("{current:'A',bikes:{A:{plate:'ABC-1234',odo:1000,due:[{name:'機油',redKm:2000,yellowKm:1006}]}}}").toString());
  }
  @After public void end() { if (sc != null) sc.destroy(); }

  void start(String why) { sc = Robolectric.buildService(RideService.class, new Intent(c, RideService.class).setAction(why)).create().startCommand(0, 1); s = sc.get(); }
  void pass(long sec) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(sec)); }
  void drive(int sec, double v) {
    ShadowLocationManager lm = shadowOf((LocationManager) c.getSystemService(Context.LOCATION_SERVICE));
    for (int i = 0; i < sec; i++) { pass(1); y += v; Location l = new Location(LocationManager.GPS_PROVIDER); l.setLatitude(25 + y * M); l.setLongitude(121.5); l.setAccuracy(8); l.setSpeed((float) v); l.setTime(1_800_000_000_000L + SystemClock.elapsedRealtime()); l.setElapsedRealtimeNanos(SystemClock.elapsedRealtimeNanos()); lm.simulateLocation(l); ShadowLooper.idleMainLooper(); }
  }
  JSONArray q() { return Store.arr(c, "q"); }
  ShadowNotificationManager nm() { return shadowOf((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)); }
  void bikeAt(double meters) { Store.pos(c, "A", new Tracker.Fix(1, 25 + meters * M, 121.5, 5, 0)); }

  @Test public void 偵測到上車會啟動服務() {
    new EventReceiver().onReceive(c, new Intent("test").putExtra("in", true));
    assertEquals(RideService.class.getName(), shadowOf(c).getNextStartedService().getComponent().getClassName());
    Store.flag(c, "auto", false); new EventReceiver().onReceive(c, new Intent("test").putExtra("in", true)); assertNull(shadowOf(c).getNextStartedService());
  }
  @Test public void 騎車自動記錄並補上開頭() throws Exception {
    bikeAt(-800); start("auto"); drive(600, 11);
    assertTrue(nm().getNotification(Notes.RIDE).extras.getString("android.title").startsWith("騎車中"));
    drive(200, 1.2);
    JSONObject t = q().getJSONObject(0); assertEquals("trip", t.getString("type")); assertEquals(6.6 + 1.04, t.getDouble("km"), .12); assertEquals(1.04, t.getDouble("gapKm"), .05);
    assertEquals("已記錄 " + String.format("%.1f", t.getDouble("km")) + " km", nm().getNotification(t.getString("id"), 10).extras.getString("android.title"));
    assertNotNull("里程到黃燈要通知保養", nm().getNotification("careA", 20));
    double parked = (Store.pos(c, "A").lat - 25) / M; assertEquals(6600, parked, 40);
    drive(620, 0); assertFalse(s.gps); assertTrue(shadowOf(s).isStoppedBySelf());
  }
  @Test public void 不是機車按鈕會扣回並還原停車位置() throws Exception {
    bikeAt(0); start("auto"); drive(300, 11); drive(200, 1);
    String id = q().getJSONObject(0).getString("id"); PendingIntent no = nm().getNotification(id, 10).actions[0].actionIntent;
    new EventReceiver().onReceive(c, shadowOf(no).getSavedIntent());
    assertEquals(1000, Store.odo(c, "A"), 0); assertEquals(0, (Store.pos(c, "A").lat - 25) / M, 1); assertNull(nm().getNotification(id, 10));
  }
  @Test public void 離機車太遠先詢問() throws Exception {
    bikeAt(-9000); start("auto"); drive(300, 12); drive(200, 1);
    JSONObject t = q().getJSONObject(0); assertEquals("ask", t.getString("type")); assertEquals(1000, Store.odo(c, "A"), 0); assertEquals(-9000, (Store.pos(c, "A").lat - 25) / M, 1);
    Store.answer(c, t.getString("id"), true); assertEquals(1003.6, Store.odo(c, "A"), .2); assertTrue(Store.pos(c, "A").lat > 25);
  }
  @Test public void 走路不算而且會自己關() { start("auto"); drive(320, 1.4); assertFalse(s.gps); assertEquals(0, q().length()); }
  @Test public void 地下停車場收不到訊號也會結算() throws Exception { bikeAt(0); start("auto"); drive(300, 11); pass(700); assertEquals(1, q().length()); assertEquals(3.3, q().getJSONObject(0).getDouble("km"), .1); assertFalse(s.gps); }
  @Test public void 服務被系統關掉會接續() throws Exception {
    bikeAt(0); start("auto"); drive(300, 11); sc.destroy(); start(null); assertTrue(s.gps); drive(300, 11); drive(200, 0);
    assertEquals(1, q().length()); assertEquals(6.6, q().getJSONObject(0).getDouble("km"), .15);
  }
  @Test public void 沒有背景權限時不會當掉() { shadowOf(c).denyPermissions("android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"); try { start("auto"); } catch (SecurityException e) { fail("" + e); } }
  @Test public void 重新開機恢復未完成行程() {
    start("auto"); drive(60, 11); sc.destroy(); sc = null; while (shadowOf(c).getNextStartedService() != null) { }
    new BootReceiver().onReceive(c, new Intent(Intent.ACTION_BOOT_COMPLETED)); assertNotNull(shadowOf(c).getNextStartedService());
  }
  @Test public void 取走行程後才清掉() throws Exception { bikeAt(0); start("auto"); drive(100, 11); drive(200, 0); String n = q().getJSONObject(0).getString("n"); Store.ack(c, "[]"); assertEquals(1, q().length()); Store.ack(c, "[\"" + n + "\"]"); assertEquals(0, q().length()); }
  @Test public void 畫面可以開啟() { MainActivity a = Robolectric.buildActivity(MainActivity.class).setup().get(); assertNotNull(a); MainActivity.poke(); }
}
