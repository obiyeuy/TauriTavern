# 语言标识与词典选择

本项是已授权的 Android 兼容/使用体验修复。实际 HTML 本地化探针中 zh-CN 能加载并应用既有中文，zh-Hans-CN、zh-Hant-HK 只读取语言清单并保留英文；en-US 也无法合并以 en 注册的扩展文案。所有缺陷都来自把原地区码当作词典 ID。

保留公开 getCurrentLocale() 的原返回（优先本地保存值，否则浏览器语言，转小写）；它还用于地区格式化。已有词典、语言选项、t/translate/applyLocale/addLocaleData 签名及事件保持，不新增语言或持久化状态。

## 方案与选择

作者选择：在内部 locale-matcher.js 使用一个无状态匹配器，i18n.js 与 extensions.js 分别提供自己的实际词典 ID。精确 ID 优先；用 ES2020 Intl.Locale 按 language 与 maximize 后的 script 匹配已注册词典，兼容区域优先。无注册英文词典时保持 en 源码文案。未知语言或不可解析的标签保持原 unsupported 行为，不猜另一文字脚本。

另一方案是登记少量地区码别名，改动小但需要反复维护地区/脚本条目。另一个方案是让公开 getter 返回词典 ID，可减少内部参数差别，但会改变地区格式化与扩展可见返回，不在本项授权范围。

核心词典加载、addLocaleData、已保存语言的选择框、缺失翻译报告，以及扩展 manifest.i18n 文件选择消费同一匹配器；原偏好值不重写。getLocaleData 用实际匹配的词典文件名，避免对不存在的地区码文件发请求。源码英文不是 lang.json 的普通词典，核心调用者明确提供 en 作为源码语言。扩展只匹配自己的 manifest.i18n 键，保留显式 default 文件回退。资源路径 ${locale} 插值继续使用原地区码，不将公开路径模板改为核心词典 ID。

## 验证与边界

使用已有浏览器运行时、实际 API 配置提示 HTML 和公开 HTML 本地化接口，验证标准中文、简体地区/脚本标识、繁体标识、英文扩展合并、法语基础标识、未提供的中文拉丁脚本以及无效旧偏好。公开 getter 和已保存值保持，扩展文案只进入对应词典；没有覆盖已有翻译。

happy-dom 的 document instanceof Document 与浏览器不同，探针已定位此模拟限制。本项使用实际可用的公开 HTML 片段接口验证相同词典/DOM 翻译链，不修改生产类型判断或另建 renderer。

已有媒体和 Android 指南增量保留；当前分支继续 inline，无提交/推送或例行方案确认。用户已经明确委托日常修复的实现选择，作者未把具体算法选择写成用户批准。`/preset` 的失败返回由后续授权单独落地，见[未匹配预设的明确失败](2026-11-27-missing-preset-failure-design.md)，不属于语言匹配职责。完成 focused、全量 check、自审和一次独立只读审阅后，将运行时修复打入新的 Android APK；真实手机 404/MVU/持久化与性能仍需设备。
