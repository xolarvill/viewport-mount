# 交付说明：让编码 agent 打开「已排好视口的 Viewport Mount 窗口」

状态：**未完成，移交其他 agent。** 本文档记录原始需求、约束、已验证的浏览器事实，以及为什么在 victor 的机器上做不出来。接手者请先读「已证实的事实」，不要重复已排除的路线。

## 需求（用户原话要点）

1. Viewport Mount 对 web 开发有实际价值，希望在**使用编码 agent 的过程中**也能用上。
2. 痛点：agent 干活时通常自己开一个全新的调试 Chrome，里面没有任何 cookie、插件；agent 干完之后，用户没有一个现成的地方查看页面在多种宽度下的表现。
3. 目标行为：**agent 结束时，在用户的 Mac 上弹出一个新的 Chrome 窗口，窗口里已经是 Viewport Mount 的预览页**，页面按 7 个视口取景排好，用户可以立刻肉眼验收。是「agent 替人打开一个好看的检查页」，不是 headless 截图。
4. 参考场景：`shopify dev` 会弹出一个全新的、独立的 Chrome 窗口（独立 profile，无 cookie、无插件）。这是**场景类比**，不要求照抄实现。
5. 默认 7 个视口（个人习惯）：iPhone SE、iPhone 15、iPad mini、iPad Pro 13、1920（FHD）、2K、Ultrawide（带鱼屏 21:9）。4K 默认不放（一屏看不完）。
6. 必须 **agent / harness 中立**，不能只服务 Claude Code：给出通用命令，任何 agent 都能调用。
7. 交付形式：命令 + **两个 skill**——一个指导安装，一个指导在真实 web 开发中怎么用。
8. 工程规范：按用户全局规则，复杂任务分层、每层单独提交；文档放 `docs/`；无需询问即可做的可逆决策直接做。

## 已验证的浏览器事实（Chrome 158.0.8127.108，macOS）

以下都是在本机实测的结论，结论可靠：

| 路线 | 结果 |
|---|---|
| `--load-extension=…`（直接启动系统 Chrome，带/不带 `--disable-extensions-sandbox`） | 扩展**未加载**。`chrome://extensions` 为空；`/json/list` 里没有本扩展的 service worker |
| Playwright `launchPersistentContext({ headless:false, executablePath: Chrome, ignoreDefaultArgs:['--disable-extensions'], args:['--load-extension=…'] })` | 同上，扩展未加载 |
| Playwright 默认 Chromium 无头 | 扩展不加载（预期） |
| 系统 Chrome 无头 | 扩展不加载（预期） |
| CDP `Extensions.loadUnpacked` | 返回 `Method not available.`（Chrome 拒绝外部 CDP 加载扩展） |
| CDP `Extensions.getExtensions` | `Method not available.` |
| CDP `Browser.setStartupPages` | `wasn't found`（该版本不存在此方法） |
| `Browser.close`、`Target.getTargets` | 可用 |
| Playwright `route` 在普通 iframe 上剥离 `X-Frame-Options` / CSP | **可用**：普通网页中的 393px iframe 里 `innerWidth === 393`（有界面 Chrome，非无头）。即「在独立窗口里拦截网络头」这条路本身是通的，问题只在扩展装不进去 |

另外：在本机启动带 `--load-extension` 的 Chrome 时，Chrome 会弹出「是否保留扩展」确认，系统提示 **“Viewport Mount Keep”**（Puppeteer/Playwright 同类问题的已知提示）。只要用户点一次「保留」，扩展就会被保留并加载——但这需要人在窗口前点，终端里的后台进程无法代点。macOS 的辅助功能权限也未授予 `osascript` 发送按键（`System Events` 报 1002），所以不能自动点击。

还不能确认：扩展的用户 ID 在 ClickUp「保留」后是否与 `manifest.json` 的 `key` 推导出的 ID（`kfdcfibjgdeimjghgjjehpdniclkakno`）一致。若一致，可以预先拼出 `chrome-extension://<id>/preview.html?url=…` 并在启动时直接打开；若不一致，就要在保留后读取真实 ID 再打开。**接手者第一件事应验证这一点。**

## 已写的代码（已按要求删除，未提交）

为避免重新踩坑，下面是被删掉、但设计上仍然合理的部分，可参考重写：

- `manifest.json`：
  - 增加 `"key": "<RSA 公钥 DER base64>"`（本机生成，ID 为 `kfdcfibjgdeimjghgjjehpdniclkakno`）。
  - `permissions` 中 `declarativeNetRequestWithHostAccess` 改为 `declarativeNetRequest`（无需点击授予；host 权限已由 `<all_urls>` 覆盖）。
