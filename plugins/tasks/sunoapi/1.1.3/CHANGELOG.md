---
changelogVersion: 1
plugin: "sunoapi"
version: "1.1.3"
locale: "en"
translations:
  zh-CN: "CHANGELOG.zh-CN.md"
---
# Changelog

## [1.1.3]

### Added

- Import audio from a public HTTPS URL with `POST /suno/uploads/audio`. The upload is a separately metered asynchronous task; fetch it for the resulting `clipId`.
- Continue audio from a completed, account-owned upload with `continue_from_task_id`.
