import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const configFile = join(here, 'lab.cordis.yml')
const makeConfigFile = join(here, 'make-config.mjs')
const observerFile = join(here, 'observer-server.mjs')
const stateDir = join(here, 'state')
const ledgerFile = join(stateDir, 'durable-ledger.txt')
const heartbeatFile = join(stateDir, 'child-heartbeat.txt')
const observerEventsFile = join(stateDir, 'observer-events.txt')
const dshLogFile = join(stateDir, 'dsh-test.log')
const observerLogFile = join(stateDir, 'observer-test.log')
const reportFile = join(stateDir, 'test-report.txt')
const dshHome = join(stateDir, 'dsh-home')
const liveConfigFile = join(dshHome, 'profiles', 'web', 'cordis.patch.yml')

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const startedAt = new Date()
const results = []
let dsh
let observer
let failure

function lineCount(filename) {
  if (!existsSync(filename)) return 0
  return readFileSync(filename, 'utf8').split(/\r?\n/).filter(Boolean).length
}

function occurrences(text, needle) {
  return text.split(needle).length - 1
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function pass(name, detail) {
  results.push({ name, detail })
  console.log(`PASS ${name}: ${detail}`)
}

function runMakeConfig() {
  const result = spawnSync(process.execPath, [makeConfigFile], {
    cwd: here,
    encoding: 'utf8',
  })
  if (result.status !== 0) {
    throw new Error(`make-config.mjs failed: ${result.stderr || result.stdout}`)
  }
}

function startCaptured(command, args, label, env = process.env) {
  const child = spawn(command, args, {
    cwd: here,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const captured = {
    child,
    label,
    text: '',
    stdout: '',
    stderr: '',
    exitInfo: undefined,
  }

  captured.exitPromise = new Promise(resolve => {
    child.once('exit', (code, signal) => {
      captured.exitInfo = { code, signal }
      resolve(captured.exitInfo)
    })
  })

  child.stdout.on('data', chunk => {
    const value = chunk.toString('utf8')
    captured.stdout += value
    captured.text += value
  })
  child.stderr.on('data', chunk => {
    const value = chunk.toString('utf8')
    captured.stderr += value
    captured.text += value
  })
  child.once('error', error => {
    captured.text += `\n[spawn error] ${error.stack || error}\n`
  })
  return captured
}

function startDsh() {
  const env = { ...process.env, DSH_HOME: dshHome }
  if (process.platform === 'win32') {
    const command = 'npx.cmd --yes @deepseek-ai/dsh web --port 0'
    return startCaptured(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], 'DSH', env)
  }
  return startCaptured('npx', ['--yes', '@deepseek-ai/dsh', 'web', '--port', '0'], 'DSH', env)
}

function prepareIsolatedProfile() {
  const env = { ...process.env, DSH_HOME: dshHome }
  const result = process.platform === 'win32'
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npx.cmd --yes @deepseek-ai/dsh web --dump-config'], {
        cwd: here,
        env,
        encoding: 'utf8',
      })
    : spawnSync('npx', ['--yes', '@deepseek-ai/dsh', 'web', '--dump-config'], {
        cwd: here,
        env,
        encoding: 'utf8',
      })

  if (result.status !== 0) {
    throw new Error(`failed to initialize isolated DSH profile: ${result.stderr || result.stdout}`)
  }
  writeFileSync(liveConfigFile, readFileSync(configFile, 'utf8'), 'utf8')
}

async function waitForText(processInfo, needle, since = 0, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = processInfo.text.indexOf(needle, since)
    if (found !== -1) return found
    if (processInfo.exitInfo) {
      throw new Error(`${processInfo.label} exited before producing ${JSON.stringify(needle)} (${JSON.stringify(processInfo.exitInfo)})`)
    }
    await sleep(50)
  }
  throw new Error(`timed out waiting for ${processInfo.label} output ${JSON.stringify(needle)}`)
}

async function waitUntil(predicate, description, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await sleep(50)
  }
  throw new Error(`timed out waiting for ${description}`)
}

function setDisabled(id, disabled) {
  const lines = readFileSync(liveConfigFile, 'utf8').split(/\r?\n/)
  const marker = `    - id: ${id}`
  const entryIndex = lines.indexOf(marker)
  if (entryIndex === -1) throw new Error(`config entry not found: ${id}`)

  let disabledIndex = -1
  for (let index = entryIndex + 1; index < lines.length; index += 1) {
    if (/^\s+- id: /.test(lines[index])) break
    if (/^\s+disabled: (?:true|false)$/.test(lines[index])) {
      disabledIndex = index
      break
    }
  }
  if (disabledIndex === -1) throw new Error(`disabled flag not found: ${id}`)

  lines[disabledIndex] = lines[disabledIndex].replace(/(?:true|false)$/, String(disabled))
  writeFileSync(liveConfigFile, lines.join('\n'), 'utf8')
}

