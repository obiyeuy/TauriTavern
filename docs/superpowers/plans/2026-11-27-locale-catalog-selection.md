# Locale Catalogue Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. 按已授权日常修复推进，无例行方案确认，不提交或发布。

**Goal:** 标准语言地区/脚本标识能应用已有词典和扩展文案，保留公开原地区码。

**Architecture:** 内部 locale-matcher.js 的 matchLocale(language: string, availableLocales: string[]): string | undefined 是无状态共同匹配器。i18n.js 的私有 resolveLocaleId 提供核心词典/源码英文 ID；extensions.js 提供 manifest.i18n 的键。所有实际词典消费者使用派生 ID；getCurrentLocale 继续返回原 localeFile。

**Tech Stack:** JavaScript、Intl.Locale (ES2020)、现有 Browser Runtime / Node 24。

**Spec:** docs/superpowers/specs/2026-11-27-locale-catalog-selection-design.md

## Global Constraints

- Android 为交付目标；不新增语言、公开 ABI、开关、Observer、缓存或持久化状态；内部共享 helper 只供原消费者复用。
- getCurrentLocale 保持原偏好/浏览器地区码的小写返回，保存值不重写。
- 同语言且同文字脚本才使用既有词典，英文继续源码回退，未知/无效标识保持原恢复路径。
- 保留前项未提交修改与空暂存区；不提交、推送、创建 PR 或改写历史。

## Review Focus

- zh-Hans-CN / zh-Hans-SG 使用 zh-cn；zh-Hant-HK 使用 zh-tw，不混淆文字脚本。
- addLocaleData 的词典 ID 与浏览器原标识能一致；源码 en 与 en-US 也一致，不覆盖已有键。
- 已保存的地区标识选中实际可用词典，但保存值/getter 和地区格式化保留。
- 未提供的脚本/语言与无效旧偏好不猜已注册词典或崩溃。
- 诊断指向实际词典，扩展匹配自己的语言文件键并保留 default；${locale} 插值保持原地区码。

### Task 1: 统一已有词典选择

**Files:**
- Create: src/scripts/locale-matcher.js
- Modify: src/scripts/i18n.js、src/scripts/extensions.js
- Create: tests/browser/locale-catalog-selection.test.mjs
- Modify: docs/FrontendGuide.md 与生成镜像

**Interfaces:**
- Consumes: lang.json、localeFile 原偏好、initLocales、getCurrentLocale、addLocaleData、applyLocale(html: string)。
- Produces: 内部 matchLocale 的已提供词典 ID/undefined，核心私有 resolveLocaleId 的派生 ID；公开返回与现有词典保持。

- [ ] Step 1: 复用实际 API key 提示 HTML，覆盖 zh-CN、zh-Hans-CN、zh-Hans-SG、已保存 zh-Hant-HK、en-US、fr、zh-Latn 与 zh_CN。断言期望词典文案、公开原标识、对应扩展翻译、选中实际 ID/未重写保存值，以及不接受不同脚本文案。
- [ ] Step 1b: 通过已有 deferred extension 初始化流程覆盖 fr-BE 选择扩展自己的 fr 键、zh-Hant-HK 选择 zh-tw、未知语言使用原 manifest.default。断言实际加载文件和公开 HTML 文案；${locale} 仍为原地区码。
- [ ] Step 2: 运行 node --experimental-vm-modules --test --test-concurrency=2 --test-timeout=60000 --test-force-exit tests/browser/locale-catalog-selection.test.mjs。Expected: 地区标识与英文扩展匹配失败，标准中文/未知脚本控制通过；没有取消或设置错误。
- [ ] Step 3: 实现一个内部匹配器并让核心/扩展各自提供实际语言清单，迁移加载、扩展合并、选择框和诊断的实际词典消费者。Expected: 不新增导出或第二状态，全部上述行为 GREEN。
- [ ] Step 4: 同步指南/镜像；focused 与 pnpm run check；记录 actool 环境限制和未执行阶段。Expected: 受影响覆盖通过，全量结果真实记录。
- [ ] Step 5: 逐路径自审，一次精确增量只读审阅；Important/Critical 先 RED 后一次修正。归档清理，生成并核对 Android APK。Expected: 可审核的同一入口实现与真实验证证据。
