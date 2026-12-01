# 群聊开场白归属 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 日常修复与方案选择已授权；不请求例行确认，不提交或发布。

**Goal:** 导航后旧群聊开场白不再渲染、发送后续事件或保存当前聊天。

**Architecture:** 在 `getGroupChat()` 既有问候流程延续同一个 `isStillActive()`，覆盖事件和保存之前的实际异步边界。保留原事务、内容 owner、问候顺序及 metadata 持久化。

**Tech Stack:** JavaScript、SillyTavern eventSource、现有 browser runtime／真实保存队列、Node 24、personal Android build。

**Spec:** `docs/superpowers/specs/2026-11-27-group-greeting-ownership-design.md`

## Global Constraints

- Android 唯一交付目标；事件参数／顺序、公开返回、原错误、JSONL 与 cold finally 保持。
- 不新增 epoch、取消标志、下游去重、mutex、备用加载路径或保存补偿。
- 保护全部已有未提交修改、五份 README 和空暂存区；不提交、推送、发布或改写历史。
- 当前事件处理器可修改消息和 metadata；只判断选择归属，不用内容修改取消合法加载。

## Review Focus

- `MESSAGE_RECEIVED` 等待中导航后，内层不得 addOneMessage，外层不得 finalize 或保存当前聊天。
- 最后一个问候的 rendered 事件等待中导航后，不得继续最终保存；空成员也保留初始保存后的归属。
- `CHAT_CHANGED` 监听器可以导航，旧流程不得发送当前聊天的 `GROUP_CHAT_CREATED`。
- 当前空／非空问候、合法 metadata／正文修改、多成员顺序与当前失败继续沿原规则。
- 原结构 mutation hold、finalize 内容 owner、cold finally、public void 和同文件 reload 契约保持；不猜测取消外部副作用。

### Task 1: 延续开场白异步边界的归属

**Files:**
- Modify: `src/scripts/group-chats.js`
- Test: `tests/browser/chat-navigation.test.mjs`
- Modify: `docs/FrontendGuide.md` 与 `default/skills/tt-docs/references/FrontendGuide.md`

**Interfaces:**
- Consumes: 原 `isStillActive()`、`withChatSurfaceStructureMutation(callback)`、`finalizeMessageContent()`、`saveGroupChat()` 与 eventSource。
- Produces: 无新 API；原群聊公共入口和返回值保持。

- [ ] Step 1: 核对分支／工作区／暂存区，创建本项 workspace/ledger，保存四个当前 before 文件及保护指纹。将上一项 probe 作为已确认证据。
- [ ] Step 2: 扩展原导航 harness，在接收、rendered、聊天变化事件 gate 下使用真实 `createNewGroupChat()` 与 `openGroupChat()`；观察当前文件未被旧流程改写，事件只属于原聊天，正常 hook 修改继续保存。先运行真实 RED。
  Run: `node --experimental-vm-modules --test --test-concurrency=1 --test-timeout=60000 tests/browser/chat-navigation.test.mjs`
  Expected: 当前 payload 被旧最终保存改写，或旧 rendered／created 事件指向当前聊天的业务断言失败。
- [ ] Step 3: 在原 loader 逐个真实等待边界延续同一 guard，停止旧 add/finalize/save/created；更新指南镜像，无新状态或公共接口。
- [ ] Step 4: 运行完整 focused、相同 probe、完整 `pnpm run check` 和必要未到达 UI；所有环境失败／未执行检查如实保留。
- [ ] Step 5: 四个 before/current 精确增量一次独立只读审阅并逐路径自审；Important／Critical 完成一次 RED→GREEN 修复，不重复审阅。
- [ ] Step 6: 冻结输入后 canonical Android build/verify，独立文件交付；归档 hash 校验后清理本项 scratch/probe/重复 APK，更新候选并继续。
