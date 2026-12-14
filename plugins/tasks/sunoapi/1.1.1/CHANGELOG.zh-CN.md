---
changelogVersion: 1
plugin: "sunoapi"
version: "1.1.1"
locale: "zh-CN"
---
# Changelog

## [1.1.1]

### Fixed

- Suno 任务完成后，歌曲和封面链接会替换为网关签名的下载链接。插件现在可识别 Suno 返回的 `clipId` 和 `cld2*Url` 字段。
