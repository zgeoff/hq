# Changelog

## [6.0.0](https://github.com/zgeoff/hq/compare/boxxy-atc@5.2.0...boxxy-atc@6.0.0) (2026-12-28)

### ⚠ BREAKING CHANGES

- **atc:** answer not-now when a host or an account can't run
  ([#218](https://github.com/zgeoff/hq/issues/218))

### Features

- **atc:** answer not-now when a host or an account can't run
  ([#218](https://github.com/zgeoff/hq/issues/218))
  ([b02a743](https://github.com/zgeoff/hq/commit/b02a743edbc6c64c5fae59b56be0a53218622723))

## [5.2.0](https://github.com/zgeoff/hq/compare/boxxy-atc@5.1.0...boxxy-atc@5.2.0) (2026-12-25)

### Features

- **atc:** let a recipe name its atc daemon ([#205](https://github.com/zgeoff/hq/issues/205))
  ([15cbf2b](https://github.com/zgeoff/hq/commit/15cbf2bfe4437a2526f29845b8e7fd5862842abf))

## [5.1.0](https://github.com/zgeoff/hq/compare/boxxy-atc@5.0.0...boxxy-atc@5.1.0) (2026-12-25)

### Features

- **atc:** return an attempt when its host cannot start it
  ([#201](https://github.com/zgeoff/hq/issues/201))
  ([0dfd17f](https://github.com/zgeoff/hq/commit/0dfd17f4c22a3603cf65031652009e2dfa1ac796))

## [5.0.0](https://github.com/zgeoff/hq/compare/boxxy-atc@4.0.0...boxxy-atc@5.0.0) (2026-12-23)

### ⚠ BREAKING CHANGES

- **paths:** @zgeoff/boxxy-paths no longer exports ./test-utils/*, so its github-handlers module is
  gone, and it no longer has an msw peer. Use createFakeGitHub from @zgeoff/testing/github in its
  place.

### Tests

- **paths:** move the tests to the shared github fake
  ([#158](https://github.com/zgeoff/hq/issues/158))
  ([d1a0c4d](https://github.com/zgeoff/hq/commit/d1a0c4d77dbc63cf53f43640c37428374e659df6))

## [4.0.0](https://github.com/zgeoff/hq/compare/boxxy-atc@3.0.0...boxxy-atc@4.0.0) (2026-12-23)

### ⚠ BREAKING CHANGES

- **atc:** the fake gateway now answers as atc does. A new message to a session that was killed
  fails with session_dead. A forget of a live session without stop fails with session_live. A kill
  of an exited session answers stopped: false. The first answer to a message has the status queued.
  A request without x-atc-major, or with another major version, fails with protocol_mismatch. Every
  atc error code answers HTTP 500.

### Bug Fixes

- **atc:** refuse in the fake gateway what atc refuses
  ([#154](https://github.com/zgeoff/hq/issues/154))
  ([35ca09e](https://github.com/zgeoff/hq/commit/35ca09e8e6ddfffa6a8ae21bc8763559a69c6453))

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
