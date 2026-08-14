# DSH / Cordis Recovery Lab

A small Windows-oriented lab that demonstrates which plugin effects Cordis can clean up on unload and which effects are inherently unmanaged, interfering, persistent, or externally observed.

- [中文实验说明](./README-zh.md)
- [Windows 测试记录](./TEST-RESULTS-zh.md)

## Quick verification

```powershell
node .\run-tests.mjs
```

The test runner uses an isolated DSH home under `state/`, restores its generated configuration, and stops the services it starts. Runtime state and machine-specific generated configuration are excluded by `.gitignore`.
