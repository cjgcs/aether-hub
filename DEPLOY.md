# AETHER HUB · Cloudflare Pages 域名上线与手机端跨端同步指南

本看板已内置 **Cloudflare Pages Functions (`functions/api/sync.js`)**、**PWA 桌面应用支持 (`manifest.json` + `sw.js`)** 以及 **手机竖屏底部导航适配**，全程免费、免备案、自动 HTTPS，约 5 分钟即可通过你自己的域名在手机和电脑间无缝使用。

---

## 第一步：把项目推送到 GitHub 仓库

1. 在 [GitHub](https://github.com/new) 新建一个仓库（**Private 私有仓库**或 Public 均可），例如命名为 `aether-hub`。
2. 在当前项目文件夹打开终端，依次执行：

```bash
git init
git add .
git commit -m "feat: AETHER HUB with Cloudflare KV sync & mobile PWA"
git branch -M main
git remote add origin https://github.com/<你的用户名>/aether-hub.git
git push -u origin main
```

---

## 第二步：在 Cloudflare Pages 关联 GitHub 自动部署

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左侧菜单进入 **Workers & Pages** → 点击 **Create** → 选择 **Pages** → **Connect to Git**。
2. 选择刚刚创建的 `aether-hub` 仓库，按如下配置（纯静态零构建）：
   - **Production branch**：`main`
   - **Framework preset**：`None`
   - **Build command**：留空
   - **Build output directory**：`/`（或留空）
3. 点击 **Save and Deploy**，约 30 秒即可生成临时访问链接 `https://aether-hub.pages.dev`。

> 以后每次我们修改看板代码，只需 `git push`，Cloudflare Pages 会自动在 30 秒内全网同步更新！

---

## 第三步：开启免费 Cloudflare KV 跨端云同步

1. 在 Cloudflare Dashboard 左侧进入 **Storage & Databases → KV** → 点击 **Create a namespace**，名称填 `AETHER_KV`。
2. 回到你的 Pages 项目（`aether-hub`）→ **Settings → Bindings**（或 Functions → KV namespace bindings）→ 点击 **Add**：
   - **Variable name**（变量名，必须严格一致）：`AETHER_KV`
   - **KV namespace**：选择刚创建的 `AETHER_KV`
3. 进入 **Settings → Variables and Secrets** → 点击 **Add** 添加同步口令：
   - **Type**：选择 **Secret**（加密保存）
   - **Variable name**（必须严格一致）：`SYNC_PASSPHRASE`
   - **Value**：设置一个只有你自己知道的高强度同步口令（例如 `MyAether2026!@#`）
4. 进入 **Deployments**，点击最新一次部署右侧菜单选择 **Retry deployment**（让刚添加的 KV 绑定与环境变量立即生效）。

---

## 第四步：绑定你的自定义域名（自动签发 HTTPS）

1. 在 Pages 项目中进入 **Custom domains** → 点击 **Set up a custom domain**。
2. 输入你的域名（推荐二级域名如 `hub.yourdomain.com`，或根域名 `yourdomain.com`）。
3. 按页面提示完成 DNS 解析：
   - **如果域名 DNS 已经在 Cloudflare**：点击确认后自动添加 CNAME 记录，约 1–2 分钟自动签发 HTTPS 证书生效。
   - **如果域名在其他服务商（如阿里云/腾讯云/Namecheap）**：去域名控制台添加一条 `CNAME` 记录，主机记录填 `hub`，记录值填 `aether-hub.pages.dev`（或直接把域名 NS 迁入 Cloudflare 托管，解析速度更稳）。

---

## 第五步：手机端访问 & 添加到主屏幕（原生 App 体验）

1. 用手机浏览器打开 `https://你的域名`。
2. 点击右上角 **云同步图标 / 设置齿轮** → 输入你在第三步设置的 `SYNC_PASSPHRASE` 口令 → 点击 **「连接并同步」**。
   - 状态变为绿色 **☁ 已同步** 后，手机和电脑上的所有待办、番茄记录、复盘、收藏新闻与全球事件都会自动双向同步。
3. **像原生 App 一样安装到手机桌面（PWA）**：
   - **iPhone (Safari)**：点击底部分享按钮 `↑` → 选择 **「添加到主屏幕」** → 点击添加。
   - **Android (Chrome / Edge)**：点击右上角菜单 `⋮` → 选择 **「安装应用」** 或 **「添加到主屏幕」**。

---

## 隐私与安全说明

- 你的 `SYNC_PASSPHRASE` 口令仅保存在 Cloudflare 服务端加密环境变量中，不会出现在任何前端源码或 Git 仓库里；服务端使用 Web Crypto `SHA-256` 常量时间比对校验。
- 陌生人即使打开你的域名，也只能看到本地默认的演示/空白界面，无法读取或修改你的云端 KV 数据。
- 本项目依然 100% 兼容本地双击 `index.html` 离线使用。

---

## 第六步（可选）：1 分钟开启待办「邮件提醒」（Resend 免费 100 封/天）

如果你希望待办到点时自动给自己发一封提醒邮件：

1. 注册免费 [Resend](https://resend.com/) 账号 → 进入 **API Keys** → 点击 **Create API Key** 复制密钥（`re_...`）。
2. 打开 Cloudflare Pages 项目 → **Settings → Variables and Secrets** → 添加：
   - **Type**：Secret，**Variable name**：`RESEND_API_KEY`，**Value**：填入刚才复制的 `re_...` 密钥。
   - （可选）如已在 Resend 验证你的域名 `033330.xyz`，再添加一个普通变量 `RESEND_FROM`，值填 `AETHER HUB <remind@033330.xyz>`（未验证域名时默认用 Resend 自带测试发件人，仅支持发给你注册 Resend 时用的邮箱）。
3. 在 **Deployments** 中对最新部署点一次 **Retry deployment** 生效。
4. 打开 https://kb.033330.xyz/ → 点击右上角 **⚙️ 设置** → 在「提醒邮箱」栏填入你的邮箱 → 点 **「发送测试邮件」** 验证通过即可！
   - 无需配置邮件时，新建待办弹窗里的 **「📅 导出 .ics 加入系统日历」** 也能把定时提醒直接写入 iPhone / 安卓 / 电脑日历，关闭浏览器也能准时响铃。

