# DSH / Cordis “无法恢复”小实验（Windows 11）

这些演示只写入本目录的 `state/`，以及启动一个会在约 15 秒后自动退出的本地子进程；不会删除系统文件，也不会访问真实外部服务。

已完成的 Windows 验证记录见 [`TEST-RESULTS-zh.md`](./TEST-RESULTS-zh.md)。
DSH由DeepSeek团队提供，插件和测试部分代码由GPT提供。
实验原理如论文所述： https://github.com/cordiverse/paper 
注意路径问题。

## 起步：一键完成全部测试

在 PowerShell 中进入本目录。先把示例路径替换成你自己的解压或克隆目录：

```powershell
Set-Location -LiteralPath 'X:\path\to\dsh-recovery-lab'
node .\run-tests.mjs
```

脚本会：

- 生成 Windows-safe 的插件 URL；
- 在 `state\dsh-home` 创建隔离的 DSH profile，不修改你平时使用的 DSH 配置；
- 启动本地 observer 和 DSH；
- 按下文 1～6 的顺序切换插件并断言结果；
- 等待 detached child 完成 15 次安全心跳；
- 恢复两份配置为初始开关状态并关闭脚本启动的服务。

正常耗时约 30～45 秒。结果写入：

- `state\test-report.txt`
- `state\dsh-test.log`
- `state\observer-test.log`

文件写入、child heartbeat 和 observer 历史会按实验目的保留在 `state\` 中。

## 观察：手动启动与切换

如果要逐项观察，先生成配置并初始化隔离 profile：

```powershell
Set-Location -LiteralPath 'X:\path\to\dsh-recovery-lab'
node .\make-config.mjs

$env:DSH_HOME = (Join-Path $PWD 'state\dsh-home')
npx.cmd @deepseek-ai/dsh web --dump-config | Out-Null

$livePatch = Join-Path $env:DSH_HOME 'profiles\web\cordis.patch.yml'
Copy-Item -LiteralPath .\lab.cordis.yml -Destination $livePatch -Force
npx.cmd @deepseek-ai/dsh web
```

保持该窗口运行。另开一个编辑器，编辑 `$livePatch`，不要编辑 `lab.cordis.yml`：

```powershell
notepad.exe $livePatch
```

把某个插件的 `disabled: true` 改为 `disabled: false` 会加载它，改回 `true` 会卸载它。保存后等 1～2 秒观察 DSH 终端日志。

PowerShell 的执行策略可能阻止 `npm.ps1` / `npx.ps1`，所以这里明确使用 `npx.cmd`。

## 1. 对照组：可恢复 timer

把 `demo-good` 的 `disabled` 改成 `false`，会每秒打印 `[GOOD] tracked tick`。

再改回 `true`：会看到 `[GOOD] disposer ran`，tick 停止。

说明：资源通过 `ctx.effect()` 被 Cordis Runtime 所有，因此可以在 unload 时回收。

## 2. 绕过 Cordis：raw timer 泄漏

把 `demo-bad-timer` 改成 `false`，等出现 tick 后再改回 `true`。

会先看到插件 disposer 的卸载标记，但 `[BAD-TIMER] raw tick ...` 仍继续打印，最多 30 次后自停。

说明：卸载标记由 Cordis 管理，但 raw timer 本身没有交给 Cordis。Fiber unload 不等于未托管资源消失。

## 3. 持久状态：文件写入不会因 unload 消失

把 `demo-bad-file` 改成 `false`，看到写入日志后改回 `true`。查看：

```powershell
Get-Content .\state\durable-ledger.txt
```

卸载标记出现后，那一行仍在。重复加载会不断追加。

说明：Cordis 能撤销 Context 注册，不会自动撤销任意持久化 I/O。专门写 compensation 也不等于让已发生的历史消失；并发写入或外部读者存在时更明显。

## 4. 越过插件边界：detached child 继续存活

把 `demo-bad-child` 改成 `false`，看到 child pid 后立即改回 `true`。持续观察：

```powershell
Get-Content .\state\child-heartbeat.txt -Wait
```

插件卸载标记出现后，文件仍约每秒增长一次，直到子进程自行退出（共 15 次心跳）。

说明：工作逃逸到了 Cordis 不拥有的 OS 进程。没有显式 ownership/kill 机制，Cordis 无法替插件回收它。

## 5. 有 disposer 也会“恢复错”

`demo-shared-observer` 默认开启，每秒打印共享变量。按顺序操作：

1. 启用 `demo-shared-a`，观察值变成 `A`。
2. 启用 `demo-shared-b`，观察值变成 `B`。
3. 只卸载 A；B 仍 ACTIVE，但 A 的 disposer 把值恢复成 `<unset>`。
4. 再卸载 B；B 把自己加载时记住的旧值 `A` 恢复回来。

两个插件都卸载后，反而留下“幽灵 A”。

说明：A/B 都使用了 `ctx.effect()` 并有 disposer，仍然失败，因为两个 effect 在同一可变位置上相互干扰。可组合方案通常需要 owner/contribution/registry 模型，而不是“记旧值然后恢复”。

## 6. 外部观察者已经看见的信息不可逆

先在第二个 PowerShell 窗口启动 observer：

```powershell
Set-Location -LiteralPath 'X:\path\to\dsh-recovery-lab'
node .\observer-server.mjs
```

浏览器打开 `http://127.0.0.1:31337/`。启用 `demo-external-observer`，等它收到 HTTP 200 后再卸载。刷新网页，observer 的计数和历史仍存在。

说明：即使后来发送“撤回”消息，也不能让另一个系统曾经观察到的信息变成“从未发生”。

## 清理实验痕迹

先停止手动启动的 DSH 和 observer，再按需删除实验产物：

```powershell
$artifacts = @(
  '.\state\durable-ledger.txt',
  '.\state\child-heartbeat.txt',
  '.\state\observer-events.txt',
  '.\state\dsh-test.log',
  '.\state\observer-test.log',
  '.\state\test-report.txt'
)
Remove-Item -LiteralPath $artifacts -Force -ErrorAction SilentlyContinue
```

共享状态只存在于 DSH 进程的 `globalThis`；停止该进程即会清空。
