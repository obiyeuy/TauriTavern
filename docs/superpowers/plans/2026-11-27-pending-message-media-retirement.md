# 消息待完成媒体退役 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 日常修复已授权，不请求例行方案确认，不提交或发布。

**Goal:** 已退役的消息根不能接受未完成的媒体投影，其他目标继续正常准备。

**Architecture:** residency 模块在 materialization 前建立同一 mount lease，并统一完成根校验与构造；内部 materializer 订阅其原 `signal`，abort 时使原媒体任务映射失效，全部 root 退役与失败路径复用原 lease 关闭。控制器只编排投影。

**Tech Stack:** JavaScript、现有 ChatSurface lease／WeakMap、Android 身份的 Browser Runtime、Node 24、现有 Android 构建。

**Spec:** `docs/superpowers/specs/2026-11-27-pending-message-media-retirement-design.md`

## Global Constraints

- Android 为交付目标；媒体入口／void／旧别名、canonical 消息、路径、播放恢复与 participant v1 保持。
- 不新增 observer、取消标志、实例注册中心、轮询、宿主 API 或第二份 lease；同步 parentless materializer 返回保持。
- 不改变浏览器预加载及媒体等待策略；此处只阻止退役目标的延后投影。
- 保护所有已有混合修改及空暂存区，不提交、推送、发布、改写历史或安装到不可见手机。

## Review Focus

- 挂载 root 的 clear／delete／replacement／reset 必须在延后媒体接受前失效当前目标。
- 挂载前的 preparation fault、materializer failure 与非法返回也必须释放本次 lease，原错误保持。
- 同批独立预览目标与 detached 准备仍工作；不能用全任务取消影响另一个容器。
- lease 关闭针对当前媒体任务，不能只取消 materialization 时的一次旧请求。
- mount/content/runtime 三种真实寿命与扩展 disposer 协议不分裂；已接受播放器继续走原生命周期。

### Task 1: 将待完成媒体纳入原消息 lease

**Files:**
- Modify: `src/script.js` 的 concrete materializer 与媒体任务 owner
- Modify: `src/tauri/main/services/chat-surface/chat-surface-controller.js`
- Modify: `src/tauri/main/services/chat-surface/message-residency.js`
- Test: `tests/browser/message-formatting.test.mjs`
- Modify: `docs/FrontendGuide.md` 与生成镜像

**Interfaces:**
- Consumes: `createResourceLease().signal/close`、原 `materializeMessage(input)`、原 `mediaRenderTasks` 与实际 wrapper 目标。
- Migrates: 旧 `createMessageResidency()` 与控制器根校验归入 `materializeMessageResidency()`，保留一处构造和失败清理。
- Produces: 内部输入 `signal: AbortSignal`，由同一 mount lease 提供；公开 `updateMessageElement()` 与媒体入口不变。

- [x] Step 1: 记录当前分支／工作区／暂存区与六个文件起始内容，保护现有已交付改动。
- [x] Step 2: 扩展最高层测试，观察清空、删除和 preparation fault 后旧 root 接受播放器的失败，及同批预览保持的边界。
  Run: `node --experimental-vm-modules --test --test-concurrency=1 --test-name-pattern='pending media' tests/browser/message-formatting.test.mjs`
  Expected: 退役 root 被插入音频或保留观察器，明确的业务断言失败。
- [x] Step 3: residency 模块在调用 materializer 之前创建原 lease；composition 在渲染前登记 root 媒体任务失效。构造与根校验失败关闭它并保留原错误，删除旧 mount lease 构造路径与控制器根校验，同步指南。
- [x] Step 4: 运行最高层完整 focused 和现有 controller 覆盖，再运行 `pnpm run check`，补跑未到达的 UI。
  Expected: 受影响行为覆盖全部通过；完整检查的环境失败如实记录。
- [x] Step 5: 按精确 before 文件和差异作一次只读审阅，按实质问题进行一次 RED→GREEN 修复，并自审全部 root 退役／失败路径和真实调用者。
- [x] Step 6: 沿 canonical personal Android 入口构建、验签、核对 source 与 16 KiB 对齐；验证归档，清理本项临时材料及重复 APK，更新候选清单后继续。
