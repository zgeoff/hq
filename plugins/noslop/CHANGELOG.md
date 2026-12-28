# Changelog

## [3.0.0](https://github.com/zgeoff/hq/compare/boxxy-noslop@2.2.1...boxxy-noslop@3.0.0) (2026-12-28)

### ⚠ BREAKING CHANGES

- **noslop:** drop the in-pod review process ([#230](https://github.com/zgeoff/hq/issues/230))

### Features

- **noslop:** drop the in-pod review process ([#230](https://github.com/zgeoff/hq/issues/230))
  ([dcd8c87](https://github.com/zgeoff/hq/commit/dcd8c8707fce3e54b4eb5afaba90d291b63c1918))

## [2.2.1](https://github.com/zgeoff/hq/compare/boxxy-noslop@2.2.0...boxxy-noslop@2.2.1) (2026-12-28)

### Bug Fixes

- **noslop:** let the flow judge a review of a moved head
  ([#222](https://github.com/zgeoff/hq/issues/222))
  ([c65a8d6](https://github.com/zgeoff/hq/commit/c65a8d64057580d7cf1bd808ca23f7bfd2c5f6a7))

## [2.2.0](https://github.com/zgeoff/hq/compare/boxxy-noslop@2.1.2...boxxy-noslop@2.2.0) (2026-12-28)

### Features

- **noslop:** add a worker that reviews in an imp ([#220](https://github.com/zgeoff/hq/issues/220))
  ([4ce5c8a](https://github.com/zgeoff/hq/commit/4ce5c8aba0bd6c44d177bb6c31156818a8c12343))

## [2.1.2](https://github.com/zgeoff/hq/compare/boxxy-noslop@2.1.1...boxxy-noslop@2.1.2) (2026-12-23)

### Bug Fixes

- **noslop:** review only what changed after the first review
  ([#183](https://github.com/zgeoff/hq/issues/183))
  ([3685562](https://github.com/zgeoff/hq/commit/36855620b6a1aa4731497d0bbb697c67d3d70f19))

## [2.1.1](https://github.com/zgeoff/hq/compare/boxxy-noslop@2.1.0...boxxy-noslop@2.1.1) (2026-12-23)

### Bug Fixes

- **noslop:** read the latest answer from noslop's text field
  ([#179](https://github.com/zgeoff/hq/issues/179))
  ([cbe042d](https://github.com/zgeoff/hq/commit/cbe042d3c8c7ee2528e9aaa908dad9ce8a4c93c2))

## [2.1.0](https://github.com/zgeoff/hq/compare/boxxy-noslop@2.0.0...boxxy-noslop@2.1.0) (2026-12-23)

### Features

- **deployment:** review each item once, ask when rounds run out
  ([#174](https://github.com/zgeoff/hq/issues/174))
  ([d6e3392](https://github.com/zgeoff/hq/commit/d6e3392f205d44310db1947cd60b2d6c0436ffbf))

## [2.0.0](https://github.com/zgeoff/hq/compare/boxxy-noslop@1.0.0...boxxy-noslop@2.0.0) (2026-12-18)

### ⚠ BREAKING CHANGES

- **plugins:** buildNoslopReviewBody takes the server install's spawn as its second argument.

### Bug Fixes

- **plugins:** send a builder each finding noslop still holds open
  ([#117](https://github.com/zgeoff/hq/issues/117))
  ([8da86ba](https://github.com/zgeoff/hq/commit/8da86ba2f6d38c905ef7cb4f4892efbff8e7f07f))

## 1.0.0 (2026-12-11)

### Features

- **plugins:** add the noslop review and changed-paths plug-ins
  ([#47](https://github.com/zgeoff/hq/issues/47))
  ([32d7539](https://github.com/zgeoff/hq/commit/32d7539a9d741c8c588188a0d7dd99f87cc00fbc))
