package app.motocare;

import java.util.ArrayList;
import java.util.List;

/** 停車判斷與里程計算。跟 app/core.js 的 feed()（自動模式）同一套規則，改門檻時兩邊要一起改；test/parity.mjs 會比對。 */
final class Tracker {
  static final double MAX_ACC = 50, RIDE = 12 / 3.6, GAP_MIN = 200, ASK_MIN = 500, DETOUR = 1.3, MAX_SPEED = 150 / 3.6;
  static final int FAST = 3;
  static final long PARK = 180_000, STOP = 600_000, GAP = 30_000, GAP_MAX = 3 * 3600_000L;

  static final class Fix {
    final long t; final double lat, lon, acc, speed;   // speed 沒有值時為 NaN
    Fix(long t, double lat, double lon, double acc, double speed) { this.t = t; this.lat = lat; this.lon = lon; this.acc = acc; this.speed = speed; }
    String save() { return t + "," + lat + "," + lon + "," + acc + "," + speed; }
    static Fix load(String s) { if (s.equals("-")) return null; String[] a = s.split(","); return new Fix(Long.parseLong(a[0]), Double.parseDouble(a[1]), Double.parseDouble(a[2]), Double.parseDouble(a[3]), Double.parseDouble(a[4])); }
  }
  static final class Trip { long start, end; double km, gapKm; }
  static final class Out { Trip trip, ask; boolean stop, parked, began; }

  static final int WAITING = 0, RIDING = 1, PARKED = 2;
  int phase = WAITING, fast;
  long start, slowSince = -1, parkedAt = -1;
  double m, gapM, pending;
  Fix last, anchor, startFix, slowFix, parkFix;
  private final List<Fix> win = new ArrayList<>();

  static double distance(Fix a, Fix b) {
    double r = Math.PI / 180, h = Math.pow(Math.sin((b.lat - a.lat) * r / 2), 2)
        + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.pow(Math.sin((b.lon - a.lon) * r / 2), 2);
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  private void clearLeg() { start = 0; m = gapM = pending = 0; fast = 0; slowSince = -1; }
  private void setSlow(Fix f) { slowSince = f.t; slowFix = f; }

  private void close(Out o, long end) {
    if (m >= 100) { Trip t = new Trip(); t.start = start; t.end = end; t.km = m / 1000; t.gapKm = gapM / 1000; o.trip = t; }
    parkFix = slowSince >= 0 && slowFix != null ? slowFix : last;
    clearLeg(); phase = PARKED; parkedAt = end; o.parked = true;
  }
  /** 手動結束或長時間收不到 GPS（例如地下停車場）。 */
  Out finish() { Out o = new Out(); if (phase == RIDING) close(o, slowSince >= 0 ? slowSince : last.t); return o; }
  /** 使用者剛輸入儀表里程：之前的距離已包含在內，從現在重新算。 */
  void resetMeter(long now) { if (phase == RIDING) { m = gapM = pending = 0; start = now; } }

  Out feed(Fix f) {
    Out o = new Out();
    if (!(f.acc <= MAX_ACC)) return o;
    if (last == null) { last = anchor = f; win.clear(); win.add(f); return o; }
    long dt = f.t - last.t;
    if (dt <= 0) return o;

    if (dt > GAP) {
      double d = distance(last, f), v = d / (dt / 1000.0);
      long since = slowSince >= 0 ? slowSince : last.t, from = last.t;
      boolean sure = phase == RIDING && v >= 8 / 3.6;
      Fix before = last;
      if (dt > GAP_MAX || (!sure && d >= ASK_MIN)) {
        if (phase == RIDING) close(o, since);
        last = anchor = f; win.clear(); win.add(f);
        clearLeg(); phase = WAITING; parkedAt = -1;
        if (d >= ASK_MIN && v <= MAX_SPEED) { Trip a = new Trip(); a.start = from; a.end = f.t; a.km = a.gapKm = d * DETOUR / 1000; o.ask = a; }
        return o;
      }
      last = anchor = f; win.clear(); win.add(f); fast = 0;
      if (sure && d >= GAP_MIN && v <= MAX_SPEED) {
        double add = d * DETOUR; m += pending + add; gapM += add; pending = 0; setSlow(f); return o;
      }
      if (phase == RIDING) {
        if (slowSince < 0) { slowSince = since; slowFix = before; }
        if (f.t - since >= PARK) close(o, since);
      }
      if (phase == PARKED && f.t - parkedAt >= STOP) o.stop = true;
      return o;
    }

    if (distance(last, f) / (dt / 1000.0) > MAX_SPEED) return o;
    last = f; win.add(f);
    while (win.size() > 2 && f.t - win.get(1).t >= 8000) win.remove(0);
    double v = f.speed;
    if (!(v >= 0) || Double.isInfinite(v)) {
      Fix w = win.get(0); double span = (f.t - w.t) / 1000.0, d = distance(w, f);
      v = span >= 5 && d > Math.max(f.acc, w.acc) ? d / span : 0;
    }
    boolean isFast = v >= RIDE;
    double step = 0, d = distance(anchor, f);
    if (d >= Math.max(10, f.acc * 0.7)) { step = d; anchor = f; }

    if (phase == RIDING) {
      pending += step; fast = isFast ? fast + 1 : 0;
      if (!isFast && slowSince < 0) setSlow(f);
      if (slowSince < 0 || fast >= FAST) { m += pending; pending = 0; slowSince = -1; }
      else if (f.t - slowSince >= PARK) close(o, slowSince);
    } else {
      if (isFast) {
        if (fast == 0) { start = f.t; startFix = f; pending = 0; }
        fast++; pending += step;
        if (fast >= FAST) { phase = RIDING; m = pending; pending = 0; gapM = 0; slowSince = -1; o.began = true; }
      } else { fast = 0; pending = 0; }
      if (phase == PARKED && f.t - parkedAt >= STOP) o.stop = true;
    }
    return o;
  }

  private static String fx(Fix f) { return f == null ? "-" : f.save(); }
  String save() { return String.join("|", "" + phase, "" + start, "" + slowSince, "" + parkedAt, "" + m, "" + gapM, "" + pending, fx(last), fx(startFix), fx(slowFix), fx(parkFix)); }
  static Tracker load(String s) {
    Tracker k = new Tracker(); if (s == null || s.isEmpty()) return k;
    try {
      String[] a = s.split("\\|"); k.phase = Integer.parseInt(a[0]); k.start = Long.parseLong(a[1]); k.slowSince = Long.parseLong(a[2]); k.parkedAt = Long.parseLong(a[3]);
      k.m = Double.parseDouble(a[4]); k.gapM = Double.parseDouble(a[5]); k.pending = Double.parseDouble(a[6]);
      k.last = k.anchor = Fix.load(a[7]); k.startFix = Fix.load(a[8]); k.slowFix = Fix.load(a[9]); k.parkFix = Fix.load(a[10]); if (k.last != null) k.win.add(k.last);
      return k;
    } catch (RuntimeException e) { return new Tracker(); }
  }
}
