import type { EntryRow, HandoverReceipt } from './types'
import {
  GREENUP_STAGE,
  REGISTER_BACKFILL,
  REGISTER_ON_SITE,
  isoWeekOf,
  roundOf,
} from '@/domain/phenology'

// 物候种子：冷开时一次摆出 3200 条，末两条是北岭冷杉返青争议（H-3205 / H-3206）。
export const PHENOLOGY_TOTAL = 3200

const FILLER_SPECIES = [
  "辽东栎", "白桦", "红松", "油松", "蒙古栎", "山杨", "胡桃楸", "水曲柳", "黄檗", "紫椴",
  "色木槭", "春榆", "暴马丁香", "榛子", "胡枝子", "绣线菊", "忍冬", "荚蒾", "接骨木", "卫矛",
  "鼠李", "山杏", "山丁子", "稠李", "茶条槭", "柠条", "沙棘", "酸枣", "荆条",
]
const STAGES = ["芽膨大", "芽开放", "展叶", "开花", "果熟", "叶变色", "落叶"]
const STATUSES = ["草稿", "待确认", "已确认", "已撤回"]

const SPECIES_FIR = "北岭冷杉"
const OBS_DATE_MAR2 = "2026-03-02"
const OBS_DATE_MAR4 = "2026-03-04"

function isoDateFromDayIndex(dayIndex: number): string {
  // 2026-01-05 为第 0 天，覆盖到 6 月底共 177 天。
  const date = new Date(Date.UTC(2026, 0, 5 + dayIndex))
  return date.toISOString().slice(0, 10)
}

function fillerRow(id: number): EntryRow {
  const index = id - 1
  const observationDate = isoDateFromDayIndex(index % 177)
  const status = STATUSES[index % STATUSES.length]
  return {
    id,
    status,
    pending: status === "草稿" || status === "待确认",
    abnormal: status === "已撤回",
    物种名称: FILLER_SPECIES[index % FILLER_SPECIES.length],
    物候阶段: STAGES[index % STAGES.length],
    记录日期: observationDate,
    // 3198 条填充记录占 H-0001…H-3198，末两条争议记录固定为 H-3205/H-3206（编号与 id 解耦）。
    登记编号: registrationLabel(id),
    负责人: "巡护组",
    生效版本: "2026 版",
    附注: "",
    登记时间: `${observationDate}T08:30`,
    登记类型: REGISTER_ON_SITE,
    观察周: isoWeekOf(observationDate),
    交班单回执: "",
  }
}

/** 末条 H-3206：现场 3 月 4 日观察、原件已撤回，但作为独立观察仍可查。 */
function withdrawnMarch4Row(id: number): EntryRow {
  return {
    id,
    status: "已撤回",
    pending: false,
    abnormal: true,
    物种名称: SPECIES_FIR,
    物候阶段: GREENUP_STAGE,
    记录日期: OBS_DATE_MAR4,
    登记编号: "H-3206",
    负责人: "巡护组",
    生效版本: "2026 版",
    附注: "2026 年第一季度季报原采用日期；原件已撤回，仍作为 3 月 4 日独立观察留档",
    登记时间: `${OBS_DATE_MAR4}T09:10`,
    登记类型: REGISTER_ON_SITE,
    观察周: isoWeekOf(OBS_DATE_MAR4),
    交班单回执: "PH-H0001",
  }
}

/** 末二条 H-3205：旧周接件期间补报的 3 月 2 日实地观察，观察周不随登记时间改变。 */
function backfilledMarch2Row(id: number): EntryRow {
  return {
    id,
    status: "待确认",
    pending: true,
    abnormal: false,
    物种名称: SPECIES_FIR,
    物候阶段: GREENUP_STAGE,
    记录日期: OBS_DATE_MAR2,
    登记编号: "H-3205",
    负责人: "巡护组",
    生效版本: "2026 版",
    附注: "旧周接件期间补报；按野外观察日期归入原观察周",
    登记时间: "2026-03-09T14:20",
    登记类型: REGISTER_BACKFILL,
    观察周: isoWeekOf(OBS_DATE_MAR2),
    交班单回执: "",
  }
}

// 填充记录 id 范围 1…3198，登记编号与 id 相同；H-3199…H-3204 的空号留给后续人工录入。
function registrationLabel(id: number): string {
  return `H-${String(id).padStart(4, "0")}`
}

export function buildPhenologySeed(): EntryRow[] {
  const rows: EntryRow[] = []
  for (let id = 1; id < PHENOLOGY_TOTAL - 1; id += 1) {
    rows.push(fillerRow(id))
  }
  rows.push(backfilledMarch2Row(PHENOLOGY_TOTAL - 1))
  rows.push(withdrawnMarch4Row(PHENOLOGY_TOTAL))
  return rows
}

/** 历史交班单：3 月 4 日原件已被 2026 年第一季度季报采用，凭回执 PH-H0001 仍可查。 */
export function buildHandoverSeed(): HandoverReceipt[] {
  return [
    {
      id: 1,
      receiptNo: "PH-H0001",
      module: "phenology",
      recordId: PHENOLOGY_TOTAL,
      registrationNo: "H-3206",
      species: SPECIES_FIR,
      stage: GREENUP_STAGE,
      observationDate: OBS_DATE_MAR4,
      isoWeek: isoWeekOf(OBS_DATE_MAR4),
      round: roundOf(OBS_DATE_MAR4),
      issuedAt: "2026-03-05T10:00",
      status: "有效",
      sourceQuarter: "2026 年第一季度季报",
      linkedSummary: "SUMM-0001",
      note: "历史季报采用的原日期；原件后续撤回，交班单快照保留不变",
    },
  ]
}
