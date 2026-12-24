# 猫猫资料库（MaoMao Library）

> 个人学习与工作资料索引库：**本机登录版** + **公网公开版（电脑端 / 手机端 PWA）** + **安卓 WebView 客户端**
> 三大分类：无人机测绘技术 · 融媒体中心 · 数字媒体系宣传部

## 在线体验

| 端 | 链接 |
|---|---|
| 电脑端 | https://maomao-library.app.workbuddy.host/?sharecode=TKHB6O47PC |
| 手机端（可安装到主屏幕） | https://maomao-library-mobile.app.workbuddy.host/?sharecode=7E7CXOFDLW |

公开版是脱敏后的资料目录：支持在线查看（**自托管富预览**：Word 保留标题 / 列表 / 表格 / 图片，Excel 多工作表表格，PPT 按原版坐标还原每一页幻灯片）与下载；已剔除简历、成绩测评、班级名单等隐私文档，大型数据集只展示目录。完整索引仅本机登录版可见。

> **访问验证**：电脑端、手机端与安卓客户端均已开启访问密码验证——打开链接后需先输入访问密码才能查看目录与预览（密码由站长单独告知，不写入本仓库）。本机登录版使用独立的账号 + 密码。

## 功能概览

- **本机版** `MaoMaoLibrary/`：只读扫描指定目录 → 关键词打分自动分类 → 同名去重合并 → 零依赖 Node 服务（仅监听 `127.0.0.1`，登录会话 + API 访问密钥）→ 搜索 / 分类 / 类型 / 来源筛选、列表与卡片视图、调用系统默认程序打开文件、资源管理器定位、复制路径。
- **公开版生成** `MaoMaoLibrary/tools/build-public.js`：脱敏过滤；≤20MB 的文档类原文件复制托管；**在线预览默认走自托管渲染**（`MaoMaoLibrary/tools/render-office.js`：docx→mammoth，xlsx/xls→SheetJS，pptx→自研幻灯片渲染，支持背景渐变与透明、文字框段落、图片、表格、主题色；图片等素材输出到 `view_media/`），依赖缺失或渲染失败时自动降级为纯文字抽取预览；电脑端列表另提供可选的「Office网页版」外链（`view.officeapps.live.com`，由微软服务器抓取带 `sharecode` 的文件直链，需外网、可能偶发不可用）；`pdf / 图片` 浏览器原生打开；其余提供原文件下载（下载后可用 WPS / Office 编辑）；大型资料包/数据集标注「仅目录」。
- **电脑端** `PublicLibrary/`：三栏桌面布局（侧栏分类/类型/来源 + 列表/卡片视图）。
- **手机端** `PublicMobile/`：卡片流 + 顶栏搜索 + 分类/类型横向标签 + 分享按钮 + PWA（`manifest.webmanifest`、`sw.js`、图标、安装提示条）；`tools/build-mobile-inline.js` 将样式、目录数据、脚本内联为单文件 `index.html`，避免首屏并发子资源请求。
- **安卓客户端** `AndroidApp/`：WebView 壳，预置手机端链接，支持站内查看、文件下载（DownloadManager 自动带 Cookie）、返回键回退、断网重试页、猫爪图标。
- **云端打包** `.github/workflows/build-apk.yml`：推送到 GitHub 自动构建 `app-debug.apk` 并上传为 Artifact。

## 目录结构

```
.
├─ MaoMaoLibrary/              # 本机登录版（Node，零第三方依赖）
│  ├─ server.js                 # HTTP 服务：登录/会话/API 密钥/静态资源/打开与定位
│  ├─ public/                   # 登录版前端（index.html / style.css / app.js / 图标）
│  ├─ tools/
│  │  ├─ init-auth.js           # 生成 auth.json（仅存加盐哈希）并打印一次明文凭据
│  │  ├─ build-index.js         # 只读扫描本机目录，生成 data/library.json 索引
│  │  ├─ build-public.js        # 生成脱敏公开版目录、托管文件与在线预览页
│  │  ├─ render-office.js       # 自托管富预览渲染（docx / xlsx / pptx）
│  │  ├─ package.json           # 预览渲染依赖（mammoth / xlsx / @xmldom/xmldom）
│  │  └─ build-mobile-inline.js # 手机端单文件内联构建
│  └─ data/, runtime/, auth.json   # 运行时产物（已 gitignore）
├─ PublicLibrary/              # 电脑端公开站（静态；index.template.html 为模板，生成物 index.html / files/ / view/ / catalog.js 已 gitignore）
├─ PublicMobile/               # 手机端 PWA（index.template.html 为模板；生成物已 gitignore）
├─ AndroidApp/                 # 安卓 WebView 壳工程（Gradle 8.7 / AGP 8.5.2 / JDK 17）
├─ .github/workflows/          # build-apk.yml 云端打包
├─ LICENSE                     # MIT
└─ README.md
```

