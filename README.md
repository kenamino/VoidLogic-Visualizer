# Java Logic Visualizer — 桌面版

> **极客风 Java 类依赖关系可视化工具** · Electron · D3.js · Apple Silicon 原生支持

---

## 目录

1. [效果预览](#效果预览)
2. [快速开始（5 分钟上手）](#快速开始)
3. [功能说明](#功能说明)
4. [打包为 .app 安装包](#打包为-app-安装包)
5. [项目结构](#项目结构)
6. [常见问题](#常见问题)

---

## 效果预览

启动后你将看到一个**深夜蓝黑背景**的桌面应用：

- 左侧：类注册表 + 系统统计 + 图例 + 节点详情面板
- 右侧：D3 Force-Directed Graph 图谱（节点带呼吸灯 + 流光粒子）
- 顶部：品牌栏 + 统计数字 + 操作按钮
- 底部：实时状态栏（光标坐标 / 选中节点 / 平台信息）

---

## 快速开始

### 第一步：安装 Node.js

如果你的 Mac 还没有安装 Node.js，请按以下步骤操作：

1. 打开浏览器，访问 [https://nodejs.org](https://nodejs.org)
2. 点击 **"LTS"** 版本下载按钮（推荐 v20 或更高）
3. 双击下载的 `.pkg` 文件，按提示安装
4. 安装完成后，打开 **终端（Terminal）**，输入以下命令验证：

```bash
node --version   # 应显示 v20.x.x 或更高
npm --version    # 应显示 10.x.x 或更高
```

### 第二步：下载项目

将本项目文件夹（`java-logic-visualizer-electron`）放到你喜欢的位置，例如桌面或文稿文件夹。

### 第三步：安装依赖

打开 **终端**，进入项目文件夹：

```bash
# 将下面的路径替换为你实际放置的位置
cd ~/Desktop/java-logic-visualizer-electron

# 安装所有依赖（首次需要联网，约 1~3 分钟）
npm install
```

> **提示：** 如果网络较慢，可以先执行 `npm config set registry https://registry.npmmirror.com` 切换到国内镜像再安装。

### 第四步：启动应用

```bash
npm start
```

稍等 2~3 秒，桌面应用窗口将自动弹出，显示内置的 Demo 数据图谱。

---

## 功能说明

### 查看 Demo 演示

点击顶部 **`◎ DEMO`** 按钮，将加载内置的 5 个 Java 类演示数据（UserService、UserController、UserRepository、AbstractService、IRepository），展示继承、实现、调用关系。

### 解析你自己的 Java 文件

点击顶部 **`⬆ OPEN FILES`** 按钮，弹出解析面板，有三种方式导入文件：

| 方式 | 操作 | 适用场景 |
|------|------|----------|
| **拖拽文件** | 将 `.java` 或 `.zip` 文件直接拖入虚线框 | 快速导入少量文件 |
| **选择文件** | 点击 `📄 SELECT FILES` 按钮，在原生文件对话框中选择 | 选择 1~50 个 `.java` 文件 |
| **选择文件夹** | 点击 `📁 SELECT FOLDER` 按钮，选择整个 Java 项目文件夹 | 扫描整个项目（自动递归查找，最多 200 个文件） |

选好文件后，点击 **`▶ PARSE & VISUALIZE`** 开始解析，解析完成后图谱自动刷新。

### 与图谱交互

| 操作 | 效果 |
|------|------|
| **点击节点** | 高亮显示该节点的一级和二级关联路径，左侧面板显示详情 |
| **拖动节点** | 重新定位节点位置 |
| **滚轮缩放** | 放大/缩小图谱 |
| **拖动背景** | 平移整个图谱 |
| **点击背景空白处** | 取消高亮，恢复全图显示 |
| **右上角 `+` / `−` / `⌂`** | 放大 / 缩小 / 重置视图 |
| **悬停节点** | 弹出详情气泡（类型、包名、代码行数、复杂度、方法数） |

### 节点颜色含义

| 颜色 | 类型 |
|------|------|
| 紫色 `#b44fff` | `abstract` 抽象类 |
| 青色 `#00d4ff` | `interface` 接口 |
| 荧光绿 `#39ff14` | `class` 普通类 |
| 金黄 `#ffd700` | `@Service` 服务类 |
| 橙色 `#ff6b35` | `@Controller` / `@Repository` |

### 连线颜色含义

| 颜色 | 关系类型 |
|------|----------|
| 青色实线 | `extends` 继承 |
| 紫色实线 | `implements` 实现接口 |
| 橙色虚线 | `calls` 调用关系 |
| 金黄虚线 | `uses` 字段依赖 |

---

## 打包为 .app 安装包

如果你想将应用打包成可以在其他 Mac 上直接双击运行的 `.app` 文件：

```bash
# 针对 Apple Silicon (M1/M2/M3/M4) 打包
npm run build:mac-arm

# 针对 Intel Mac 打包
npm run build:mac-x64

# 同时打包两个架构（Universal Binary，体积较大）
npm run build:mac-universal
```

打包完成后，在 `dist/` 文件夹中找到 `.dmg` 安装包，双击即可安装到 `/Applications`。

> **注意：** 打包时 electron-builder 会下载额外的 Electron 二进制文件，首次打包需要联网，约需 5~10 分钟。

---

## 项目结构

```
java-logic-visualizer-electron/
├── package.json              ← 项目配置 & 构建脚本
├── README.md                 ← 本说明文档
├── src/
│   ├── main.js               ← Electron 主进程（窗口管理 + IPC + Java 解析器）
│   ├── preload.js            ← 安全桥接脚本（暴露 electronAPI 给渲染层）
│   └── renderer/
│       ├── index.html        ← 应用 UI 主页面（极客风布局 + 所有样式）
│       └── app.js            ← D3 图谱 + 交互逻辑 + 文件处理
└── node_modules/             ← 依赖包（npm install 后生成）
```

### 核心文件说明

**`src/main.js`** — Electron 主进程，负责：
- 创建应用窗口（支持 macOS 原生标题栏 + 流量灯按钮）
- 监听 IPC 事件：`open-file-dialog`、`open-folder-dialog`、`parse-java-content`
- 内置 Java 正则解析引擎（识别类/接口/枚举/Spring 注解/继承/实现/字段依赖）
- ZIP 压缩包解压（使用 `adm-zip`）

**`src/preload.js`** — 安全上下文桥，通过 `contextBridge` 将以下 API 暴露给页面：
- `window.electronAPI.openFileDialog()` — 打开原生文件选择对话框
- `window.electronAPI.openFolderDialog()` — 打开原生文件夹选择对话框
- `window.electronAPI.parseJavaContent(files)` — 调用主进程解析器
- `window.electronAPI.platform` / `.arch` — 平台信息

**`src/renderer/app.js`** — 前端核心逻辑：
- D3 v7 Force Simulation（弹力布局）
- 呼吸灯动画（`d3.transition` + `easeSinInOut`）
- 流光粒子（沿连线运动的小圆点）
- 点击涟漪特效
- 一级/二级路径高亮（BFS 广度优先遍历）
- 节点悬停 Tooltip

---

## 常见问题

**Q: 启动时提示 "无法打开，因为无法验证开发者"**

A: 这是 macOS Gatekeeper 的安全提示。右键点击应用 → 选择"打开" → 再次点击"打开"即可。或者在"系统设置 → 隐私与安全性"中点击"仍要打开"。

**Q: `npm install` 报错 "permission denied"**

A: 尝试在命令前加 `sudo`：`sudo npm install`，输入 Mac 登录密码即可。

**Q: 解析后图谱显示的节点很少，不完整**

A: 解析器基于正则表达式，需要标准的 Java 类声明格式。确保文件包含完整的 `public class Foo { ... }` 声明。注解类（`@interface`）暂不支持。

**Q: 选择文件夹后提示 "No .java files found"**

A: 请确认选择的是包含 `.java` 源文件的目录（如 `src/main/java/`），而非编译后的 `target/` 或 `build/` 目录。

**Q: 节点太多，图谱很乱**

A: 可以点击节点来高亮关键路径，隐藏无关节点。也可以拖动节点手动整理布局，或使用滚轮缩小视图。

**Q: 如何在 Windows 上运行？**

A: 将 `package.json` 中的 `build.mac` 改为 `build.win`，然后运行 `npm run build`。`npm start` 在 Windows 上同样可以直接运行（无需修改）。

---

*Java Logic Visualizer v2.0.0 · Electron + D3.js · 极客风桌面应用*
