# 聊天媒体删除确认 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 用户已授权日常修复自主推进；保持未提交，不询问例行设计或继续确认。

**Goal:** 聊天媒体删除只修改原目标，文件删除失败保持引用可重试。

**Architecture:** 原 `deleteMessageMedia()` 捕获并核对 canonical 聊天身份、消息及媒体引用，消费原服务器删除结果；保存与渲染继续由现有入口负责。

**Tech Stack:** JavaScript、jQuery、Popup、Node 24 Browser Runtime。

**Spec:** `docs/superpowers/specs/2026-11-27-message-media-deletion-design.md`

## Global Constraints

- 交付目标为 Android；公开 URL、布尔删除 API、成功事件、聊天格式和按钮选项保持。
- 位置来源使用 `getCurrentChatLocationIdentity()`，不建立第二份状态或新的宿主接口。
- 原聊天 writer 拥有保存错误；跨媒体文件与聊天保存不承诺原子事务。
- 不提交、推送、创建 PR、合并、改写历史或处理无关修改。

## Review Focus

- 确认等待后原楼层已属于其他聊天或消息，不应删除新目标。
- 文件请求等待中原目标改变，已发生的文件删除须明确报告，不修改新引用。
- HTTP、传输失败和批量部分成功保留可重试引用。
- 仅删除引用不删除文件；单条删除保留仍存在的当前媒体。
- legacy 媒体别名、现有保存错误归属及事件消费者保持。

### Task 1: 完整修复原媒体删除流程

**Files:**
- Modify: `src/scripts/chats.js`
- Test: `tests/browser/message-media-deletion.test.mjs`
- Modify: `docs/FrontendGuide.md` 及由 `pnpm run skills:tt-docs` 更新的对应镜像

**Interfaces:**
- Consumes: `getCurrentChatLocationIdentity()`, canonical `chat[]`, `deleteMediaFromServer(url, silent) -> Promise<boolean>`, `saveChatConditional()`, `appendMediaToMessage()`
- Produces: 原按钮与原 API 的安全删除确认，没有新增外部接口。

- [x] Step 1: 使用实际媒体删除按钮复现确认期间来源改变与 HTTP 失败，记录 RED 结果。
- [x] Step 2: 原入口捕获和核对目标，服务器确认后移除引用；维护原选择，原 writer 保存每项已确认结果后才继续。
- [x] Step 3: 扩展同一流程覆盖请求等待、重试、批量部分结果、保存失败、重复 URL 和仅移除引用；每个已确认缺陷验证 RED → GREEN。
- [x] Step 4: 更新前端说明并同步文档镜像，运行 focused tests 和 `pnpm run check`，记录真实结果和无法执行的验收。
- [x] Step 5: 逐入口自审与精确增量独立审阅；归档必要证据，清理已不再使用的任务材料，更新候选清单。

## 当前候选

| 优先级 | 证据与影响 | 下一步验证 |
| --- | --- | --- |
| P1 已修复 | 媒体删除的目标、文件 ACK、批量进度与重复 URL | 12/12 行为、完整浏览器 300/300、UI 191/191、Rust 1277/0/1、Clippy 通过；完整检查只有缺少 actool 的环境失败 |
| P0 设备待验 | 用户报告第三方聊天 API 404，以及 API 配置和图片重启丢失；当前包缺少本次手机验收 | 连接手机后捕获真实请求并完成强制停止、重开验证 |
| P1 设备待验 | 实际角色卡 MVU 错误尚无当前堆栈 | 原角色卡及扩展链路真机复现 |
| P1 源码待复现 | `appendMediaToMessage()` 延后提交媒体 DOM；已有媒体的旧回调可在新空媒体投影后执行，且仍调节当前聊天滚动 | 用同一真实消息根的连续投影和明确的异步完成验证，先证明旧 DOM／滚动实际回流再修复 |
| P2 源码待复现 | `expandMessageMedia()` 在确认媒体索引存在前读取其 title | 先排查共同媒体投影的来源，避免只处理过期控件的表面异常 |

## 交付

本项改动未提交；证据和实际边界见 `output/verification/message-media-deletion-20261127/validation.md`。整体持续优化目标仍在推进，设备与 APK 验收没有标记完成。
