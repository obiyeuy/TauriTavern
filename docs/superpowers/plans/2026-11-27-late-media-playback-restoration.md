# 迟到媒体播放恢复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 日常修复已有自主执行授权，不进行例行确认，不提交或发布。

**Goal:** 迟到元数据事件不能修改退役媒体的时间或恢复播放。

**Architecture:** 在 `appendMediaToMessage()` 原私有恢复函数中按实际容器捕获元素，使用已有任务与 DOM 事实统一约束立即和延后恢复。媒体准备继续支持脱离文档的目标。

**Tech Stack:** JavaScript、jQuery、Android Browser Runtime、Node 24、既有 Tauri Android 构建。

**Spec:** `docs/superpowers/specs/2026-11-27-late-media-playback-restoration-design.md`

## Global Constraints

- Android 为交付目标；保留公开 void 返回、上下文入口、旧别名、媒体格式、URL 与事件。
- 保留现有按 URL 保存的共享 `Map` 语义；集合中更新一个目标不取消其他目标。
- 渲染状态继续属于实际 DOM，不写入 canonical 消息、metadata 或设备设置。
- 不新增播放器观察器、取消标志、缓存、生命周期包装或平行 renderer。
- 保留现有媒体准备、音频初始化、错误归属及当前聊天滚动规则。
- 保护已有混合修改与空暂存区，不提交、推送、发布或改写历史。

## Review Focus

- 新任务已经拥有容器，但旧元素尚未被替换：旧恢复必须停止。
- 整条消息被真实聊天清空流程移除：原容器仍包含旧元素也不能恢复。
- 媒体移至另一个连接的容器：挂载状态不能代替原归属。
- 集合中未更新的目标及连接在主聊天之外的预览：仍正常恢复原 URL 状态。
- 已有元数据、暂停媒体及挂载前准备：同一写入规则，准备兼容性保持。

### Task 1: 在原媒体恢复处完成归属核对

**Files:**
- Modify: `src/script.js` 的私有 `restoreMediaStates(targets, states)`
- Test: `tests/browser/message-formatting.test.mjs`
- Modify: `docs/FrontendGuide.md` 及生成镜像

**Interfaces:**
- Consumes: `mediaRenderTasks`、本次 `renderTask`、实际媒体容器、原 `Map<string, MediaState>`。
- Produces: 原 `appendMediaToMessage(mes, messageElement, scrollBehavior)` 及别名的正确播放恢复；不新增接口。

- [ ] Step 1: 在专用 task workspace 保存四个混合文件的起始内容和工作区输入哈希；阅读 brief 并记录现有分支、空暂存区和授权边界。
  Expected: 现有修改可与本项精确增量区分。
- [ ] Step 2: 使用原 Android renderer 扩展确定性媒体模型，断言退役媒体的 `currentTime === 0` 且没有播放调用；正向对照恢复 `17.8`，暂停媒体只恢复时间。
  Run: `node --experimental-vm-modules --test --test-concurrency=1 tests/browser/message-formatting.test.mjs`
  Expected: 原代码在退役／未挂载媒体的恢复断言失败，正向对照通过。
- [ ] Step 3: 在 `restoreMediaStates(targets, states)` 按实际容器遍历，每次写入前核对本次任务、原包含关系和 `isConnected`；同步指南及生成镜像。
  Expected: 所有恢复入口共用同一 guard，媒体准备与原 URL Map 保持。
- [ ] Step 4: 使用 task-done 执行上述 focused 命令，再运行 `pnpm run check`；完整检查未到达 UI 时补运行 `pnpm run test:ui`。
  Expected: focused 全部通过；完整检查记录真实结果，不绕过环境失败。
- [ ] Step 5: 逐路径自审并提供本项精确增量、证据和决定给一个独立只读 reviewer；只修正有证据的实质问题。
  Expected: 无未解决的重要审阅问题，已有混合修改保持。
- [ ] Step 6: 沿 `pnpm run android:build:personal` 构建并验证签名、包身份、ZIP 与 16 KiB 对齐；归档、核对哈希、清理本项 scratch，更新候选清单并继续。
  Expected: 可供安卓验收的当前 APK，明确未连接设备和完整检查的实际限制。