async function stopTree(processInfo) {
  if (!processInfo || processInfo.exitInfo) return
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/pid', String(processInfo.child.pid), '/t', '/f'], {
      windowsHide: true,
      stdio: 'ignore',
    })
  } else {
    processInfo.child.kill('SIGTERM')
  }
  await Promise.race([processInfo.exitPromise, sleep(3000)])
}

function tail(text, count = 80) {
  return text.split(/\r?\n/).slice(-count).join('\n')
}

async function run() {
  mkdirSync(stateDir, { recursive: true })

  console.log('Step 0/6: generate a portable Windows-safe Cordis patch')
  runMakeConfig()
  const generated = readFileSync(configFile, 'utf8')
  const pluginNames = [...generated.matchAll(/^\s+name: '([^']+)'$/gm)].map(match => match[1])
  assert(pluginNames.length === 8, `expected 8 generated plugin URLs, got ${pluginNames.length}`)
  assert(pluginNames.every(name => name.startsWith('file:///')), 'all plugin names must be file:/// URLs')
  prepareIsolatedProfile()
  pass('configuration', '8 plugin paths are valid file:/// URLs and installed into an isolated live profile patch')

  console.log('Starting the local observer and DSH web profile...')
  observer = startCaptured(process.execPath, [observerFile], 'observer')
  await waitForText(observer, 'External observer: http://127.0.0.1:31337/', 0, 5000)

  dsh = startDsh()
  await waitForText(dsh, 'dsh web: http://127.0.0.1:', 0, 45000)
  await waitForText(dsh, '[OBSERVER] shared value = <unset>', 0, 5000)

  console.log('Step 1/6: tracked timer is disposed')
  let since = dsh.text.length
  setDisabled('demo-good', false)
  await waitForText(dsh, '[GOOD] loaded: timer is owned by ctx.effect()', since)
  await waitForText(dsh, '[GOOD] tracked tick 2', since)
  since = dsh.text.length
  setDisabled('demo-good', true)
  await waitForText(dsh, '[GOOD] disposer ran: tracked timer stopped', since)
  const goodTicksAfterDispose = occurrences(dsh.text, '[GOOD] tracked tick')
  await sleep(1300)
  assert(occurrences(dsh.text, '[GOOD] tracked tick') === goodTicksAfterDispose, 'tracked timer ticked after its disposer')
  pass('tracked timer', 'disposer ran and no later tick appeared')

  console.log('Step 2/6: untracked raw timer leaks across unload')
  since = dsh.text.length
  setDisabled('demo-bad-timer', false)
  await waitForText(dsh, '[BAD-TIMER] raw tick 1', since)
  since = dsh.text.length
  setDisabled('demo-bad-timer', true)
  await waitForText(dsh, '[BAD-TIMER] plugin disposed; raw timer was intentionally left running', since)
  const badTicksAtDispose = occurrences(dsh.text, '[BAD-TIMER] raw tick')
  await waitUntil(
    () => occurrences(dsh.text, '[BAD-TIMER] raw tick') > badTicksAtDispose,
    'a raw timer tick after plugin disposal',
    4000,
  )
  pass('raw timer leak', 'a new raw tick appeared after the plugin disposer')

  console.log('Step 3/6: durable file write survives unload')
  const ledgerBefore = lineCount(ledgerFile)
  since = dsh.text.length
  setDisabled('demo-bad-file', false)
  await waitForText(dsh, '[BAD-FILE] appended a durable line to:', since)
  since = dsh.text.length
  setDisabled('demo-bad-file', true)
  await waitForText(dsh, '[BAD-FILE] plugin disposed; durable line was intentionally left in place', since)
  const ledgerAfter = lineCount(ledgerFile)
  assert(ledgerAfter >= ledgerBefore + 1, 'durable ledger did not gain a line')
  await sleep(500)
  assert(lineCount(ledgerFile) === ledgerAfter, 'durable ledger count changed unexpectedly after unload')
  pass('durable file', `ledger lines ${ledgerBefore} -> ${ledgerAfter} and remained present`)

  console.log('Step 4/6: detached child survives unload')
  const heartbeatBefore = lineCount(heartbeatFile)
  since = dsh.text.length
  setDisabled('demo-bad-child', false)
  await waitForText(dsh, '[BAD-CHILD] spawned detached child pid=', since)
  since = dsh.text.length
  setDisabled('demo-bad-child', true)
  await waitForText(dsh, '[BAD-CHILD] plugin disposed; detached child was intentionally left running', since)
  await waitUntil(
    () => lineCount(heartbeatFile) >= heartbeatBefore + 2,
    'two detached-child heartbeats after plugin disposal',
    5000,
  )
  pass('detached child', 'heartbeat file kept growing after the plugin disposer')

  console.log('Step 5/6: naive shared-state undo restores the wrong world')
  since = dsh.text.length
  setDisabled('demo-shared-a', false)
  await waitForText(dsh, '[A] set shared value to A; remembered old=<unset>', since)
  await waitForText(dsh, '[OBSERVER] shared value = "A"', since)

  since = dsh.text.length
  setDisabled('demo-shared-b', false)
  await waitForText(dsh, '[B] set shared value to B; remembered old="A"', since)
  await waitForText(dsh, '[OBSERVER] shared value = "B"', since)

  since = dsh.text.length
  setDisabled('demo-shared-a', true)
  await waitForText(dsh, '[A] disposer restored its remembered old value (<unset>)', since)
  await waitForText(dsh, '[OBSERVER] shared value = <unset>', since)

  since = dsh.text.length
  setDisabled('demo-shared-b', true)
  await waitForText(dsh, '[B] disposer restored its remembered old value ("A")', since)
  await waitForText(dsh, '[OBSERVER] shared value = "A"', since)
  pass('shared-state interference', 'unloading A erased active B; unloading B then left ghost A')

  console.log('Step 6/6: an external observer retains an emitted event')
  const observerEventsBefore = lineCount(observerEventsFile)
  since = dsh.text.length
  setDisabled('demo-external-observer', false)
  await waitForText(dsh, '[EXTERNAL] observer replied 200:', since, 10000)
  since = dsh.text.length
  setDisabled('demo-external-observer', true)
  await waitForText(dsh, '[EXTERNAL] plugin disposed; the observer history was intentionally left intact', since)
  const observerEventsAfter = lineCount(observerEventsFile)
  assert(observerEventsAfter >= observerEventsBefore + 1, 'observer history did not gain an event')
  await sleep(500)
  assert(lineCount(observerEventsFile) === observerEventsAfter, 'observer history count changed unexpectedly after unload')
  pass('external observer', `event count ${observerEventsBefore} -> ${observerEventsAfter} and remained present`)

  await waitUntil(
    () => lineCount(heartbeatFile) >= heartbeatBefore + 15,
    'detached child to complete its 15 safe heartbeats',
    20000,
  )
  pass('child safety bound', 'detached child stopped after its intended 15 heartbeats')
}

