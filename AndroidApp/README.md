# 猫猫资料库 · 安卓客户端（WebView 壳）

把线上「手机版」网页（PWA）包装成原生安卓 App：启动直达 `https://maomao-library-mobile.app.workbuddy.host/?sharecode=7E7CXOFDLW`，支持站内查看、文件下载（系统下载管理器 + 自动携带访问凭证）、返回键回退与断网重试页。

## 方式一（最快，免打包）：直接用 PWA
手机浏览器打开手机端链接 → 浏览器菜单 / 页面提示点「安装应用 / 添加到主屏幕」→ 桌面出现「猫猫资料库」图标，全屏独立窗口运行，和 App 一样。

## 方式二：云端自动打包 APK（无需安装 Android Studio）
1. 本仓库根目录自带 `.github/workflows/build-apk.yml`；把仓库推到 GitHub 后会自动触发构建（也可以在仓库 Actions 页手动点 `Run workflow`）；
2. 构建完成后，在该次运行页面的 Artifacts 里下载 `MaoMaoLibrary-debug-apk`，解压得到 `app-debug.apk`；
3. 传到手机安装（需允许“安装未知来源应用”）。调试版 APK 使用默认 debug 签名，适合自用与分享给同学安装。

## 方式三：本地 Android Studio 打包
1. 用 Android Studio 打开本目录（需 JDK 17，AGP 8.5.2，Gradle 8.7，compileSdk 34）；
2. 等待同步后菜单 `Build → Build Bundle(s) / APK(s) → Build APK(s)`；
3. 产物在 `app/build/outputs/apk/debug/app-debug.apk`。

## 修改目标地址 / 应用名
- 目标地址：`app/src/main/java/com/maomao/library/MainActivity.java` 里的 `HOME_URL`
- 应用名：`app/src/main/res/values/strings.xml`
- 图标：`app/src/main/res/mipmap-*/ic_launcher.png`
