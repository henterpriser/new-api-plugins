---
changelogVersion: 1
plugin: "sunoapi"
version: "1.1.3"
locale: "zh-CN"
---
# Changelog

## [1.1.3]

### Added

- 通过 `POST /suno/uploads/audio` 导入公开 HTTPS 音频。导入作为独立计费的异步任务，可查询结果中的 `clipId`。
- 通过 `continue_from_task_id` 续写当前账号已成功导入的音频。