try {
  await run()
} catch (error) {
  failure = error instanceof Error ? error : new Error(String(error))
  console.error(`FAIL: ${failure.message}`)
} finally {
  try {
    runMakeConfig()
    if (existsSync(dirname(liveConfigFile))) {
      writeFileSync(liveConfigFile, readFileSync(configFile, 'utf8'), 'utf8')
    }
  } catch (error) {
    failure ??= error instanceof Error ? error : new Error(String(error))
  }

  await stopTree(dsh)
  await stopTree(observer)

  mkdirSync(stateDir, { recursive: true })
  writeFileSync(dshLogFile, dsh?.text || '', 'utf8')
  writeFileSync(observerLogFile, observer?.text || '', 'utf8')

  const report = [
    'DSH / Cordis recovery lab automated test report',
    `Started: ${startedAt.toISOString()}`,
    `Finished: ${new Date().toISOString()}`,
    `Status: ${failure ? 'FAIL' : 'PASS'}`,
    '',
    ...results.map(result => `PASS ${result.name}: ${result.detail}`),
    ...(failure ? ['', `FAIL: ${failure.stack || failure}`] : []),
    '',
    `DSH log: ${dshLogFile}`,
    `Observer log: ${observerLogFile}`,
    `Live profile patch: ${liveConfigFile}`,
  ].join('\n')
  writeFileSync(reportFile, `${report}\n`, 'utf8')
}

if (failure) {
  if (dsh?.text) console.error(`\nLast DSH output:\n${tail(dsh.text)}`)
  if (observer?.text) console.error(`\nLast observer output:\n${tail(observer.text)}`)
  process.exitCode = 1
} else {
  console.log(`All tests passed. Report: ${reportFile}`)
}
