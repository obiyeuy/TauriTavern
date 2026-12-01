# 聊天加载事件归属 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 日常修复、方案选择和持续推进已授权；不请求例行确认，不提交或发布。

**Goal:** 被新选择替代的聊天加载不再操作当前聊天界面或重复发送加载和首条消息事件。

**Architecture:** `getChat()` 的原选择与文件快照派生一个私有当前性谓词，payload 接受、异常归属、`getChatResult()` 的异步收尾及 `CHAT_LOADED` 共用它。Prompt Inspector 的接受与清理延续同一个原 `activeChatId` 索引 owner。保持正常加载、重载与扩展事件导航契约。

**Tech Stack:** JavaScript、SillyTavern eventSource、现有 browser runtime、真实 V8 regex evaluator、Node 24、canonical personal Android build。

**Spec:** `docs/superpowers/specs/2026-11-27-chat-load-event-ownership-design.md`

## Global Constraints

- Android 为唯一交付目标；事件顺序/参数、公开 void、canonical 数组、持久化布局、有效错误及 cold source finally 清理保持。
- 不新增 epoch、取消标志、事件去重、chat-id 注册表、debounce 或全局 mutex。
- 保护此前全部未提交修改与空暂存区，不提交、推送、发布或改写历史。
- 选择归属与消息内容是不同事实；合法内容/metadata 修改不使加载失效。

## Review Focus

- 角色水合前后与文件变更的归属检查一致，当前失败仍传播原错误，过期失败与 payload 清理保持。
- 格式化和 Prompt Inspector 等待期间切换后，旧加载不得操作当前 UI 或发送当前聊天的事件。
- `CHAT_CHANGED`、`CHAT_CREATED` 与 `MESSAGE_RECEIVED` 监听器可导航；等待后旧加载不得继续发送新聊天的首条消息或加载完成事件。
- 合法内容处理和事件监听器可以修改消息/metadata；同一聊天明确 reload 与失败重试仍沿原入口完成。
- 公开 void、首条消息的 finalize 归属及 outer `CHAT_LOADED` payload 保持；不把群聊的真实差异改成新通用层。

### Task 1: 在加载源头统一收尾归属

**Files:**
- Modify: `src/script.js`
- Modify after independent-review finding: `src/scripts/itemized-prompts.js`
- Test: `tests/browser/chat-navigation.test.mjs`
- Modify: `docs/FrontendGuide.md` 与其生成镜像

**Interfaces:**
- Consumes: 原角色/群组选中值与文件快照、`loadCharacterChatPayload()`、`printMessages()`、`finalizeMessageContent()` 和现有事件 emitter。
- Produces: private `getChatResult({ allowNewChat, isStillActive })`；public `getChat(options)` 仍为 `Promise<void>`。
- Index finding: `loadItemizedPrompts(chatId)` 的 public 签名／void 保持；I/O 前取得原活索引归属，完成后不发布或清理其他／已卸载的 owner。

- [ ] Step 1: 核对分支与暂存区，创建本项 workspace/ledger，保存四个 before 文件和全部保护输入指纹，记录有效探针证据。
- [ ] Step 2: 在原导航 harness 添加 `character: retired formatting does not finish another chat load`，核对只出现当前聊天的一组事件、当前数据/DOM、void 和合法 reload；增强现有 character `CHAT_CHANGED` 导航断言。使用受控 worker 与格式化 hook，不依赖 sleep。
  Run: `node --experimental-vm-modules --test --test-concurrency=1 --test-timeout=60000 --test-name-pattern='chat persistence and navigation' tests/browser/chat-navigation.test.mjs`
  Expected: 原源码发生重复或错误归属的加载收尾事件，业务断言 RED。
- [ ] Step 3: `getChat()` 派生一个 `isStillActive()`，迁移原 payload/catch 检查并传给私有 `getChatResult()`；所有实际等待边界在继续写入/发送前核对归属，outer `CHAT_LOADED` 使用原加载身份。更新指南及镜像。
- [ ] Step 4: 运行完整 focused、同一 Android 探针、`pnpm run check` 和必要未到达 UI；记录每个实际失败，不绕过门控。
- [ ] Step 5: 四个 before/current 的精确增量进行一次独立只读审阅，实质发现完成一次 RED→GREEN 修复；核对全部消费者、正常 reload、消息修改、异常和 cold 清理。索引 Important 在原导航 harness 的角色／群聊、旧成功／失败四个用例中先 RED，再补入第五个精确 before 文件和共用 owner 修复；当前失败／重试、真实记录提交为对照。不进行第二次审阅。
- [ ] Step 6: 冻结输入后 `pnpm run android:build:personal`，使用既有 personal APK verifier 核验并生成独立交付文件。归档/hash 校验后清理本项 scratch/probe/重复 APK，更新候选并继续。
