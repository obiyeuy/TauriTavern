# 媒体异步渲染所有权 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 按已授权的日常修复推进，无例行方案确认，不提交或发布。

**Goal:** 旧媒体准备结果不能重新覆盖较新的消息投影或修改另一个聊天的滚动。

**Architecture:** 现有 `appendMediaToMessage()` 为实际媒体容器保留最近任务的所有权，所有入口使用同一检查；对未失效的目标继续原准备、恢复和滚动规则。

**Tech Stack:** JavaScript、jQuery、Browser Runtime、Node 24。

**Spec:** `docs/superpowers/specs/2026-11-27-media-render-ownership-design.md`

## Global Constraints

- Android 为交付目标；现有数据、URL、void 返回、别名及事件保持。
- 不在 canonical 消息或持久化设置增加渲染状态，不缓存媒体数据。
- 保留 jQuery 目标集合与脱离文档的消息准备，不建立平行 renderer。
- 保护前项的六路径未提交修改与空暂存区，不提交、推送、合并或改写历史。

## Review Focus

- 旧的非空媒体准备晚于新的空投影，不能重新插入图片。
- 同一根的不同后续请求只有最新结果可提交。
- 消息根移出当前聊天后，不影响当前聊天滚动。
- 集合中的单个根被更新，不应使其他仍有效的目标失效。
- 脱离文档的消息准备与原播放恢复继续可用。

### Task 1: 修复共同媒体投影入口

**Files:**
- Modify: `src/script.js`
- Test: `tests/browser/message-formatting.test.mjs`
- Modify: `docs/FrontendGuide.md` 及生成的对应镜像

**Interfaces:**
- Consumes: `appendMediaToMessage(mes, messageElement, scrollBehavior)`、原媒体准备 Promise、`chatSurface.scroll`、st-context 的原引用。
- Produces: 原入口／别名的正确 DOM 提交，不新增接口。

- [ ] Step 1: 复用实际消息格式化 fixture，通过公开媒体入口连续提交非空／空投影，验证旧回调实际回流。
- [ ] Step 2: 在共同入口定义最近任务所有权，过滤已过期的目标，原私有播放／滚动 helper 只操作仍有效的目标。
- [ ] Step 3: 核对实际不同根、集合及脱离文档的准备，扩展必要行为覆盖；保持原调用者和返回值。
- [ ] Step 4: 同步说明与镜像，运行 focused 与 `pnpm run check`，记录真实检查结果及未执行的设备验证。
- [ ] Step 5: 完成逐路径自审、一次精确增量只读审阅及必要修正；归档清理，保留未提交。

## 候选清单

| 优先级 | 证据与影响 | 验证方法 |
| --- | --- | --- |
| P1 本项待复现 | 延后媒体 DOM 提交没有最近任务检查，空投影后仍可能回流旧图片 | 实际消息根、公开入口及异步完成后的 DOM 结果 |
| P0 设备待验 | 第三方聊天 API 404、API 配置和图片重开 | 设备重连后捕获原请求／响应并冷启动验证 |
| P1 设备待验 | 原角色卡 MVU 错误 | 原扩展与卡的实际堆栈 |
| P2 待复现 | 过期媒体控件在检查索引前读 title | 优先修复共同投影所有权，再判断是否仍能复现 |