## 本地运行

环境：Node.js 18+（开发环境为 Node 22）。

### 1. 启动本机登录版

```bash
cd MaoMaoLibrary
node tools/init-auth.js                 # 生成 auth.json，终端会打印登录账号/密码/API 密钥
# 也可以指定账号密码：node tools/init-auth.js 你的账号 你的密码
node server.js                          # 默认 http://127.0.0.1:8931/
```

- 登录后右上角可退出；接口鉴权同时支持会话 Cookie 与请求头 `X-Api-Key`（`/api/library`、`/api/open`）。
- 端口 8931–8940 自动顺延；只绑定回环地址，局域网不可直接访问。

### 2. 重新扫描索引

```bash
node tools/build-index.js
```

扫描范围、排除目录、折叠为「资料包」的数据目录、分类关键词权重均在文件顶部 `ROOTS / EXCLUDE_DIRS / COLLAPSE / KW` 中配置（默认是作者本机路径，请按实际环境修改）。扫描全程只读，不会移动或修改任何原文件。

### 3. 生成公开版

```bash
(cd tools && npm install --registry=https://registry.npmmirror.com)   # 安装预览渲染依赖（仅首次）
node tools/build-public.js              # 读取 data/library.json，输出 PublicLibrary/{catalog.js,files/,view/,view_media/}
node tools/build-desktop-inline.js      # 由 PublicLibrary/index.template.html 生成单文件 index.html（内联 css/gate/catalog/app）
# 手机端复用同一份目录数据与文件：
cp PublicLibrary/catalog.js PublicLibrary/favicon.ico PublicMobile/
cp -r PublicLibrary/files PublicLibrary/view PublicLibrary/view_media PublicMobile/
node tools/build-mobile-inline.js       # 由 PublicMobile/index.template.html 生成单文件 index.html
```

随后把 `PublicLibrary/` 与 `PublicMobile/` 作为两个静态站点部署（本项目使用 WorkBuddy「发布为应用」）。访问链接带 `sharecode`，首次打开后写入访问凭证 Cookie。各站点 `app.js` 顶部的 `SHARE_CODE` 需与部署链接中的 `sharecode` 保持一致（分享链接与可选的「Office网页版」外链会用到）。

### 4. 构建安卓 APK

- **云端**：推到 GitHub 后，`.github/workflows/build-apk.yml` 自动运行，在该次 Actions 运行页的 Artifacts 下载 `MaoMaoLibrary-debug-apk`；
- **本地**：Android Studio 打开 `AndroidApp/`，菜单 `Build → Build APK(s)`。
- 更多见 `AndroidApp/README.md`。

## 隐私与数据安全

- **本仓库不含任何真实资料索引、原文件、账号哈希、API 密钥或凭据文本**；`.gitignore` 已排除 `MaoMaoLibrary/auth.json`、`MaoMaoLibrary/data/`、`PublicLibrary/{files,view,catalog.js}`、`PublicMobile/{files,view,catalog.js,index.html}` 等运行时/生成数据。
- 公开版脱敏规则集中在 `MaoMaoLibrary/tools/build-public.js` 的 `SENSITIVE` 正则、`NAMES` 名单与 `JUNK_TITLE` 过滤；三分类之外的「综合资料」默认不公开。可按自身需要审阅调整。
- **访问密码门**（`MaoMaoLibrary/tools/gate.client.js` / `gate.css` / `gate.html`，构建时注入首页与每个在线预览页）：校验通过后写入 **`sessionStorage`**（仅当前标签页 / 当前 App 会话有效）——同一标签内刷新无需重输；**关闭标签页、关闭浏览器，或在手机上清理后台 / 划掉 App 后再次打开，需要重新输入密码**；页面右上角/页脚「退出」可立即清除。它属于**纯前端软门禁**（密码只存校验值、不存明文），适合挡住随手点开链接的人；静态站点无法替代服务端鉴权，直链文件（`files/`）与预览页源码仍可能被绕过页面直接访问，如需严格保密请改用带服务端登录的部署方式。
- **在线预览**：默认「查看」走**自托管预览页**（构建时本机渲染生成，不依赖外部服务，国内外网络均可打开；PPT 按逐页幻灯片还原，复杂动画、艺术字与特殊字体从简；图片素材放在 `view_media/`）。电脑端列表另有可选的「Office网页版」小链接，调用 Microsoft 在线预览查看完全一致的版式；它会把文件直链（含 `sharecode`）交给微软服务器抓取，依赖外网且可能偶发报错，仅作为补充入口。
- 若重新部署到自己的域名/托管，请使用自己的分享凭证，不要把参考链接中的 `sharecode` 当作通用密钥。

## License

MIT © 2026 wndldz
