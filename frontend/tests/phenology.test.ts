import { describe, it, expect, beforeEach } from 'vitest'
import { filterRows, listEntries } from '@/api/local-service'
import {
  correctPhenologyHandover,
  createPhenologyEntry,
  issuePhenologyHandover,
  listPhenologyHandovers,
  runPhenologyAction,
} from '@/api/phenology-service'
import { resetHandovers, resetRows, listRows } from '@/data/local-store'
import { PHENOLOGY_TOTAL } from '@/data/phenology-seed'
import { isoWeekOf, classifyRegistration } from '@/domain/phenology'

const MARCH2_ID = PHENOLOGY_TOTAL - 1 // H-3205
const MARCH4_ID = PHENOLOGY_TOTAL // H-3206

function row(id: number) {
  return listRows('phenology').find((r) => Number(r.id) === id)!
}

describe('物候冷开数据与浏览器性能口径', () => {
  beforeEach(() => {
    resetRows('phenology')
    resetHandovers()
  })

  it('冷开一次摆出 3200 条，物候登记 H-3206 位于整表末端', () => {
    const rows = listRows('phenology')
    expect(rows).toHaveLength(3200)
    expect(rows.at(-1)?.['登记编号']).toBe('H-3206')
    expect(rows.at(-2)?.['登记编号']).toBe('H-3205')
  })

  it('筛出北岭冷杉后只有两条，末条办理状态为已撤回，另一条是待确认补登', () => {
    const matched = filterRows(listRows('phenology'), { 物种名称: '北岭冷杉' })
    expect(matched).toHaveLength(2)
    expect(matched.every((r) => r['物候阶段'] === '返青')).toBe(true)
    const withdrawn = matched.find((r) => Number(r.id) === MARCH4_ID)!
    expect(withdrawn.status).toBe('已撤回')
    const backfill = matched.find((r) => Number(r.id) === MARCH2_ID)!
    expect(backfill.status).toBe('待确认')
    expect(backfill['登记类型']).toBe('补登')
  })

  it('单物种筛选结果不超过 115 条，分页窗口每页 100 行', () => {
    for (const species of ['辽东栎', '白桦', '红松']) {
      const matched = filterRows(listRows('phenology'), { 物种名称: species })
      expect(matched.length).toBeLessThanOrEqual(115)
    }
    const page1 = listEntries('phenology', {}, 1, 100)
    expect(page1.items).toHaveLength(100)
    expect(page1.total).toBe(3200)
    const last = listEntries('phenology', {}, 32, 100)
    expect(last.items).toHaveLength(100)
    expect(last.items.at(-1)?.['登记编号']).toBe('H-3206')
  })

  it('日期筛选以野外观察日期为依据，按返青阶段和日期查得到档案末条并保留登记编号', () => {
    const matched = filterRows(listRows('phenology'), {
      物候阶段: '返青',
      记录日期: '2026-03-04',
    })
    expect(matched).toHaveLength(1)
    expect(matched[0]['登记编号']).toBe('H-3206')
    // 年月前缀同样命中，且不会因子串误匹配。
    const prefix = filterRows(listRows('phenology'), { 记录日期: '2026-03' })
    expect(prefix.map((r) => r.id)).toContain(MARCH2_ID)
    expect(prefix.map((r) => r.id)).toContain(MARCH4_ID)
  })
})

describe('观察周与补登判定', () => {
  beforeEach(() => {
    resetRows('phenology')
    resetHandovers()
  })

  it('登记时间不改观察所属的周：3 月 2 日观察、3 月 9 日补登仍归原 ISO 周', () => {
    expect(isoWeekOf('2026-03-02')).toBe('2026-W10')
    expect(isoWeekOf('2026-03-04')).toBe('2026-W10')
    expect(isoWeekOf('2026-03-09')).toBe('2026-W11')
    const backfill = row(MARCH2_ID)
    expect(backfill['观察周']).toBe('2026-W10')
    expect(backfill['登记时间'].slice(0, 10)).toBe('2026-03-09')
  })

  it('旧周接件时从物候检索页录入补报：登记类型自动判为补登，观察周按观察日期', () => {
    const result = createPhenologyEntry({
      物种名称: '北岭冷杉',
      物候阶段: '展叶',
      记录日期: '2026-03-03',
      登记时间: '2026-03-10T09:00',
    } as Record<string, string>)
    expect(result.ok).toBe(true)
    const created = listRows('phenology').at(-1)!
    expect(created['物种名称']).toBe('北岭冷杉')
    expect(created['登记类型']).toBe('补登')
    expect(created['观察周']).toBe('2026-W10')
    expect(created['登记编号']).toMatch(/^H-\d{4}$/)
  })

  it('同日登记判为现场登记，不会误标补登', () => {
    expect(classifyRegistration('2026-03-02', '2026-03-02T18:00')).toBe('现场登记')
    expect(classifyRegistration('2026-03-02', '2026-03-03T08:00')).toBe('补登')
  })
})

