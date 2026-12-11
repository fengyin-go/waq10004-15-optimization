// 冷开性能计时：清空存储后导航到物候页，测量首屏可按日期查找的时间与 DOM 规模。
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:4173'
const PORT = 9334
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const { spawn } = await import('node:child_process')
  const profileDir = '/tmp/chromium-perf-profile-' + Date.now()
  const chrome = spawn('chromium', [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    `--remote-debugging-port=${PORT}`, '--window-size=1280,800',
    `--user-data-dir=${profileDir}`, 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'ignore'] })
  for (let i = 0; i < 40; i += 1) {
    try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(250) }
  }
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    }
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const callId = ++id
    pending.set(callId, { resolve, reject })
    ws.send(JSON.stringify({ id: callId, method, params }))
  })
  const evalJs = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails))
    return res.result.value
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })

  // 先打开同源页面，确保能写 localStorage，再清空后冷开。
  await send('Page.navigate', { url: `${BASE}/` })
  await sleep(800)
  await evalJs(`localStorage.clear()`)

  const marks = []
  const t0 = Date.now()
  await send('Page.navigate', { url: `${BASE}/phenology` })
  let rows = 0
  for (let i = 0; i < 80; i += 1) {
    rows = await evalJs(`document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]').length`)
    if (rows > 0) {
      marks.push(['首行渲染', Date.now() - t0])
      break
    }
    await sleep(100)
  }
  // 筛选框可输入即视为「能按日期查找」
  let interactiveMs = 0
  for (let i = 0; i < 80; i += 1) {
    const ready = await evalJs(`!!document.querySelector('[data-testid="filter-记录日期"]')`)
    if (ready) {
      interactiveMs = Date.now() - t0
      marks.push(['可按日期查找', interactiveMs])
      break
    }
    await sleep(100)
  }
  const domStats = await evalJs(`({
    rows: document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]').length,
    nodes: document.getElementsByTagName('*').length,
    bodyKb: Math.round(new Blob([document.body.innerHTML]).size / 1024),
    storageKb: Math.round((localStorage.getItem('eco-monitor:entries:v2') || '').length / 1024),
  })`)
  // 实际输入日期查询的响应耗时
  const q0 = Date.now()
  await evalJs(`
    (() => {
      const d = document.querySelector('[data-testid="filter-记录日期"]');
      d.value = '2026-03-04';
      d.dispatchEvent(new Event('input', { bubbles: true }));
      const s = document.querySelector('[data-testid="filter-物候阶段"]');
      s.value = '返青';
      s.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="query"]').click();
    })()
  `)
  for (let i = 0; i < 40; i += 1) {
    const n = await evalJs(`document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]').length`)
    if (n === 1) {
      marks.push(['返青+日期查询完成', Date.now() - q0])
      break
    }
    await sleep(100)
  }

  console.log(JSON.stringify({ marks, domStats, constraint: '首屏行 ≤ 115' }, null, 2))
  chrome.kill()
  ws.close()
  process.exit(domStats.rows <= 115 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
