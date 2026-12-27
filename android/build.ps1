# 用法：pwsh android/build.ps1 [gradle 工作名稱…]；不填就跑測試並產生正式版 APK
# 專案路徑有中文，安卓工具不支援，所以先同步到純英文路徑再編譯
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot; $work = 'C:\Android\work\motocare'
$tasks = $args ? $args : @(':app:testDebugUnitTest', ':app:assembleRelease')
$web = (Test-Path "$root\app\version.js") ? "$root\app" : $root   # 公開儲存庫的網頁檔直接放在根目錄
robocopy $web "$work\app" *.js *.css *.html *.png *.webmanifest /PURGE /NFL /NDL /NJH /NJS /NP | Out-Null; if ($LASTEXITCODE -ge 8) { throw '同步網頁檔失敗' }
robocopy $PSScriptRoot "$work\android" /MIR /XD build .gradle /XF local.properties /NFL /NDL /NJH /NJS /NP | Out-Null; if ($LASTEXITCODE -ge 8) { throw '同步安卓原始碼失敗' }
$env:ANDROID_HOME = 'C:\Android\Sdk'
Push-Location "$work\android"
try { & C:\Android\gradle\gradle-9.9.4\bin\gradle.bat --console=plain "-PkeyDir=$root\android-key" @tasks; $code = $LASTEXITCODE } finally { Pop-Location }
$apk = "$work\android\app\build\outputs\apk\release\app-release.apk"
if ($code -eq 0 -and $tasks -match 'Release') { Copy-Item $apk "$root\機車保養.apk" -Force; "完成：$root\機車保養.apk" }
exit $code
