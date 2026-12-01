# 异步聊天格式化的提交所有权

实际 Android 身份 renderer 通过受控 V8 worker transport 复现：旧 `printMessages()` 等待格式化期间执行真实 `clearChat()`，其延后结果会重新挂载已清空的消息；同长度新聊天会取得旧正文，新聊天更短时索引越界。canonical `chat` 数组始终为同一对象。证据在 `output/verification/async-projection-lifetime-probe-20261127/initial-probe.log`。

本项恢复已有显示契约：异步准备只能提交给启动时的消息与当前聊天寿命。已有 controller 的 immutable structure 是 epoch/结构事实源，已有 `contentVersion()` 是显示内容版本事实源；在 async composition 边界捕获所需消息的身份/版本和结构，完成准备后及内容等待后核对归属。reset、已提交的结构变化、待渲染消息替换/内容改变或消息数量改变使旧请求失效，不再设置 admission、投影、正文、装饰或滚动。实际格式化错误在仍有效时原样传播；已失效请求结束为可识别的内部未提交结果，不伪造成功挂载。

版本核对只守 source 准备的结果。内容处理器接管后，原 content-preparation owner 按既有协议接受版本；处理器可以在首次 `renderBase()` 前修改原文。此阶段完成后，composition 核对原结构与消息归属，不用处理前版本否认 owner 已接受的合法结果。两阶段有各自真实职责，不建立第二份内容版本接受规则。

推荐在 source ownership 边界拒绝旧结果。重新同步渲染会重复工作并掩盖导航竞争；全局 mutex 阻塞新的聊天加载；第二份 epoch/取消注册表复制 controller 状态。因此复用原结构与内容版本，保持边界局部。render 和已有异步 refresh 共用提交归属规则；合法 detached materialization、content processor、bounded/unbounded 投影、participant 与媒体 lease 不改变。

公开 `printMessages()`／`redisplayChat()` 参数、void、异常及 canonical 数组要求保持。内部共同显示函数消费 committed 结果；公开 redisplay 入口为薄 void 入口，print 同样使用共同函数并在未提交时停止自身后续滚动。不添加 Host API，不重写导航业务事件、不改变持久化格式或正则等待/网络取消契约。

仅为已复现显示缺陷扩展原最高层测试：受控异步等待中的 clear、等长/更短替换、内容编辑及当前重试；复用现有 bounded/content-preparation 覆盖，补充必要真实差异。比较实际 canonical 文本、挂载正文/数量、滚动写入与原返回值，不断言源码或私有 token。相同探针前后比较，完整 `pnpm run check`、必要 UI、一次只读增量审阅、自审和 canonical Android 包核验。缺少 actool、真机和未到达检查如实记录；不提交、发布或清理无关改动。
