import { runAction as runGenericAction } from '@/api/local-service'
import { listHandovers, listRows, saveHandovers, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, HandoverReceipt } from '@/data/types'
import {
  GREENUP_STAGE,
  buildEntry,
  handoverNo,
  isoWeekOf,
  nextRegistrationSeq,
  roundOf,
  validate,
} from '@/domain/phenology'

export const HANDOVER_ACTION = '签发交班单'

/** 物候记录录入：自动补观察周、补登判定与登记编号，登记时间不改观察所属周。 */
export function createPhenologyEntry(values: Record<string, string>): ActionResult {
  const missing = validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows('phenology')
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const seq = nextRegistrationSeq(rows)
  const entry = buildEntry(id, seq, values)
  saveRows('phenology', [...rows, entry])
  const backfillHint = entry["登记类型"] === "补登" ? "（补登，观察周按野外观察日期计）" : ""
  return { ok: true, message: `物候记录已登记${backfillHint}，登记编号 ${entry["登记编号"]}` }
}

function findRecord(id: number): EntryRow | undefined {
  return listRows('phenology').find((row) => Number(row.id) === id)
}

function receiptSnapshot(receipt: HandoverReceipt): string {
  return [
    receipt.receiptNo,
    receipt.registrationNo,
    receipt.species,
    receipt.stage,
    receipt.observationDate,
    receipt.isoWeek,
    receipt.round,
  ].join('|')
}

/** 交班单查询：回执编号、物种、阶段、观察日期、轮次与历史季报来源都可过滤。 */
export function listPhenologyHandovers(filters: Record<string, string> = {}): HandoverReceipt[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) return listHandovers()
  return listHandovers().filter((receipt) =>
    pairs.every(([field, raw]) => {
      const value = raw.trim()
      const actual = String(receipt[field as keyof HandoverReceipt] ?? '')
      // observationDate 是野外观察日期，按完整日期或年月前缀精确匹配。
      if (field === 'observationDate') {
        return actual === value || actual.startsWith(value)
      }
      return actual.includes(value)
    }),
  )
}

/**
 * 签发物候交班单（不改变记录状态，只签发凭证）。
 * 同一物种同一轮次只允许一张有效返青交班单；已撤回记录不能作为首次返青依据。
 * 历史交班单（如被季报采用的 3 月 4 日原件）已撤回记录关联，不阻挡本轮新签发。
 */
export function issuePhenologyHandover(id: number): ActionResult {
  const record = findRecord(id)
  if (!record) {
    return { ok: false, message: `没有找到编号为 ${id} 的物候记录` }
  }
  if (record.status === '已撤回') {
    return {
      ok: false,
      message: `登记编号 ${record["登记编号"]} 的办理状态为已撤回，不能凭其签发物候交班单；3 月 4 日原件作为独立观察仍可查，更正争议另办`,
    }
  }
  const observationDate = String(record["记录日期"] ?? '')
  const species = String(record["物种名称"] ?? '')
  const stage = String(record["物候阶段"] ?? '')
  const round = roundOf(observationDate)
  const receipts = listHandovers()

  const existing = receipts.find(
    (receipt) =>
      receipt.recordId === id &&
      receipt.observationDate === observationDate &&
      receipt.status === '有效',
  )
  if (existing) {
    return {
      ok: true,
      receiptNo: existing.receiptNo,
      message: `物候交班单已签发：回执 ${existing.receiptNo}（${species} ${observationDate} ${stage}）`,
    }
  }

  if (stage === GREENUP_STAGE) {
    // 关联记录已撤回的历史回执（如季报采用过的 3 月 4 日原件）不阻挡本轮首次返青签发，
    // 但回执本身保留，旧季报仍凭它查询。
    const conflict = receipts.find(
      (receipt) =>
        receipt.status === '有效' &&
        receipt.stage === GREENUP_STAGE &&
        receipt.species === species &&
        receipt.round === round &&
        findRecord(receipt.recordId)?.status !== '已撤回',
    )
    if (conflict) {
      return {
        ok: false,
        message:
          `本轮（${round}）${species}只能确认一个有效首次返青日：已有交班单 ${conflict.receiptNo}（${conflict.observationDate}）。` +
          `受理中的报告可先签已核定的较早观察，原更正争议另办；整份报告继续待更正结案的，不在此重复签发`,
        receiptNo: conflict.receiptNo,
      }
    }
  }

  const seq = Math.max(0, ...receipts.map((receipt) => receipt.id)) + 1
  const receiptNo = handoverNo(seq)
  const receipt: HandoverReceipt = {
    id: seq,
    receiptNo,
    module: 'phenology',
    recordId: id,
    registrationNo: String(record["登记编号"] ?? ''),
    species,
    stage,
    observationDate,
    isoWeek: isoWeekOf(observationDate),
    round,
    issuedAt: new Date().toISOString().slice(0, 16),
    status: '有效',
    sourceQuarter: '',
    linkedSummary: '',
    note: '',
  }
  saveHandovers([...receipts, receipt])

  const rows = listRows('phenology')
  const index = rows.findIndex((row) => Number(row.id) === id)
  const updated: EntryRow = { ...rows[index], 交班单回执: receiptNo }
  rows[index] = updated
  saveRows('phenology', rows)

  return {
    ok: true,
    receiptNo,
    message:
      `物候交班单已签发：回执 ${receiptNo}，快照 ${receiptSnapshot(receipt)}。` +
      (stage === GREENUP_STAGE ? `该回执即 ${round} ${species} 的唯一有效首次返青依据；` : '') +
      `登记时间不改变观察所属周（${receipt.isoWeek}）`,
  }
}

/**
 * 交班单更正：只在原回执上留痕（标为已更正并记原因），历史观察日期快照不变；
 * 旧季报仍凭原回执查询。更正后释放该物种本轮返青唯一性，可另行签发。
 */
export function correctPhenologyHandover(receiptNo: string, reason: string): ActionResult {
  const receipts = listHandovers()
  const index = receipts.findIndex((receipt) => receipt.receiptNo === receiptNo)
  if (index < 0) {
    return { ok: false, message: `没有找到回执编号为 ${receiptNo} 的物候交班单` }
  }
  const target = receipts[index]
  if (target.status === '已更正') {
    return { ok: false, message: `交班单 ${receiptNo} 已处于已更正状态，不能重复更正` }
  }
  const corrected: HandoverReceipt = {
    ...target,
    status: '已更正',
    correctedAt: new Date().toISOString().slice(0, 16),
    correctionReason: reason.trim() || '返青日期更正，原观察日期留档',
  }
  const next = [...receipts]
  next[index] = corrected
  saveHandovers(next)
  return {
    ok: true,
    receiptNo,
    message:
      `交班单 ${receiptNo} 已标记为已更正（原因：${corrected.correctionReason}）；` +
      `原观察日期 ${target.observationDate} 快照保留，历史季报${target.sourceQuarter || ''}仍凭本回执查询`,
  }
}

/** 物候动作路由：签发交班单走专用规则，其余动作走通用状态流转。 */
export function runPhenologyAction(id: number, action: string): ActionResult {
  if (action === HANDOVER_ACTION) {
    return issuePhenologyHandover(id)
  }
  return runGenericAction('phenology', id, action)
}
