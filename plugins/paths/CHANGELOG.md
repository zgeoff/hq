# Changelog

## [2.0.0](https://github.com/zgeoff/hq/compare/boxxy-paths@1.0.0...boxxy-paths@2.0.0) (2026-12-23)

### ⚠ BREAKING CHANGES

- **paths:** @zgeoff/boxxy-paths no longer exports ./test-utils/*, so its github-handlers module is
  gone, and it no longer has an msw peer. Use createFakeGitHub from @zgeoff/testing/github in its
  place.

### Tests

- **paths:** move the tests to the shared github fake
  ([#158](https://github.com/zgeoff/hq/issues/158))
  ([d1a0c4d](https://github.com/zgeoff/hq/commit/d1a0c4d77dbc63cf53f43640c37428374e659df6))

## 1.0.0 (2026-12-11)

### Features

- **plugins:** add the noslop review and changed-paths plug-ins
  ([#47](https://github.com/zgeoff/hq/issues/47))
  ([32d7539](https://github.com/zgeoff/hq/commit/32d7539a9d741c8c588188a0d7dd99f87cc00fbc))
- **plugins:** run agent attempts on the atc worker ([#56](https://github.com/zgeoff/hq/issues/56))
  ([49822da](https://github.com/zgeoff/hq/commit/49822da98b16bff644f5d52d7ad4d22f86be1591))
