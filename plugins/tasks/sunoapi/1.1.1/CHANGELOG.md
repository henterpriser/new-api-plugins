---
changelogVersion: 1
plugin: "sunoapi"
version: "1.1.1"
locale: "en"
translations:
  zh-CN: "CHANGELOG.zh-CN.md"
---
# Changelog

## [1.1.1]

### Fixed

- Completed Suno task responses now replace provider audio and cover URLs with signed gateway download links. Suno `clipId` and `cld2*Url` result fields are recognized when building those links.
