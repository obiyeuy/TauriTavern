# 未挂载音频退役 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 日常修复已授权，不作例行方案确认，不提交或发布。

**Goal:** 实际退役的离文档音频释放资源，有效移树的播放器继续工作。

**Architecture:** 原接受 writer 为无父节点的准备树建立原生 Fragment 归属；原 AudioPlayer 观察器跟踪当前归属和页面容器，有效移树重绑同一观察器，实际移除和已挂载内容的离文档暂存沿原 destroy 清理。

**Tech Stack:** JavaScript、DOM MutationObserver、Android Browser Runtime、Node 24、现有 Android 构建。

**Spec:** `docs/superpowers/specs/2026-11-27-detached-audio-retirement-design.md`

## Global Constraints

- Android 为交付目标；公开媒体入口／void／别名、消息数据、URL Map、播放恢复和滚动规则保持。
- 不新增 observer、持久化／取消状态、包装器或公开宿主接口。
- 音频地址清理、暂停和事件解绑仍由原 destroy 拥有。
- 保护全部已有混合修改与空暂存区，不提交、推送、发布或改写历史。

## Review Focus

- 已接受但未挂载的媒体被清空：观察器和音频地址均释放。
- 整个准备根清空：不能只监听音频自己的子节点。
- 多目标中的一处退役：其他真实控件和地址保持。
- Fragment 挂载与连接的预览移树：不能把移动当成删除。
- 移至另一准备树或页面后再退役：观察范围必须随之迁移。
- 等待无父节点准备完成后，首次进入调用者 Fragment，再即时或等待后清空；不能依赖调用者在接受前挂父节点。
- 已挂载音频移往离文档 Fragment：必须暂停和释放，不能因新父节点存在而继续播放。

### Task 1: 在原播放器生命周期修复树观察

**Files:**
- Modify: `src/script.js` 的原媒体接受边界
- Modify: `src/scripts/audio-player.js`
- Test: `tests/browser/message-formatting.test.mjs`
- Modify: `docs/FrontendGuide.md` 及生成镜像

**Interfaces:**
- Consumes: 原媒体接受 writer、同步 parentless materializer、AudioPlayer 的 audio、container、observer、destroy，以及实际 DOM 根／父节点。
- Produces: 原构造与控件的完整移除／移树行为，不新增接口。

- [ ] Step 1: 保存四个文件起始内容及已有工作区指纹，复用原 renderer，先写行为用例。
- [ ] Step 2: 运行 focused，观察离文档退役和连接移树的真实失败。
  Run: `node --experimental-vm-modules --test --test-concurrency=1 tests/browser/message-formatting.test.mjs`
  Expected: 原代码保留已清空资源，或有效移树后控件失效。
- [ ] Step 3: 在接受 writer 为无父节点的准备树建立原生 Fragment 归属；修改原 setupDOMObserver，相关有效移树重绑原观察器，无父节点的移除及从连接目标进入离文档暂存的移除调用原 destroy；修正其已销毁标记导致暂停被拒绝的顺序，用原节点直接暂停，同步指南和镜像。
- [ ] Step 4: task-done 执行上述 focused；运行 `pnpm run check`，按实际改动补跑未到达的 UI。
  Expected: focused 全部通过；完整检查记录真实结果，环境失败不绕过。
- [ ] Step 5: 自审全部实际构造者、准备／移树／退役路径，作一次精确只读审阅，处理实质发现。
- [ ] Step 6: 构建并验签当前 Android APK，核对源码哈希与 16 KiB 对齐；归档、清理本项 scratch 和重复产物，更新候选清单，继续推进。
