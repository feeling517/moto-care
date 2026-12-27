package app.motocare;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import com.google.android.gms.location.*;

public class EventReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    String a = String.valueOf(i.getAction()), id = i.getStringExtra("id");
    switch (a) {
      case "yes": case "no":
        if (id == null) return;
        Store.answer(c, id, a.equals("yes")); Notes.nm(c).cancel(id, 10); if (a.equals("yes")) Notes.due(c); MainActivity.poke(); break;
      case "daily": Notes.channels(c); Notes.due(c); break;
      case "transition":
        if (!ActivityTransitionResult.hasResult(i)) { Store.log(c, "收到偵測訊號，但沒有內容"); return; }
        for (ActivityTransitionEvent e : ActivityTransitionResult.extractResult(i).getTransitionEvents()) {
          boolean in = e.getTransitionType() == ActivityTransition.ACTIVITY_TRANSITION_ENTER;
          long age = (SystemClock.elapsedRealtimeNanos() - e.getElapsedRealTimeNanos()) / 1_000_000_000L;
          moving(c, in, (e.getActivityType() == DetectedActivity.IN_VEHICLE ? "乘車" : "騎車") + "（" + age + " 秒前）", age < 600);
        } break;
      case "test": if (BuildConfig.DEBUG) moving(c, i.getBooleanExtra("in", true), "測試", true); break;
    }
  }
  private void moving(Context c, boolean in, String what, boolean fresh) {
    Store.flag(c, "moving", in); Store.log(c, (in ? "偵測到開始" : "偵測到結束") + what);
    if (in && fresh && Store.flag(c, "auto")) RideService.launch(c, "auto");
  }
}
