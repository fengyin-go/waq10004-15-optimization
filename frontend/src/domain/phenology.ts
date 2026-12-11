import type { EntryRow } from '@/data/types'

export const MODULE = 'phenology'
export const ENTITY = '物候记录'
export const NAME = '物候记录'
export const OPERATION_TERM = "确认记录"
export const FIELDS = [
  "物种名称",
  "物候阶段",
  "记录日期",
  "登记编号",
  "负责人",
  "生效版本",
  "附注",
  "登记时间",
  "登记类型",
  "观察周",
  "交班单回执",
]
export const REQUIRED_FIELDS = ["物种名称", "物候阶段", "记录日期"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {
  "确认记录": "已确认",
  "提交确认": "待确认",
  "撤回记录": "已撤回",
}

/** 首次返青日唯一性约束只约束返青阶段。 */
export const GREENUP_STAGE = "返青"
export const REGISTER_ON_SITE = "现场登记"
export const REGISTER_BACKFILL = "补登"

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  if (values["记录日期"]?.trim() && !isIsoDate(values["记录日期"].trim())) {
    missing.push("记录日期（需为 YYYY-MM-DD）")
  }
  return missing
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
}

/** 观察所属轮次：以野外观察年份计（登记时间不影响轮次）。 */
export function roundOf(observationDate: string): string {
  return `${observationDate.slice(0, 4)}年度返青轮次`
}

/**
 * ISO-8601 周编号（周一开始）。登记时间晚于观察日期的补登记录，
 * 仍按野外观察日期归属周，不跨周。
 */
export function isoWeekOf(observationDate: string): string {
  const date = new Date(`${observationDate}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return ""
  // ISO-8601：周年份取本周四所在公历年，第 1 周是含该年第一个周四的周。
  const day = date.getUTCDay() // 0=周日 … 6=周六
  const mondayOffset = (day + 6) % 7 // 距本周一的天数
  const thursday = new Date(date)
  thursday.setUTCDate(date.getUTCDate() - mondayOffset + 3)
  const isoYear = thursday.getUTCFullYear()
  const jan4 = new Date(Date.UTC(isoYear, 0, 4))
  const firstMonday = new Date(jan4)
  firstMonday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7))
  const week = 1 + Math.round((thursday.getTime() - firstMonday.getTime()) / 604800000)
  return `${isoYear}-W${String(week).padStart(2, "0")}`
}

/**
 * 判定登记类型：登记时间缺失或与观察同日视为现场登记；
 * 登记时间晚于观察日期（含跨周、跨月补报）视为补登。
 */
export function classifyRegistration(observationDate: string, registeredAt: string): string {
  const registeredDay = (registeredAt || "").slice(0, 10)
  if (!registeredDay || registeredDay <= observationDate) return REGISTER_ON_SITE
  return REGISTER_BACKFILL
}

/** 交班单编号：PH-H + 四位序号。 */
export function handoverNo(seq: number): string {
  return `PH-H${String(seq).padStart(4, "0")}`
}

/** 记录登记编号：H- + 四位序号（物候登记 H-3206 等）。 */
export function registrationNo(seq: number): string {
  return `H-${String(seq).padStart(4, "0")}`
}

/** 从已有记录的登记编号里解析最大序号，新录入按最大序号 + 1 发号，避免与内部 id 撞号。 */
export function nextRegistrationSeq(rows: EntryRow[]): number {
  let max = 0
  for (const row of rows) {
    const match = /^H-(\d+)$/.exec(String(row["登记编号"] ?? ""))
    if (match) max = Math.max(max, Number(match[1]))
  }
  return max + 1
}

/** 组装一条新物候记录（含观察周与补登判定），不落盘。 */
export function buildEntry(id: number, seq: number, values: Record<string, string>): EntryRow {
  const observationDate = (values["记录日期"] || "").trim()
  const registeredAt = (values["登记时间"] || "").trim()
  const explicitType = (values["登记类型"] || "").trim()
  const fields: Record<string, string> = {
    物种名称: (values["物种名称"] || "").trim(),
    物候阶段: (values["物候阶段"] || "").trim(),
    记录日期: observationDate,
    登记编号: (values["登记编号"] || "").trim() || registrationNo(seq),
    负责人: (values["负责人"] || "").trim(),
    生效版本: (values["生效版本"] || "").trim(),
    附注: (values["附注"] || "").trim(),
    登记时间: registeredAt,
    登记类型: explicitType || classifyRegistration(observationDate, registeredAt),
    观察周: isoWeekOf(observationDate),
    交班单回执: (values["交班单回执"] || "").trim(),
  }
  return { id, ...fields, status: STATUS_ORDER[0], pending: true, abnormal: false }
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
