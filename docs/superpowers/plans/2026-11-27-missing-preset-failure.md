# Missing Preset Failure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 用户已授权所展示的未匹配返回变更，无例行方案确认，不提交或发布。

**Goal:** `/preset` 无匹配时不再把旧预设当作成功，使原配置应用停止后续重放并允许纠正后重试。

**Architecture:** 只修改原 `presetCommandCallback()` 的未命中结果；Connection Manager 原 `requireManagedCommand()` 和 application owner 消费既有空结果，无新状态或匹配实现。

**Tech Stack:** JavaScript、现有 Android Browser Runtime、原 SlashCommandParser／Fuse／预设加载入口。

**Spec:** docs/superpowers/specs/2026-11-27-missing-preset-failure-design.md

## Global Constraints

- 用户“给你授权，继续”覆盖已展示 `/preset` 未匹配返回空字符串的提案；不扩大到 Git 或发布操作。
- 普通命令不新增 toast／异常，getter、精确匹配和模糊匹配保持；当前预设保留。
- 使用原配置应用错误、spinner、队列及重试路径；不实现回滚事务或第二结果协议。
- 保留已有未提交修改；安卓构建与交付，无 iOS 开发。

## Review Focus

- 缺失预设不返回旧名称；普通 slash 调用收到空结果。
- 原生选择／reload 在预设字段停止，后续地址、提示词、密钥与连接未执行，不发布成功。
- 修正预设后的同控件重试完成一次应用，spinner 正常结束。
- 无参数 getter、大小写／空白精确匹配、实际模糊匹配仍选择正确预设并应用参数。
- 空清单与已经选中的有效预设保持既有行为；没有新增匹配规则、通知 owner 或取消状态。

### Task 1: 修复原预设结果并验证实际配置流程

**Files:**
- Modify: src/scripts/preset-manager.js
- Modify: tests/browser/connection-manager.test.mjs
- Modify: docs/FrontendGuide.md 与 default/skills/tt-docs/references/FrontendGuide.md

**Interfaces:**
- Consumes: 原 `presetCommandCallback(_, name): Promise<string>`、`loadOpenAISettings()`、公开 slash executor、原生 Connection Manager 选择／reload。
- Produces: 未匹配的公开空字符串；原 managed command rejection 和重试行为，无新增接口。

- [ ] Step 1: 在既有测试中加载 KnownPreset（temperature 0.37）与 AlternativePreset（1.25）；增加公开未命中／getter／匹配以及原生选择／reload 失败后纠正重试覆盖。后续地址设为 https://target.example.test/v1，提示词设为 Applied after preset matches，使用已有两条测试密钥。
- [ ] Step 2: 运行 `node --experimental-vm-modules --test --test-concurrency=2 --test-timeout=60000 --test-force-exit tests/browser/connection-manager.test.mjs`。Expected: 新未命中覆盖因旧名称／假成功失败，已有行为通过，无取消或设置错误。
- [ ] Step 3: 原未命中分支返回空字符串并修正诊断；同步注释、命令帮助和指南／镜像。Expected: getter 与准确／模糊匹配规则不变，原错误链停止后续重放。
- [ ] Step 4: focused 与 `pnpm run check`，必要时补充未到达的 UI；记录实际状态。Expected: 行为覆盖通过，actool 环境失败如实记录。
- [ ] Step 5: 逐入口自审、一次精确只读审阅、冻结源码并构建／验签 Android APK，归档校验后清理本任务临时材料。Expected: 可审核实现、未提交状态和真实交付证据。
