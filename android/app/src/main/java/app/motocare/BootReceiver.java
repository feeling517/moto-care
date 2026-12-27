package app.motocare;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    String a = String.valueOf(i.getAction());
    if (!a.equals(Intent.ACTION_BOOT_COMPLETED) && !a.equals(Intent.ACTION_MY_PACKAGE_REPLACED)) return;
    Store.log(c, a.equals(Intent.ACTION_BOOT_COMPLETED) ? "手機重新開機" : "App 已更新");
    Notes.channels(c); Notes.schedule(c); Detector.sync(c);
    if (Tracker.load(Store.str(c, "k")).phase == Tracker.RIDING) RideService.launch(c, "auto");
    else if (Detector.standby(c)) RideService.launch(c, "standby");
  }
}
