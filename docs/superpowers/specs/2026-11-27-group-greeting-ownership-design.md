# 群聊开场白的加载归属

实际 `createNewGroupChat()` 探针已经复现：`MESSAGE_RECEIVED` 的开场白监听器等待期间打开另一个已保存聊天，当前 canonical 数据与 DOM 正确，但旧流程继续发送当前聊天的 `CHARACTER_MESSAGE_RENDERED`，并把当前聊天重新保存一次。证据在 `output/verification/group-greeting-lifetime-probe-20261127/payload-probe.log`。初始 probe 的缺文件错误是 fixture 设置诊断，不属于产品缺陷。

本项恢复既有群聊加载规则：选中群组或聊天文件改变后，旧加载停止操作新聊天的消息、事件和保存。当前有效开场白保持“先建立 header/identity → 选择问候 → 接收事件 → 显示完成 → 保存 → 聊天事件”的原顺序，事件参数、公开 void、metadata 和正文修改继续有效。已发出的事件与监听器副作用不回滚。

## 实现选择

延续 `getGroupChat()` 已有的 `isStillActive()`，在开场白的真实异步边界检查。初始保存返回后、接收事件返回后、结构事务结束后和最终内容事件返回后，只允许仍属于原加载的流程继续；聊天变化事件返回后也必须仍有效才能发送新群聊创建事件。内层检查防止旧 `addOneMessage()`，外层检查防止旧 finalize 与最终保存。这些检查共享原选择事实，不新增取消标志、epoch、消息事件去重或保存补偿。

使用当前 loader 的原 guard 是唯一有实际共同需求的方案。下游忽略渲染事件不能阻止错误保存；重新同步聊天或全局锁会改变导航时序并重复工作。保持群聊的独立问候循环，不扩展 ChatSurface 或建立通用导航层。

无关 setup、同一文件并发／ABA、已开始的保存回滚不纳入新契约。公开 `getGroupChat()`、`createNewGroupChat()`、`openGroupChat()`、事件名／payload、URL、JSONL 格式和 cold source finally 清理不改变。当前错误继续传播；不添加吞掉旧 hook 错误的 catch。

## 验证与交付

复用最高层 `tests/browser/chat-navigation.test.mjs` 的完整导航与存储 fixture。用事件 Promise gate 协调真实新群聊开场白和同群切换，不依赖 sleep；测试旧接收事件、旧 rendered 事件及旧聊天变化事件等待后的归属。观察当前 payload 原字节、canonical/DOM、事件身份和 void；旧实现必须触发真实业务 RED。现有正常空／非空问候的 metadata 保存用例继续验证，合法 hook 修改必须能保存并完成。

完成 focused、同一 probe、完整 `pnpm run check` 与必要未到达 UI，记录所有失败。一次精确 before/current 只读审阅加逐路径自审；实质问题按 RED→GREEN 完成一次修复，不重复已成功审阅。冻结源码后 canonical personal Android 构建／验包，保留独立交付文件并清理本项临时材料。

当前 `feature/mobile-chat-shell` 与全部既有未提交修改受到保护，特别是五份 README 和上一项索引归属。没有并行 writer，不创建额外 checkout、不暂存、提交、推送、合并或发布。真机与线上更新必须使用各自实际证据；未完成的用户原有 API／MVU 场景不声称已经修复。