describe('物候交班单与首次返青日唯一性', () => {
  beforeEach(() => {
    resetRows('phenology')
    resetHandovers()
  })

  it('历史季报已受理 3 月 4 日交班单，旧季报凭原回执仍可查', () => {
    const receipts = listPhenologyHandovers({ receiptNo: 'PH-H0001' })
    expect(receipts).toHaveLength(1)
    const historical = receipts[0]
    expect(historical.observationDate).toBe('2026-03-04')
    expect(historical.sourceQuarter).toContain('第一季度季报')
    expect(historical.linkedSummary).toBe('SUMM-0001')
    expect(historical.status).toBe('有效')
  })

  it('已撤回的 3 月 4 日原件不能签发交班单，但作为独立观察仍可查', () => {
    const result = issuePhenologyHandover(MARCH4_ID)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('已撤回')
    const stillThere = row(MARCH4_ID)
    expect(stillThere['记录日期']).toBe('2026-03-04')
  })

  it('3 月 2 日原始观察经证实后可先签交班单，成为本轮唯一有效首次返青依据', () => {
    const result = issuePhenologyHandover(MARCH2_ID)
    expect(result.ok).toBe(true)
    expect(result.receiptNo).toMatch(/^PH-H\d{4}$/)
    const updated = row(MARCH2_ID)
    expect(updated['交班单回执']).toBe(result.receiptNo)
    const receipts = listPhenologyHandovers({ species: '北岭冷杉' })
    const valid = receipts.filter((r) => r.status === '有效' && r.stage === '返青')
    // 历史 PH-H0001 关联的是已撤回记录，但仍是有效历史回执；本轮新签发并存可查。
    expect(valid).toHaveLength(2)
  })

  it('同一物种本轮只能确认一个有效首次返青日：再签返青被正式拒绝并指明争议另办', () => {
    const first = issuePhenologyHandover(MARCH2_ID)
    expect(first.ok).toBe(true)
    // 再录入一条同物种同轮次返青并尝试签发
    const created = createPhenologyEntry({
      物种名称: '北岭冷杉',
      物候阶段: '返青',
      记录日期: '2026-03-06',
      登记时间: '2026-03-10T10:00',
    } as Record<string, string>)
    expect(created.ok).toBe(true)
    const newId = Number(listRows('phenology').at(-1)!.id)
    const blocked = issuePhenologyHandover(newId)
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('只能确认一个有效首次返青日')
    expect(blocked.message).toContain('争议另办')
  })

  it('重复签发同一条记录返回同一回执，不产生重复交班单', () => {
    const first = issuePhenologyHandover(MARCH2_ID)
    const second = issuePhenologyHandover(MARCH2_ID)
    expect(second.ok).toBe(true)
    expect(second.receiptNo).toBe(first.receiptNo)
    expect(listPhenologyHandovers({}).filter((r) => r.recordId === MARCH2_ID)).toHaveLength(1)
  })

  it('交班单更正可辨认：原回执留痕且历史观察日期快照不变，释放唯一性后可另行签发', () => {
    const issued = issuePhenologyHandover(MARCH2_ID)
    const corrected = correctPhenologyHandover(issued.receiptNo!, '以更早实地观察为准')
    expect(corrected.ok).toBe(true)
    const receipt = listPhenologyHandovers({ receiptNo: issued.receiptNo! })[0]
    expect(receipt.status).toBe('已更正')
    expect(receipt.observationDate).toBe('2026-03-02')
    expect(receipt.correctionReason).toContain('更早')
    // 已更正的不能重复更正
    expect(correctPhenologyHandover(issued.receiptNo!, '再改').ok).toBe(false)
    // 唯一性释放：新的返青记录可以签发
    const created = createPhenologyEntry({
      物种名称: '北岭冷杉',
      物候阶段: '返青',
      记录日期: '2026-03-01',
      登记时间: '2026-03-11T09:00',
    } as Record<string, string>)
    const newId = Number(listRows('phenology').at(-1)!.id)
    expect(created.ok).toBe(true)
    expect(issuePhenologyHandover(newId).ok).toBe(true)
  })

  it('非返青阶段不受首次返青唯一性限制', () => {
    const created = createPhenologyEntry({
      物种名称: '北岭冷杉',
      物候阶段: '展叶',
      记录日期: '2026-04-10',
      登记时间: '2026-04-10T11:00',
    } as Record<string, string>)
    const newId = Number(listRows('phenology').at(-1)!.id)
    expect(issuePhenologyHandover(newId).ok).toBe(true)
  })

  it('动作路由：签发交班单走专用规则，其余动作仍走通用状态流转', () => {
    const blocked = runPhenologyAction(MARCH4_ID, '签发交班单')
    expect(blocked.ok).toBe(false)
    const submit = runPhenologyAction(MARCH2_ID, '提交确认')
    expect(submit.ok).toBe(true)
    expect(row(MARCH2_ID).status).toBe('待确认')
  })

  it('本地缓存的旧周回执与当前提报分行可分：按回执编号各自查询', () => {
    issuePhenologyHandover(MARCH2_ID)
    const old = listPhenologyHandovers({ receiptNo: 'PH-H0001' })
    const current = listPhenologyHandovers({ observationDate: '2026-03-02' })
    expect(old).toHaveLength(1)
    expect(current).toHaveLength(1)
    expect(current[0].receiptNo).not.toBe('PH-H0001')
  })
})
