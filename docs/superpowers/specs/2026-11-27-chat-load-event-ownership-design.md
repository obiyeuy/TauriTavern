# 聊天加载收尾的归属

Android 身份的实际 `getChat()` 探针已经复现：旧聊天的 V8 格式化等待期间加载另一个聊天，旧正文被现有显示归属机制拒绝，但当前聊天仍收到两组 `CHAT_CHANGED`、`MESSAGE_RECEIVED`、`CHARACTER_MESSAGE_RENDERED` 和 `CHAT_LOADED`。两次加载均正常返回，canonical 数据与 DOM 已属于新聊天。有效证据为 `output/verification/chat-load-event-lifetime-probe-20261127/complete-loader-probe.log`。

本项恢复已有加载契约：选择改变后，旧加载停止处理当前聊天的界面和业务事件；已发送的事件不回滚。有效加载、明确重载和失败后的重试保留原事件顺序、参数与公开 void 返回。扩展可以在异步事件监听器中导航，也可以修改消息或 metadata；内容修改本身不表示聊天选择变化。

## 方案与边界

在 `getChat()` 源头延续既有角色、群组选中状态和聊天文件快照。一个私有 `isStillActive()` 谓词用于原有 payload 接受、错误归属、内部 `getChatResult()` 的异步边界及外层 `CHAT_LOADED`。角色完整水合前只核对选择；取得角色和文件后核对同一个文件。`getChatResult({ allowNewChat, isStillActive })` 必须取得调用者的谓词，不提供永远有效的默认值。

下游事件去重会压掉合法重载；全局 debounce/mutex 会改变独立导航的时序；新增 epoch、取消标志或 chat-id 注册表会复制已有选择事实。因此只延续原加载源头的归属规则，不修改 emitter 或建立第二份选择状态。

保存新聊天、加载 Prompt Inspector、格式化、`CHAT_CHANGED`、`CHAT_CREATED` 与首条消息接收的等待结束后，原加载在继续操作前核对归属。`finalizeMessageContent()` 保留原消息身份保护；其等待后的外层加载仍核对选择再发 `CHAT_LOADED`。群聊已有的加载 guard 和真实差异保持，不提前扩大同一文件并发重载的契约。

独立审阅指出并经最高层角色／群聊流程复现：`loadItemizedPrompts()` 在调用者 guard 之前已经发布索引，旧查询可替换或清空新索引，并让当前记录写入旧命名空间。因此本项纳入共用索引 owner 的接受边界。加载在 I/O 前经原 `setActiveIndex(chatId, [])` 取得 `activeChatId` 归属；成功和失败完成时只操作仍属于同一个活索引的结果。其他 load 或 unload 撤销旧归属。事件、索引与记录写入继续使用同一个原 owner，不增加 callback 默认路径、epoch 或第二份 loading 状态。当前索引读取失败仍按原协议禁用派生数据并记录原错误，核心聊天可继续且可重试。

保留当前失败的原错误与一次提示、过期失败静默结束和 `discardColdChatPayload(data)` 的 finally 清理。不改变 URL、payload/保存格式、cold source 所有权、事件 payload、content processor 合法修改、ChatSurface 公共接口或 Rust crate 边界。

## 验证与交付

扩展现有最高层 `tests/browser/chat-navigation.test.mjs`：只替换 worker transport，运行真实 V8 evaluator；确定性暂停旧格式化、等待新聊天进入格式化后释放，核对 canonical 数据、DOM 和实际事件。现有 `CHAT_CHANGED` 导航用例增加角色加载收尾事件断言。当前聊天明确 reload 仍须正常发送一组事件，不添加源码文本断言或各层重复覆盖。

索引审阅发现以同一 harness 的 IndexedDB I/O 边界协调真实旧／新加载，覆盖角色与群聊的旧成功／失败。断言后续真实 upsert、提交队列与存储结果留在当前命名空间，旧索引事件不发布；当前派生数据失败与重试为对照。四个用例先观察 RED，再验证 GREEN。

先观察产品行为 RED，再运行 focused、相同 Android 探针、完整 `pnpm run check` 及其未到达的必要 UI。逐路径自审后进行一次精确增量只读审阅。冻结源码后使用 canonical personal Android 构建和原签名验包。完整检查的环境失败、未到达检查和真机不可用如实记录。

已有未提交修改与暂存区受到保护；本项不提交、推送、创建 PR、发布、改写历史或删除用户数据。文档与证据可供维护者审核；归档并校验后清理本项临时材料与重复生成 APK，再继续候选调查。
