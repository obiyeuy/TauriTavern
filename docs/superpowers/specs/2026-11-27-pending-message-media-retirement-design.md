# 消息退役前的媒体准备所有权

## 已确认问题

实际 Android 身份的前端 renderer 探针确认：`appendMediaToMessage()` 尚未接受音频时，原 `clearChat()` 已同步卸载消息。延后回调仍接受旧容器，创建音频播放器和页面观察器；当前聊天媒体为零，旧消息仍有音频、原地址和一个观察器。保持挂载的对照正常接受一个音频。证据见 `output/verification/pending-audio-lifetime-probe-20261127/initial-probe.log`。

已完成的播放器退役修复处理已接受的资源；此处处理 root 退役后仍取得写入权的待完成投影，不重新改动已验证的播放器与播放恢复。

## 方案

把现有 message mount lease 的创建移到 materialization 前。内部 materializer 接收同一 lease 的 `signal`，不新增清理注册接口或第二份 signal。具体 composition 在创建消息根后、渲染工作前，订阅一次原 signal 的 abort；`updateMessageElement()` 的公开参数和返回值不变。原媒体 `WeakMap` 是唯一任务事实源，关闭 lease 时删除属于此 root 的当前映射，延后结果继续通过原最新任务检查决定实际目标。abort 先于 lease 的 disposer 执行，待完成工作在相应寿命结束时立即失效。

消息卸载、替换、删除、epoch reset 和已返回根的 preparation discard 都关闭同一 lease；materializer 或其 root 校验失败时，也关闭本次已经创建的 lease，保留原错误。`message-residency.js` 的 `materializeMessageResidency()` 统一负责建立 lease、调用 materializer、校验根与构造 residency；控制器只编排投影。旧构造入口与控制器里的根校验已迁移并删除，全部实际生产调用者使用这一处。

只在 `didMount` 登记会遗漏挂载前准备失败。为未完成媒体新增 DOM observer、取消标志、全局实例表或轮询则会建立第二套所有权；因此使用已经拥有消息事实的 lease。这里不改变已有媒体等待策略，也不承诺取消已经启动的浏览器预加载网络请求。

## 边界与验证

- Android 为交付目标；公开媒体入口、void、旧别名、canonical 消息、资源路径、播放恢复、滚动与 participant v1 协议保持。
- 同步 materializer 仍返回 parentless 的原根。materializer 的 `signal` 仅为第一方内部 composition 输入，不加入 Host API；扩展仍通过原 disposer 协议交付运行时资源清理。
- lease 的同步关闭、LIFO、幂等和错误传播继续走原 `createResourceLease()`；不增加第二份生命周期或 `AbortSignal`。
- 只让退役 root 的当前媒体任务失效；独立预览目标与合法挂载前准备保持。后续主动调用公开媒体入口仍可以开始新任务。
- 在原最高层消息格式化测试验证实际 `clearChat`／删除／准备失败后的延后接受被阻止，以及同批预览目标仍正常接受。新增测试必须先观察真实失败；复用既有当前、 detached、播放恢复与多目标覆盖。
- focused、相关 controller 行为覆盖、`pnpm run check`、必要 UI、精确增量只读审阅、逐路径自审与一次当前 Android 验包。记录环境失败和未到达阶段，不提交或发布。
