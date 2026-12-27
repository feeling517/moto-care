# 機車保養提醒：安卓版原始碼

背景偵測騎車並計算里程（Java），畫面共用上一層的網頁檔（WebView）。需要安卓 8 以上，App 不申請網路權限。

## 編譯
需要 JDK 17、Android SDK（platform 36、build-tools 36.0.0）與 Gradle 9.9.4。`build.ps1` 預設它們在 `C:\Android\Sdk` 和 `C:\Android\gradle`，路徑不同請自行修改。

```powershell
pwsh android/build.ps1
```

會跑背景服務測試並產生 APK。畫面需要 1.3.0 以上的網頁檔，才有背景偵測功能。

## 簽署
金鑰不在儲存庫裡。沒有金鑰時會用測試簽章，編出來的 APK 不能覆蓋更新 Releases 上的正式版。

## 主要檔案
- `Tracker.java`：停車判斷與里程計算，規則和 `core.js` 相同
- `RideService.java`：背景定位
- `Detector.java`、`EventReceiver.java`：偵測開始騎車
- `Store.java`、`Notes.java`：行程佇列、通知與保養提醒
