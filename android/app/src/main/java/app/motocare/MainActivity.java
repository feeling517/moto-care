package app.motocare;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.LocationManager;
import android.net.Uri;
import android.os.*;
import android.provider.CalendarContract;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.*;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** 顯示跟網頁版同一套畫面，並提供背景功能給畫面使用。 */
public class MainActivity extends Activity {
  static final String HOST = "motocare.local", HOME = "https://" + HOST + "/index.html";
  private static WeakReference<MainActivity> now = new WeakReference<>(null);
  private WebView web; private ValueCallback<Uri[]> pick; private String saveText;

  static void poke() { MainActivity a = now.get(); if (a != null) a.runOnUiThread(() -> a.js("sync")); }
  private void js(String e) { if (web != null) web.evaluateJavascript("window.nativeEvent&&nativeEvent(" + JSONObject.quote(e) + ")", null); }

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); now = new WeakReference<>(this);
    Notes.channels(this); Notes.schedule(this); Detector.sync(this);
    web = new WebView(this); web.setBackgroundColor(Color.TRANSPARENT);
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
    web.addJavascriptInterface(new Bridge(), "MotoNative");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return asset(r.getUrl()); }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (pick != null) pick.onReceiveValue(null); pick = cb;
        try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 1); }
        catch (ActivityNotFoundException e) { pick = null; cb.onReceiveValue(null); }
        return true;
      }
    });
    setContentView(web);
    if (Build.VERSION.SDK_INT >= 30) web.setOnApplyWindowInsetsListener((v, i) -> {
      var x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
      ((View) v.getParent()).setPadding(x.left, x.top, x.right, x.bottom); return WindowInsets.CONSUMED;
    });
    if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
    web.loadUrl(HOME);
  }
  private WebResourceResponse asset(Uri u) {
    String p = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
    if (HOST.equals(u.getHost()) && !p.contains("..")) try {
      String m = p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".html") ? "text/html" : "application/octet-stream";
      return new WebResourceResponse(m, "utf-8", 200, "OK", Map.of("Cache-Control", "no-store"), getAssets().open("www" + p));
    } catch (IOException ignored) { }
    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0]));
  }
  private void back() { web.evaluateJavascript("window.nativeBack?nativeBack():false", r -> { if (!"true".equals(r)) moveTaskToBack(true); }); }
  @Override public void onBackPressed() { back(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); js("resume"); }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onDestroy() { if (now.get() == this) now.clear(); web.destroy(); super.onDestroy(); }
  @Override public void onRequestPermissionsResult(int c, String[] p, int[] g) {
    Detector.sync(this);
    // 使用者已選「不再詢問」時系統不會再跳視窗，直接帶去設定頁
    if (p.length > 0 && g.length > 0 && g[0] != PackageManager.PERMISSION_GRANTED && !shouldShowRequestPermissionRationale(p[0]) && Store.flag(this, "asked" + p[0])) details();
    if (p.length > 0) Store.flag(this, "asked" + p[0], true);
    js("resume");
  }
  @Override protected void onActivityResult(int q, int r, Intent d) {
    Uri u = r == RESULT_OK && d != null ? d.getData() : null;
    if (q == 1 && pick != null) { pick.onReceiveValue(u == null ? null : new Uri[]{u}); pick = null; }
    if (q == 2) {
      boolean ok = false;
      if (u != null && saveText != null) try (OutputStream o = getContentResolver().openOutputStream(u, "wt")) { o.write(saveText.getBytes(StandardCharsets.UTF_8)); ok = true; } catch (IOException | RuntimeException ignored) { }
      saveText = null; js(ok ? "saved" : "notsaved");
    }
  }
  private void open(Intent i) { try { startActivity(i); } catch (RuntimeException e) { details(); } }
  private void details() { try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (RuntimeException ignored) { } }

  final class Bridge {
    final Context c = getApplicationContext();
    @JavascriptInterface public String status() throws JSONException {
      RideService s = RideService.me; JSONObject o = new JSONObject();
      o.put("auto", Store.flag(c, "auto")).put("enh", Store.flag(c, "enh")).put("google", Detector.google(c)).put("motion", Detector.motion(c) != null)
          .put("fine", Detector.fine(c)).put("bg", Detector.background(c)).put("act", Detector.activity(c)).put("notif", Notes.nm(c).areNotificationsEnabled())
          .put("batt", getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()))
          .put("keep", Build.VERSION.SDK_INT < 30 || getPackageManager().isAutoRevokeWhitelisted())
          .put("loc", getSystemService(LocationManager.class).isProviderEnabled(LocationManager.GPS_PROVIDER)).put("reg", Store.str(c, "reg"));
      Tracker k = s == null ? null : s.k; boolean on = s != null && s.gps;
      return o.put("gps", on).put("phase", on ? k.phase : -1).put("km", on ? k.m / 1000 : 0).put("fix", on && k.last != null).put("far", on && s.far).toString();
    }
    @JavascriptInterface public void setAuto(boolean on) {
      Store.flag(c, "auto", on); Store.log(c, on ? "開啟自動計算" : "關閉自動計算");
      runOnUiThread(() -> { Detector.sync(c); standby(); if (!on && RideService.me != null && !RideService.me.manual) RideService.me.end("關閉自動計算"); });
    }
    @JavascriptInterface public void setEnhanced(boolean on) { Store.flag(c, "enh", on); runOnUiThread(this::standby); }
    private void standby() {
      RideService s = RideService.me;
      if (Detector.standby(c) && Detector.fine(c)) { if (s == null) RideService.launch(c, "standby"); } else if (s != null && !s.gps) s.end("");
    }
    @JavascriptInterface public void start() { runOnUiThread(() -> RideService.launch(c, "manual")); }
    @JavascriptInterface public void stop() { runOnUiThread(() -> { if (RideService.me != null) RideService.me.end("手動結束"); }); }
    @JavascriptInterface public void resetMeter() { runOnUiThread(() -> { if (RideService.me != null) RideService.me.resetMeter(); }); }
    @JavascriptInterface public String drain() { return Store.arr(c, "q").toString(); }
    @JavascriptInterface public void ack(String ids) { Store.ack(c, ids); }
    @JavascriptInterface public void config(String json) { Store.str(c, "cfg", json); }
    @JavascriptInterface public void resolve(String id, boolean yes) { Store.resolvePos(c, id, yes); Notes.nm(c).cancel(id, 10); }
    @JavascriptInterface public String log() { return Store.arr(c, "log").toString(); }
    @SuppressLint("BatteryLife")
    @JavascriptInterface public void ask(String what) { runOnUiThread(() -> {
      switch (what) {
        case "fine": requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 10); break;
        case "bg": if (Build.VERSION.SDK_INT >= 29) requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 11); break;
        case "act": if (Build.VERSION.SDK_INT >= 29) requestPermissions(new String[]{Manifest.permission.ACTIVITY_RECOGNITION}, 12); break;
        case "notif": if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 13); else details(); break;
        case "batt": open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); break;
        case "loc": open(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); break;
        case "keep": if (Build.VERSION.SDK_INT >= 30) { open(new Intent(Intent.ACTION_AUTO_REVOKE_PERMISSIONS, Uri.parse("package:" + getPackageName()))); break; }
        default: details();
      } }); }
    @JavascriptInterface public void save(String name, String type, String text) { runOnUiThread(() -> { saveText = text;
      try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name), 2); } catch (ActivityNotFoundException e) { js("notsaved"); } }); }
    @JavascriptInterface public boolean calendar(String title, String date) {
      String[] d = date.split("-"); Calendar t = Calendar.getInstance(TimeZone.getTimeZone("UTC")); t.clear(); t.set(Integer.parseInt(d[0]), Integer.parseInt(d[1]) - 1, Integer.parseInt(d[2]));
      Intent i = new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).putExtra(CalendarContract.Events.TITLE, title).putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true).putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, t.getTimeInMillis());
      try { startActivity(i); return true; } catch (RuntimeException e) { return false; }
    }
    @JavascriptInterface public void releases() { runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/feeling517/moto-care/releases"))); } catch (RuntimeException ignored) { } }); }
  }
}
