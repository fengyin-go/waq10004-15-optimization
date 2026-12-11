<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
        <button v-if="isPhenology" class="btn" data-testid="open-handover" type="button" @click="toggleHandover">
          物候交班单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
      <span v-if="isPhenology" class="legend-item legend-backfill">补登：{{ backfillCount }}</span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input
          v-model="filters[field]"
          :data-testid="`filter-${field}`"
          :type="field.endsWith('日期') ? 'date' : 'text'"
          :placeholder="`按${field}检索`"
        />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in pagedRows"
          :key="String(row.id)"
          :data-testid="`row-${row.id}`"
          :data-status="String(row.status)"
          :class="{ 'row-backfill': isPhenology && row['登记类型'] === '补登', 'row-withdrawn': row.status === '已撤回' }"
        >
          <td v-for="column in meta.fields" :key="column">
            <template v-if="isPhenology && column === '登记类型' && row[column] === '补登'">
              <span class="backfill-badge" data-testid="backfill-badge">补登</span>
            </template>
            <template v-else>{{ row[column] === '' || row[column] === undefined ? '—' : row[column] }}</template>
          </td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in availableActions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!pagedRows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <nav v-if="pageCount > 1" class="pager" data-testid="pager" aria-label="分页">
      <button class="btn" type="button" :disabled="page === 1" @click="goPage(page - 1)">上一页</button>
      <span class="pager-info">第 {{ page }} / {{ pageCount }} 页（每页 {{ pageSize }} 条，共 {{ total }} 条）</span>
      <button class="btn" type="button" :disabled="page === pageCount" @click="goPage(page + 1)">下一页</button>
    </nav>
    <p v-else class="pager-info pager-single">共 {{ total }} 条{{ meta.name }}记录</p>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in createFormFields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input
            v-if="field !== '登记类型'"
            v-model="createValues[field]"
            :data-testid="`create-${field}`"
            :type="createInputType(field)"
            :required="meta.fields.slice(0, 3).includes(field)"
          />
          <select v-else v-model="createValues[field]" :data-testid="`create-${field}`">
            <option value="">自动判定</option>
            <option value="现场登记">现场登记</option>
            <option value="补登">补登</option>
          </select>
        </label>
        <p v-if="isPhenology" class="form-hint">
          观察周按野外观察日期（记录日期）自动计算；登记时间晚于观察日期将判为补登，不改变观察所属周。
        </p>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="isPhenology && showHandover" class="handover-panel" data-testid="handover-panel">
      <header class="handover-head">
        <h3>物候交班单</h3>
        <form class="filter-bar handover-filter" @submit.prevent="reloadHandovers">
          <label class="filter-item">
            <span>回执编号</span>
            <input v-model="handoverFilters.receiptNo" data-testid="handover-filter-receipt" placeholder="按回执编号查询" />
          </label>
          <label class="filter-item">
            <span>物种名称</span>
            <input v-model="handoverFilters.species" data-testid="handover-filter-species" placeholder="按物种查询" />
          </label>
          <label class="filter-item">
            <span>观察日期</span>
            <input v-model="handoverFilters.observationDate" data-testid="handover-filter-date" type="date" />
          </label>
          <button class="btn" type="submit">查询交班单</button>
        </form>
      </header>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>回执编号</th><th>登记编号</th><th>物种名称</th><th>物候阶段</th>
            <th>野外观察日期</th><th>观察周</th><th>轮次</th><th>状态</th>
            <th>历史季报来源</th><th>更正留痕</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="receipt in handoverRows" :key="receipt.receiptNo" :data-testid="`handover-${receipt.receiptNo}`">
            <td>{{ receipt.receiptNo }}</td>
            <td>{{ receipt.registrationNo }}</td>
            <td>{{ receipt.species }}</td>
            <td>{{ receipt.stage }}</td>
            <td>{{ receipt.observationDate }}</td>
            <td>{{ receipt.isoWeek }}</td>
            <td>{{ receipt.round }}</td>
            <td>{{ receipt.status }}</td>
            <td>{{ receipt.sourceQuarter || '—' }}</td>
            <td>{{ receipt.correctionReason || '—' }}</td>
            <td>
              <button
                v-if="receipt.status === '有效'"
                class="link"
                type="button"
                :data-testid="`correct-${receipt.receiptNo}`"
                @click="correctHandover(receipt)"
              >
                标记更正
              </button>
              <span v-else>已留痕</span>
            </td>
          </tr>
          <tr v-if="!handoverRows.length">
            <td colspan="11" class="empty-state">暂无符合条件的物候交班单</td>
          </tr>
        </tbody>
      </table></div>
      <p class="form-hint">
        交班单为签发时快照，更正只留痕、不改写历史观察日期；旧季报按自己的原回执查询，本地缓存的旧周回执与当前提报分行列示。
      </p>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="infoMessage" class="info-text" data-testid="info-message">{{ infoMessage }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import {
  HANDOVER_ACTION,
  correctPhenologyHandover,
  createPhenologyEntry,
  listPhenologyHandovers,
  runPhenologyAction,
} from '@/api/phenology-service'
import type { EntryRow, HandoverReceipt } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const isPhenology = props.moduleKey === 'phenology'
// 冷开 3200 条时分页窗口只渲染 100 行，保证 1280×800 下首屏可按日期查找且数据行不超过 115 条。
const pageSize = 100

const allMatchedRows = ref<EntryRow[]>([])
const total = ref(0)
const page = ref(1)
const errorMessage = ref('')
const infoMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const showHandover = ref(false)
const handoverRows = ref<HandoverReceipt[]>([])
const handoverFilters = ref<Record<string, string>>({ receiptNo: '', species: '', observationDate: '' })

// 观察周由系统按观察日期计算，登记编号自动生成，不放进录入表单。
const createFormFields = computed(() =>
  meta.fields.filter((field) => field !== '观察周' && field !== '交班单回执'),
)
const availableActions = computed(() =>
  isPhenology ? meta.actions : meta.actions.filter((action) => action !== HANDOVER_ACTION),
)

const pagedRows = computed(() => {
  const start = (page.value - 1) * pageSize
  return allMatchedRows.value.slice(start, start + pageSize)
})
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const backfillCount = computed(
  () => allMatchedRows.value.filter((row) => row['登记类型'] === '补登').length,
)
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: allMatchedRows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: allMatchedRows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: allMatchedRows.value.filter((row) => String(row.status) === status).length,
  })),
)

