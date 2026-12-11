import { SEED_ROWS } from './seed'
import { buildHandoverSeed } from './phenology-seed'
import type { EntryRow, HandoverReceipt } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
// v2：物候表扩到 3200 条并引入观察周/补登字段，旧缓存结构不兼容，换 key 冷开。
const STORAGE_KEY = 'eco-monitor:entries:v2'
const HANDOVER_STORAGE_KEY = 'eco-monitor:phenology-handover:v1'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function hasStorage(): boolean {
  return typeof window !== 'undefined' && Boolean(window.localStorage)
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (!hasStorage()) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

// 无浏览器环境（单测）下以内存缓存作为兜底，重置与写入都经 cache 生效。
let cache: Record<string, EntryRow[]> | null = null

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (hasStorage()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  // 强制重读，避免内存缓存里残留重置前的数据。
  cache = null
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

function readHandoverStorage(): HandoverReceipt[] {
  const fallback = buildHandoverSeed()
  if (!hasStorage()) {
    return fallback
  }
  const raw = window.localStorage.getItem(HANDOVER_STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    return JSON.parse(raw) as HandoverReceipt[]
  } catch {
    window.localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let handoverCache: HandoverReceipt[] | null = null

export function listHandovers(): HandoverReceipt[] {
  if (handoverCache === null) {
    handoverCache = readHandoverStorage()
  }
  return handoverCache
}

export function saveHandovers(receipts: HandoverReceipt[]): void {
  handoverCache = receipts
  if (hasStorage()) {
    window.localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(receipts))
  }
}

export function resetHandovers(): HandoverReceipt[] {
  const receipts = buildHandoverSeed()
  handoverCache = null
  saveHandovers(receipts)
  return receipts
}

export function handoverStorageKey(): string {
  return HANDOVER_STORAGE_KEY
}