- `preview.js`：`init()` 优先读取 `location.search`：
  - `?url=<目标页>`
  - `?devices=iphone-se,iphone-15,ipad-mini,ipad-pro-13,fhd,qhd,ultrawide`（按 `presets.js` 的 id，也支持自定义设备 id）
  - `?widths=1920x1080,1600`（纯尺寸，标题「自定义」）
  - 没有参数时回落到原有 pending / session 逻辑。URL 用 `normalizeUrl` 处理省略协议的情况。
  - 注意：preview.js 的 URL 会被启动页固定；用户之后在预览页改视口会写入 session，但带参数的启动每次都会覆盖，需要决定是否只读一次。
- `tools/dev.mjs`：命令行解析（`--set default|full`、`--devices`、`--widths`、`--profile`、`--print`）、查找 Chrome（含 Brave/Edge/Chromium 路径）、版本检查（≥137）、独立 profile 目录（`~/Library/Application Support/viewport-mount/chrome-profile`）、CDP 加载扩展并确认运行、失败时删除 profile 并明确报错、成功后将预览页设为启动页并退出、再以同样 profile 启动 Chrome。
- `package.json`：把仓库根目录本身作为 npm 包，`bin.viewport-mount → tools/dev.mjs`。

## 失败的根因

1. **「无点击」这一步在这台机器上无法达成。** 所有能自动加载扩展的 API 都被 Chrome 158 关闭或不存在；唯一可行路径（`--load-extension` + 用户点「保留」）需要人工点击，而 agent 不能点。
2. **`shopify dev` 不是同一类问题。** Shopify 弹的是普通网页（在它自己的服务器上），打开新窗口不需要把任何插件装进窗口；本需求要的是把扩展本身塞进一个没有扩展的浏览器，受扩展安全策略限制。
3. **误判成本高、纠正成本也高。** 我先基于旧版文档的理论答应可行，后在实现时才发现实际浏览器行为与文档不符，浪费了一轮。
4. **验证渠道受限。** 本会话里 Playwright 打开的有界面 Chrome 出现异常，且无法获知用户默认 Chrome 的状态，导致需要多轮探测才确认扩展加载失败。

## 建议的后续方案（接手者请自行验证后取舍）

按可行性排序：

1. **「agent 给链接、用户点一下」**（无需任何 Chrome 策略绕过，推荐）：
   - 扩展已安装、已启用（一次性的手动安装，写进安装 skill）。
   - agent 在完成时说：`打开 <chrome-extension://<id>/preview.html?url=…&devices=…>`，或把链接写进文件 / 最终消息。用户点击即一次看到 7 个视口。
   - 完全 harness 中立；不依赖 Chrome 版本行为；无需用户去改开发者选项。
   - 代价是用户要自己点一下链接；窗口仍是用户自己的 Chrome，不是全新 profile。
2. **独立窗口 + 首次保留**：用户第一次运行命令时在窗口里点一次「保留扩展」，之后复用同一 profile 就无需再点。是否真的「一次就永久加载」需要在 Chrome 设置里实测（`chrome://extensions` 显示为已启用、`/json/list` 有本扩展 service worker）。
3. **有界面 Chrome + Playwright `route` 剥头，不用扩展**：实测有效，但是另一套界面（需把 preview 页做成不依赖 `chrome.*` 的独立静态页，去掉 `declarativeNetRequest`、`scripting` 依赖）。相当于是第二个产品，不是「复用扩展」。
4. **不要走**：CDP `Extensions.loadUnpacked`、依赖 `--load-extension` 无提示生效、headless、或要求用户修改 macOS 辅助功能权限。

## 两个 skill 的计划（未写）

- `viewport-mount-install`：安装与启用扩展，确认 `chrome://extensions` 中已启用；给出一条测试链接确认能打开 7 视口预览。
- `viewport-mount-usage`：何时用（交付前按断点对照检查）、常用命令/链接模板、如何解读每个视口（真实 CSS 宽度，非缩放）、同步滚动与「真实窗口打开」的用法、局限（被嵌入页面限制、登录态需要正常 profile）。

## 验收标准

- 在用户默认 Chrome 中，一次操作后能看到 7 个视口（iPhone SE 375、iPhone 15 393、iPad mini 768、iPad Pro 13 1024、FHD 1920、QHD 2560、Ultrawide 3440），每个视口内部 `innerWidth` 等于设备宽度。
- 全程不需要用户修改 Chrome 开发者选项、不需要授予辅助功能权限。
- 若保留「独立窗口」路线，则首次点击一次后，后续调用不再需要任何点击。