function createInputType(field: string): string {
  if (field.endsWith('日期')) return 'date'
  if (field === '登记时间') return 'datetime-local'
  return 'text'
}

function goPage(target: number) {
  page.value = Math.min(Math.max(1, target), pageCount.value)
}

function resetFilters() {
  filters.value = {}
  page.value = 1
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(
    createFormFields.value.map((field) => [field, '']),
  )
  errorMessage.value = ''
  infoMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = isPhenology
      ? createPhenologyEntry(createValues.value)
      : createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    infoMessage.value = result.message
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  infoMessage.value = ''
  try {
    const result = isPhenology
      ? runPhenologyAction(Number(row.id), action)
      : await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    infoMessage.value = result.message
    await reload()
    if (isPhenology && showHandover.value) reloadHandovers()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

function correctHandover(receipt: HandoverReceipt) {
  errorMessage.value = ''
  infoMessage.value = ''
  const reason = window.prompt(`请填写交班单 ${receipt.receiptNo} 的更正原因（原观察日期将留档）`)
  if (reason === null) return
  const result = correctPhenologyHandover(receipt.receiptNo, reason)
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  infoMessage.value = result.message
  reloadHandovers()
}

function reloadHandovers() {
  const activeFilters = Object.fromEntries(
    Object.entries(handoverFilters.value).filter(([, value]) => value.trim() !== ''),
  )
  handoverRows.value = listPhenologyHandovers(activeFilters)
}

function toggleHandover() {
  showHandover.value = !showHandover.value
  if (showHandover.value) reloadHandovers()
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    // 一次取全量匹配结果用于统计，渲染只取当前页窗口，避免 3200 行同时进 DOM。
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    allMatchedRows.value = payload.items
    total.value = payload.total
    if (page.value > pageCount.value) page.value = pageCount.value
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(() => {
  void reload()
  if (isPhenology) reloadHandovers()
})
</script>
