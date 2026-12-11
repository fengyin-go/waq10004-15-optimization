/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
  /** 正式操作产生的凭证编号（如物候交班单回执），没有则为空。 */
  receiptNo?: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}

/** 物候交班单：签发后内容不可变，更正只留痕不改写历史观察日期。 */
export type HandoverReceipt = {
  id: number
  /** 回执编号，正式操作结果与历史季报都凭它查询。 */
  receiptNo: string
  module: string
  /** 来源物候记录 id。 */
  recordId: number
  /** 来源记录的登记编号（签发时快照，后续记录变更不影响回执）。 */
  registrationNo: string
  species: string
  stage: string
  /** 野外观察日期（快照），交班单一律以观察日期为准。 */
  observationDate: string
  /** 观察所属 ISO 周，按观察日期计算，登记时间不改变它。 */
  isoWeek: string
  /** 本轮轮次，按观察年度划分。 */
  round: string
  issuedAt: string
  status: '有效' | '已更正'
  /** 已被历史季报采用时填写季报名称；本轮新签发为空字符串。 */
  sourceQuarter: string
  /** 关联的年度汇总登记编号。 */
  linkedSummary: string
  note: string
  correctedAt?: string
  correctionReason?: string
}
