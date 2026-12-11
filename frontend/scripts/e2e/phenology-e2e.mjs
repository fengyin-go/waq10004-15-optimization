// 无头 Chromium + CDP 验证：冷开 3200 条时首屏 DOM 行数、筛选链路与交班单操作。
// 运行：node scripts/e2e/phenology-e2e.mjs
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:4173'
const PORT = 9333

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function json(path) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`)
  return res.json()
}

async function main() {
  const { spawn } = await import('node:child_process')
  const profileDir = '/tmp/chromium-e2e-profile-' + Date.now()
  const chrome = spawn('chromium', [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1280,800',
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'ignore'] })

  for (let i = 0; i < 40; i += 1) {
    try {
      await json('/json/version')
      break
    } catch {
      await sleep(250)
    }
  }

  // 新建一个页面 target，直接连它的 webSocketDebuggerUrl，消息不再需要 sessionId 包装。
  const createRes = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })
  const target = await createRes.json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let msgId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    }
  })
  function send(method, params = {}) {
    const id = ++msgId
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }

  const results = []
  function check(name, condition, detail = '') {
    results.push({ name, ok: Boolean(condition), detail })
    console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 800, deviceScaleFactor: 1, mobile: false,
  })

  const startedAt = Date.now()
  await send('Page.navigate', { url: `${BASE}/phenology` })

  async function evalJs(expression) {
    const res = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails))
    return res.result.value
  }

  let firstPaintMs = 0
  for (let i = 0; i < 60; i += 1) {
    const count = await evalJs(`document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]').length`)
    if (count > 0) {
      firstPaintMs = Date.now() - startedAt
      break
    }
    await sleep(200)
  }

  const initialRowCount = await evalJs(`document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]').length`)
  check('冷开首屏数据行不超过 115 条', initialRowCount <= 115, `实际渲染 ${initialRowCount} 行，首屏用时 ${firstPaintMs}ms`)
  check('冷开首屏按分页窗口渲染 100 行', initialRowCount === 100, `实际 ${initialRowCount}`)

  const totalText = await evalJs(`document.querySelector('.pager-info')?.textContent || ''`)
  check('页脚显示总数 3200 与分页', totalText.includes('3200'), totalText)

  await evalJs(`
    const input = document.querySelector('[data-testid="filter-物种名称"]');
    input.value = '北岭冷杉';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  `)
  await evalJs(`document.querySelector('[data-testid="query"]').click()`)
  await sleep(600)
  const firRows = await evalJs(`[...document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]')].map(tr => ({
    id: tr.dataset.testid,
    status: tr.dataset.status,
    backfill: !!tr.querySelector('.backfill-badge'),
    registration: tr.querySelector('td:nth-child(4)')?.textContent,
  }))`)
  check('筛出北岭冷杉后只有两条', firRows.length === 2, JSON.stringify(firRows))
  const withdrawn = firRows.find((r) => r.status === '已撤回')
  const backfill = firRows.find((r) => r.backfill)
  check('其中一条办理状态为已撤回且为档案末条 H-3206', withdrawn?.registration === 'H-3206', JSON.stringify(withdrawn))
  check('另一条带补登标识（H-3205）', backfill?.registration === 'H-3205', JSON.stringify(backfill))

  await evalJs(`
    const stage = document.querySelector('[data-testid="filter-物候阶段"]');
    stage.value = '返青';
    stage.dispatchEvent(new Event('input', { bubbles: true }));
    const date = document.querySelector('[data-testid="filter-记录日期"]');
    date.value = '2026-03-04';
    date.dispatchEvent(new Event('input', { bubbles: true }));
  `)
  await evalJs(`document.querySelector('[data-testid="query"]').click()`)
  await sleep(600)
  const dated = await evalJs(`[...document.querySelectorAll('.data-table tbody tr[data-testid^="row-"]')].map(tr => tr.querySelector('td:nth-child(4)')?.textContent)`)
  check('按返青阶段与 3 月 4 日观察日期查到末条并保留登记编号', dated.length === 1 && dated[0] === 'H-3206', JSON.stringify(dated))

  await evalJs(`document.querySelector('[data-testid="reset"]').click()`)
  await sleep(400)
  await evalJs(`
    (() => {
      const box = document.querySelector('[data-testid="filter-物种名称"]');
      box.value = '北岭冷杉';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="query"]').click();
    })()
  `)
  await sleep(600)

  await evalJs(`document.querySelector('[data-testid="action-3200-签发交班单"]').click()`)
  await sleep(400)
  const blockedMsg = await evalJs(`document.querySelector('.error-text')?.textContent || ''`)
  check('已撤回的 3 月 4 日原件签发被正式拒绝', blockedMsg.includes('已撤回'), blockedMsg)

  await evalJs(`document.querySelector('[data-testid="action-3199-签发交班单"]').click()`)
  await sleep(400)
  const okMsg = await evalJs(`document.querySelector('[data-testid="info-message"]')?.textContent || ''`)
  check('3 月 2 日补登记录可签发交班单并给回执', okMsg.includes('PH-H0002'), okMsg)

  await evalJs(`document.querySelector('[data-testid="open-handover"]').click()`)
  await sleep(400)
  const receipts = await evalJs(`[...document.querySelectorAll('[data-testid^="handover-PH-H"]')].map(tr => tr.querySelector('td')?.textContent)`)
  check('历史回执 PH-H0001 与本轮回执 PH-H0002 均可查', receipts.includes('PH-H0001') && receipts.includes('PH-H0002'), JSON.stringify(receipts))

  await evalJs(`document.querySelector('[data-testid="action-3199-签发交班单"]').click()`)
  await sleep(400)
  const again = await evalJs(`document.querySelector('[data-testid="info-message"]')?.textContent || ''`)
  check('重复签发返回同一回执', again.includes('PH-H0002'), again)

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
  chrome.kill()
  ws.close()
  process.exit(failed.length ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
