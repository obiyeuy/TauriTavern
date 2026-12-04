# TauriTavern Personal · Android

在 Android 手机上导入角色卡、连接模型服务，进行带角色设定、世界书和历史记录的 AI 对话。

这是由 **obiyeuy** 维护的 TauriTavern 个人分支，面向 **Android 8.0 及以上的 ARM64 手机**。应用管理本地聊天与设置，模型回答由你配置的服务提供；安装 APK 不包含 API 密钥或模型服务额度。

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [Português (Brasil)](README.pt-BR.md)

**[下载 Android APK](https://github.com/obiyeuy/TauriTavern/releases/latest)** · [使用与配置指南](docs/UserGuide.md) · [更新记录](https://github.com/obiyeuy/TauriTavern/releases) · [反馈问题](https://github.com/obiyeuy/TauriTavern/issues)

## 你可以用它做什么

| 功能 | 用途 |
| --- | --- |
| 角色与聊天 | 导入或创建角色卡，打开对话，编辑消息、切换回复、管理历史记录 |
| API 与模型 | 接入服务提供商或兼容 API，分别管理协议、地址、密钥和模型 |
| 预设与提示词 | 调整生成参数、系统提示词及模型要求的对话格式 |
| 世界书与用户设定 | 为故事提供背景知识，并设置你在对话中的姓名、头像和身份 |
| 扩展与媒体 | 使用已有的扩展入口、图片、音频和背景功能；具体兼容问题按实际用例排查 |
| 本地数据 | 管理聊天、角色和设置，使用导入、导出、迁移与备份功能 |

手机界面参考 Telegram 的 4 标签导航（**聊天 / 模型 / 工坊 / 设置**）、横向分组标签与 Bottom Sheet 底部弹窗交互。项目保留 SillyTavern 数据格式与扩展接口，并持续改进加载、窄屏操作和保存反馈。角色卡、MVU 脚本、扩展与外部服务各有自己的要求，不能用一次构建通过代表全部兼容。

## 界面预览

| 设置主页 | 底部弹窗选择器 | 模型与连接 | 工坊 |
| --- | --- | --- | --- |
| ![设置主页](docs/images/android-settings.webp) | ![底部弹窗选择器](docs/images/android-bottom-sheet.webp) | ![模型与连接](docs/images/android-model.webp) | ![工坊](docs/images/android-workshop.webp) |

## 从安装到第一条回复

1. 在 [Latest Release](https://github.com/obiyeuy/TauriTavern/releases/latest) 下载名称以 `android-arm64-v8a.apk` 结尾的文件，在手机上打开并按系统提示安装。
2. 打开应用，导入或创建一个角色。
3. 进入 **API 连接**，按服务说明选择协议，填写服务地址、API 密钥和模型。
4. 保存后点击 **连接**。服务提供模型列表时可以从列表选择；没有列表时填写完整模型 ID。
5. 打开角色并发送消息。需要单独验证请求时，可使用 **测试消息**，它会调用模型服务并可能产生用量。

首次配置只需要先接通服务。上下文模板、指令格式和其他进阶参数可以保持当前默认，等服务或角色卡明确要求时再改。

## 配置为什么分成几类

```mermaid
flowchart LR
    service["API 连接<br/>服务、协议、地址、密钥、模型"] --> request["向模型服务发送请求"]
    response["回复参数与预设<br/>上下文、回复长度、采样"] --> request
    story["角色、用户设定、世界书<br/>对话中的身份与知识"] --> request
    history["聊天记录<br/>已有消息与附件"] --> request
    request --> reply["生成回复并保存聊天"]
```

| 我想做什么 | 应该找哪类设置 |
| --- | --- |
| 换服务、换模型，或填写密钥 | API 连接 |
| 调整回复长度、上下文或随机程度 | AI 响应配置／生成参数 |
| 导入预设，或保留一套可复用的回复参数 | 预设管理 |
| 修改系统提示词或模型要求的消息格式 | 高级格式化设置 |
| 设置角色背景和故事知识 | 角色管理、世界信息／世界书 |
| 设置“我”在故事中的身份 | 用户设定管理（Persona） |
| 调整字体、主题、发送习惯 | 用户设置 |
| 调整应用性能、数据目录或备份 | TauriTavern 设置 |

“用户设定”是故事中的你，“用户设置”是应用的使用偏好。它们也都不是 API 凭据。[配置指南](docs/UserGuide.md#配置地图)进一步说明了各项作用和保存方式。

## 手机更新与数据保存

公开 APK 已在[本仓库 Releases](https://github.com/obiyeuy/TauriTavern/releases)提供。后续升级下载同包名、同签名的个人版 APK，使用 Android 安装器覆盖安装，通常无需卸载或清空数据。

| 项目 | 约定 |
| --- | --- |
| 安装身份 | `com.tauritavern.personal`，沿用原个人签名 |
| 稳定版 Stable | 面向日常使用，按版本号判断更新 |
| 测试版 Canary | 仅在该渠道确有发布时可用，按源码提交判断更新 |
| 更新提示 | 应用启动时主动检查 GitHub，也可在“TauriTavern 版本”中手动检查 |
| 安装方式 | 打开 Release 下载 APK，由 Android 安装器确认安装 |

应用没有后台通知推送，也不会自动安装 APK。发布稳定版不会同时创建 Canary 更新；旧测试包没有提示时，先核对所选渠道，再手动检查。[更新排查步骤](docs/UserGuide.md#手机更新)。

聊天和配置由应用本地管理；请求模型时，会将生成所需的消息与设定发送给你选择的服务。本地保存不等于所有处理都离线。密钥保存后隐藏原文，页面显示“已保存”时，不需要因为输入框留空而反复重填。

诊断报告默认仅导出技术元数据。附带详细日志、设置和 API 正文需要主动选择，详细内容可能包含聊天上下文；导出不会自动上传。[数据与诊断说明](docs/UserGuide.md#数据保存与诊断)。

## 遇到问题

先保留完整错误文字，并区分失败发生在“保存配置”“连接服务”“生成回复”还是“角色脚本运行”。例如 404 通常应检查地址和协议，503 表示服务暂时不可用；它们都不直接说明本地密钥丢失。

提交 [Issue](https://github.com/obiyeuy/TauriTavern/issues) 时附上应用版本、手机与系统版本、操作步骤、预期结果和实际报错。MVU 问题还需要对应角色卡／扩展的版本与脚本错误信息。分享截图和详细报告前检查其中的个人内容。[常见问题](docs/UserGuide.md#常见问题)。

## 开发与贡献

普通使用直接安装 APK。需要修改源码时，推荐 **Node.js 24、pnpm 11、Rust stable**；Android 构建还需要 **JDK 21、Android SDK 36、NDK r29** 和相应签名配置。

```sh
git clone https://github.com/obiyeuy/TauriTavern.git
cd TauriTavern
pnpm install --frozen-lockfile
pnpm run check
pnpm run android:build:personal
```

[文档导航](docs/README.md) · [个人开发与发布](docs/PersonalDevelopment.md) · [Android 开发](docs/AndroidDevelopment.md) · [贡献指南](CONTRIBUTING.md)

日常改动通过任务分支和 PR 进入 `dev`，稳定发行使用经审核的 `main`。本仓库当前维护 Android ARM64 的构建与交付；保留的其他平台源码不等同于提供相应个人版安装包。

## 来源与许可证

基于 [Darkatse/TauriTavern](https://github.com/Darkatse/TauriTavern)，使用 [SillyTavern](https://github.com/SillyTavern/SillyTavern) 与 [Tauri](https://tauri.app/)。保留上游历史、作者与贡献者署名；原标识设计来自 [@shiyue137](https://github.com/shiyue137)。

源码采用 [AGPL-3.0](LICENSE)。
