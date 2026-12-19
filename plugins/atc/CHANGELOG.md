# Changelog

## [3.0.0](https://github.com/zgeoff/hq/compare/boxxy-atc@2.0.0...boxxy-atc@3.0.0) (2026-12-19)

### ⚠ BREAKING CHANGES

- **atc:** refuse a session in a repo boxxy doesn't manage
  ([#128](https://github.com/zgeoff/hq/issues/128))

### Features

- **atc:** refuse a session in a repo boxxy doesn't manage
  ([#128](https://github.com/zgeoff/hq/issues/128))
  ([4ace8e1](https://github.com/zgeoff/hq/commit/4ace8e1bda1d0368dbf3980449941a5c3581ce6a))

## [2.0.0](https://github.com/zgeoff/hq/compare/boxxy-atc@1.0.1...boxxy-atc@2.0.0) (2026-12-18)

### ⚠ BREAKING CHANGES

- **plugins:** the server configs of the paths, atc and pepys plugins require a fetch, which each
  plugin calls for every request.

### Bug Fixes

- **plugins:** send atc's gateway requests through the passed fetch
  ([#106](https://github.com/zgeoff/hq/issues/106))
  ([f5f5d3d](https://github.com/zgeoff/hq/commit/f5f5d3d762aa39ce04e9407319a32259f77efbce))

## [1.0.1](https://github.com/zgeoff/hq/compare/boxxy-atc@1.0.0...boxxy-atc@1.0.1) (2026-12-17)

### Bug Fixes

- **atc:** name each session for its step and item ([#74](https://github.com/zgeoff/hq/issues/74))
  ([72afdc1](https://github.com/zgeoff/hq/commit/72afdc1d5dca2320682082293876759af7b281f7))

## 1.0.0 (2026-12-11)

### Features

- **plugins:** add the atc reporter ([#54](https://github.com/zgeoff/hq/issues/54))
  ([42d1721](https://github.com/zgeoff/hq/commit/42d172131645e62f60772d4f8227df58f1dde38e))
- **plugins:** run agent attempts on the atc worker ([#56](https://github.com/zgeoff/hq/issues/56))
  ([49822da](https://github.com/zgeoff/hq/commit/49822da98b16bff644f5d52d7ad4d22f86be1591))

### Dependencies

- The following workspace dependencies were updated
  - devDependencies
    - @zgeoff/boxxy-paths bumped to 1.0.0
