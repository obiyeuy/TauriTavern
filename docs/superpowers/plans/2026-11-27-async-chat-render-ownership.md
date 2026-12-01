# 异步聊天显示归属 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 日常修复和方案已授权；不请求例行确认，不提交或发布。

**Goal:** 清空或替换消息后，旧异步格式化不能挂载旧正文、越界或推动旧请求的滚动。

**Architecture:** async composition 捕获原 controller structure 与原 contentVersion，render/refresh 共用当前性检查。内部 committed 结果由共同显示函数消费；公开 void 入口保持。

**Tech Stack:** JavaScript、既有 ChatSurface structure/content version、Android Browser Runtime、Node 24、canonical Android 构建。

**Spec:** `docs/superpowers/specs/2026-11-27-async-chat-render-ownership-design.md`

## Global Constraints

- Android 为唯一交付目标；canonical 数组、公开 void/参数/异常、participant、URL 和持久化布局保持。
- 不新增全局 mutex、第二份 epoch、取消注册表、静默重试或备用渲染机制。
- 保护现有混合修改与空暂存区；不提交、推送、发布、改写历史或改变设备数据。
- capture 只覆盖实际准备消息，保持 bounded 异步准备的工作量与当前集合相称。

## Review Focus

- 清空但保留相同 message 对象时，旧请求也须失效，不能只比较 canonical 数组身份。
- 等长、更短替换与原对象正文编辑都不能接受旧 HTML；当前请求/重试必须正常。
- 同批格式化或 content processor 等待期间的 reset 必须停止旧后续动作；有效准备错误仍传播。
- bounded/unbounded 与异步 refresh 使用同一归属规则，正常 range 移动、流式内容与 detached materialization 保持。
- print/redisplay 的公开 void 和 canonical 校验保持；内部未提交结果不引起旧装饰或滚动，不能重新建立第二份取消事实源。

### Task 1: 统一异步显示提交的归属

**Files:**
- Modify: `src/tauri/main/services/chat-surface/install.js`
- Modify: `src/tauri/main/services/chat-surface/chat-surface-controller.js`
- Modify: `src/tauri/main/services/chat-surface/content-preparation.js`
- Modify: `src/script.js`
- Test: `tests/browser/message-formatting.test.mjs`
- Test bounded flow with its existing layout-capable fixture: `tests/chat-surface-render.test.mjs`
- Modify: `docs/FrontendGuide.md` 与其生成镜像

**Interfaces:**
- Consumes: 原 immutable `structure`、原 `contentVersion(message)`、`prepareMaterializeOptions()`、`contentPreparation.ready()` 和原 root composition。
- Produces: 私有 snapshot 中的结构身份、共享内容版本与内部 committed acknowledgment；公开 renderer 仍 void。

- [x] Step 1: 记录当前分支/暂存区、八个 before 文件、完整起始输入指纹及现有 probe；保护前一项已交付媒体修复。
- [x] Step 2: 扩展最高层实际 renderer 测试，用受控 worker 协调 clear/替换/编辑并观察真实 RED；正常当前路径与重试为对照。
  Run: `node --experimental-vm-modules --test --test-concurrency=1 --test-name-pattern='pending chat formatting' tests/browser/message-formatting.test.mjs`
  Expected: 旧挂载/旧 HTML 或更短索引错误触发具体业务断言失败。
- [x] Step 3: 在原 async composition 统一 capture/validate，以原结构及内容版本为事实源；迁移 render/refresh 和显示入口，删除被替代的分歧，更新指南。
- [x] Step 4: 运行完整 focused、现有 render/content-preparation/controller 覆盖与同一探针；按发现补充真正缺陷/真实 bounded 边界。运行完整 `pnpm run check`，补跑其未到达的 UI；记录环境失败。
- [x] Step 5: 以 before/current 精确增量进行一次只读独立审阅；实质问题完成一次 RED→GREEN 修复，逐路径自审全部实际消费者和异常/取消路径。
- [x] Step 6: 冻结源码后 canonical Android build/verify，归档并校验，清理本项 scratch/重复 APK，更新候选后继续。
