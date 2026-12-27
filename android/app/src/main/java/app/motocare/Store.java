package app.motocare;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.UUID;

/** 背景服務自己的資料。行程先放在佇列 q，畫面開啟時取走並確認；背景不直接改畫面的存檔。 */
final class Store {
  static final double NEAR = 2000;   // 起點離機車上次停的位置超過這距離（公尺），先問是不是騎車
  private static SharedPreferences p(Context c) { return c.getSharedPreferences("moto", Context.MODE_PRIVATE); }
  static boolean flag(Context c, String k) { return p(c).getBoolean(k, false); }
  static void flag(Context c, String k, boolean v) { p(c).edit().putBoolean(k, v).commit(); }
  static String str(Context c, String k) { return p(c).getString(k, ""); }
  static void str(Context c, String k, String v) { p(c).edit().putString(k, v).commit(); }
  static JSONObject obj(Context c, String k) { try { return new JSONObject(p(c).getString(k, "{}")); } catch (JSONException e) { return new JSONObject(); } }
  static JSONArray arr(Context c, String k) { try { return new JSONArray(p(c).getString(k, "[]")); } catch (JSONException e) { return new JSONArray(); } }

  static synchronized void log(Context c, String s) {
    JSONArray a = arr(c, "log"), b = new JSONArray();
    for (int i = Math.max(0, a.length() - 79); i < a.length(); i++) b.put(a.optString(i));
    b.put(new SimpleDateFormat("MM/dd HH:mm:ss", Locale.US).format(new Date()) + " " + s);
    str(c, "log", b.toString()); android.util.Log.i("moto", s);
  }

  static String bike(Context c) { return obj(c, "cfg").optString("current", ""); }
  static JSONObject bikeCfg(Context c, String id) { JSONObject b = obj(c, "cfg").optJSONObject("bikes"); b = b == null ? null : b.optJSONObject(id); return b == null ? new JSONObject() : b; }

  static Tracker.Fix pos(Context c, String bike) { String s = obj(c, "pos").optString(bike, ""); return s.isEmpty() ? null : Tracker.Fix.load(s); }
  static synchronized void pos(Context c, String bike, Tracker.Fix f) {
    try { JSONObject o = obj(c, "pos"); if (f == null) o.remove(bike); else o.put(bike, f.save()); str(c, "pos", o.toString()); } catch (JSONException ignored) { }
  }

  /** 新增一趟；ask＝起點離機車太遠，等使用者確認。回傳 id。 */
  static synchronized String add(Context c, String bike, Tracker.Trip t, Tracker.Fix park, boolean ask) {
    String id = "n" + UUID.randomUUID().toString().substring(0, 12);
    try {
      JSONArray q = arr(c, "q");
      q.put(new JSONObject().put("n", UUID.randomUUID().toString()).put("type", ask ? "ask" : "trip").put("id", id).put("bike", bike)
          .put("start", t.start).put("end", t.end).put("km", t.km).put("gapKm", t.gapKm));
      JSONObject g = obj(c, "geo"); Tracker.Fix old = pos(c, bike);
      while (g.length() >= 40) g.remove(g.keys().next());
      g.put(id, new JSONObject().put("bike", bike).put("at", park == null ? "" : park.save()).put("prev", old == null ? "" : old.save()));
      str(c, "geo", g.toString()); str(c, "q", q.toString());
    } catch (JSONException ignored) { }
    if (!ask) pos(c, bike, park);
    return id;
  }
  /** 使用者說這趟是或不是騎機車：同步修正「機車停在哪」。 */
  static synchronized void resolvePos(Context c, String id, boolean yes) {
    JSONObject g = obj(c, "geo").optJSONObject(id); if (g == null) return;
    String bike = g.optString("bike"), at = g.optString("at"), prev = g.optString("prev"), now = obj(c, "pos").optString(bike, "");
    if (at.isEmpty()) return;
    if (yes) { if (now.equals(prev)) pos(c, bike, Tracker.Fix.load(at)); }
    else if (now.equals(at)) pos(c, bike, prev.isEmpty() ? null : Tracker.Fix.load(prev));
  }
  /** 從通知按鈕回答。畫面還沒取走就直接改佇列，否則請畫面處理。 */
  static synchronized void answer(Context c, String id, boolean yes) {
    resolvePos(c, id, yes);
    try {
      JSONArray q = arr(c, "q"), r = new JSONArray(); boolean found = false;
      for (int i = 0; i < q.length(); i++) {
        JSONObject e = q.getJSONObject(i);
        if (id.equals(e.optString("id")) && !"answer".equals(e.optString("type"))) { found = true; if (!yes) continue; e.put("type", "trip").put("n", UUID.randomUUID().toString()); }
        r.put(e);
      }
      // 畫面可能剛好正在取，所以一律留一筆答案；重複套用不影響結果
      r.put(new JSONObject().put("n", UUID.randomUUID().toString()).put("type", "answer").put("id", id).put("yes", yes));
      str(c, "q", r.toString());
    } catch (JSONException ignored) { }
  }
  static synchronized void ack(Context c, String json) {
    try {
      JSONArray done = new JSONArray(json), q = arr(c, "q"), r = new JSONArray(); String s = done.toString();
      for (int i = 0; i < q.length(); i++) if (!s.contains("\"" + q.getJSONObject(i).getString("n") + "\"")) r.put(q.get(i));
      str(c, "q", r.toString());
    } catch (JSONException ignored) { }
  }
  static double odo(Context c, String bike) {
    double o = bikeCfg(c, bike).optDouble("odo", 0); JSONArray q = arr(c, "q");
    for (int i = 0; i < q.length(); i++) { JSONObject e = q.optJSONObject(i); if (e != null && "trip".equals(e.optString("type")) && bike.equals(e.optString("bike"))) o += e.optDouble("km", 0); }
    return o;
  }
}
