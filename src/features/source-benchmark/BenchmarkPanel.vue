<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { sourceHostApprovals, grantSourceHosts } from '../sources/hostApprovals'
import { native } from '../../platform/desktop'
import { sourceCatalog } from '../sources/catalog'
import {
  benchmark,
  benchmarkError,
  savedReport,
  restoreBenchmark,
  runBenchmark,
  exportBenchmark,
} from './store'
import { safeError, summarize } from './metrics'
import type { RowStatus } from './types'
const selected = ref<string[]>([...sourceCatalog])
const rounds = ref(1)
const sort = ref('score')
const showPrevious = ref(false)
const { state } = benchmark
const report = computed(() => (showPrevious.value ? state.previous : state.report))
const rows = computed(() =>
  [...(report.value?.rows ?? [])].sort((a, b) =>
    sort.value === 'name'
      ? a.name.localeCompare(b.name)
      : sort.value === 'latency'
        ? (summarize(a).medianMs ?? Infinity) - (summarize(b).medianMs ?? Infinity)
        : (summarize(b).score ?? -1) - (summarize(a).score ?? -1),
  ),
)
const progress = computed(() =>
  state.total ? Math.min(100, Math.round((state.completed / state.total) * 100)) : 0,
)
const labels: Record<RowStatus, string> = {
  queued: '等待',
  downloading: '下载中',
  initializing: '初始化',
  testing: '测试中',
  complete: '已完成',
  init_failed: '初始化失败',
  permission: '需要授权',
  failed: '未完成',
  cancelled: '已取消',
}
onMounted(() => {
  void restoreBenchmark()
})
function start() {
  showPrevious.value = false
  void runBenchmark(selected.value, Number(rounds.value))
}
async function approve(host: string) {
  try {
    await grantSourceHosts([host])
  } catch (error) {
    benchmarkError.value = safeError(error)
  }
}
</script>
<template>
  <section class="benchmark-panel" aria-labelledby="benchmark-heading">
    <div class="benchmark-heading">
      <div>
        <span class="benchmark-kicker">SOURCE CHECK</span>
        <h2 id="benchmark-heading">音源测试与排名</h2>
        <p>用同一组歌曲实测，找到当前网络下更好用的音源。</p>
      </div>
      <span class="pill">无需 AI</span>
    </div>
    <p class="benchmark-hint">
      晴天、海阔天空 × 酷我 / 酷狗 · 固定 128k · 每条链接最多读取 64 KiB。测试不更换当前音源。
    </p>
    <details class="benchmark-selection">
      <summary>
        选择音源 <span>{{ selected.length }} / {{ sourceCatalog.length }}</span>
      </summary>
      <div class="button-row">
        <button class="button" :disabled="state.running" @click="selected = [...sourceCatalog]">
          全选</button
        ><button class="button" :disabled="state.running" @click="selected = []">清空</button>
      </div>
      <fieldset :disabled="state.running">
        <legend class="sr-only">参加测试的音源</legend>
        <label v-for="id in sourceCatalog" :key="id"
          ><input v-model="selected" type="checkbox" :value="id" />{{ id }}</label
        >
      </fieldset>
    </details>
    <div class="benchmark-controls">
      <label
        >测试轮数
        <select v-model.number="rounds" :disabled="state.running" aria-label="测试轮数">
          <option v-for="n in 3" :key="n" :value="n">{{ n }} 轮</option>
        </select></label
      ><button
        v-if="!state.running"
        class="button primary"
        data-test="start"
        :disabled="!selected.length || !native || sourceHostApprovals.busy"
        @click="start"
      >
        开始测试 {{ selected.length }} 个音源</button
      ><button v-else class="button" data-test="cancel" @click="benchmark.cancel">取消测试</button>
    </div>
    <p class="benchmark-hint">
      开始后会获取仓库最新脚本，在独立沙箱运行并访问解析服务；请仅选择你信任的音源。需要的域名授权会单独提示。
    </p>
    <p v-if="!native" class="notice">请在桌面 App 中运行测试；网页预览不支持原生音频探测。</p>
    <div v-if="state.running" class="benchmark-progress" role="status" aria-live="polite">
      <div>
        <strong>{{ state.currentSource }}</strong><span>{{ progress }}%</span>
      </div>
      <progress :value="state.completed" :max="state.total" aria-label="音源测试进度"></progress>
      <p>{{ state.phase }}</p>
    </div>
    <p v-if="benchmarkError" role="alert" class="notice error">{{ benchmarkError }}</p>
    <div v-if="state.previous" class="benchmark-history">
      <button class="button" @click="showPrevious = !showPrevious">
        {{ showPrevious ? '返回本次测试' : '查看上次报告' }}</button><span v-if="showPrevious"
        >上次报告，非本次实时结果</span
      >
    </div>
    <template v-if="report">
      <div class="benchmark-toolbar">
        <div>
          <strong>{{
            showPrevious || savedReport
              ? '历史报告'
              : report.status === 'running'
                ? '测试进行中'
                : report.status === 'cancelled'
                  ? '测试已取消'
                  : '测试结果'
          }}</strong>
          <p>{{ new Date(report.startedAt).toLocaleString() }} · {{ report.rounds }} 轮</p>
        </div>
        <div class="button-row">
          <select v-model="sort" aria-label="结果排序">
            <option value="score">按评分</option>
            <option value="latency">按耗时</option>
            <option value="name">按名称</option></select
          ><button
            class="button"
            :disabled="report.status === 'running'"
            @click="exportBenchmark(report, 'json')"
          >
            JSON</button
          ><button
            class="button"
            :disabled="report.status === 'running'"
            @click="exportBenchmark(report, 'md')"
          >
            Markdown
          </button>
        </div>
      </div>
      <div class="benchmark-table-wrap">
        <table class="benchmark-table">
          <thead>
            <tr>
              <th scope="col">音源 / 状态</th>
              <th scope="col">验证通过</th>
              <th scope="col">成功耗时中位数</th>
              <th scope="col">评分</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="row in rows" :key="row.id"
              ><tr>
                <td>
                  <strong>{{ row.name }}</strong><span
                    >{{ row.id }} · {{ labels[row.status] }}</span
                  >
                </td>
                <td>{{ summarize(row).passed }} / {{ row.expected }}</td>
                <td>
                  {{
                    summarize(row).medianMs === null
                      ? '—'
                      : (summarize(row).medianMs! / 1000).toFixed(2) + ' s'
                  }}
                </td>
                <td class="benchmark-score" data-test="score">{{ summarize(row).score ?? '—' }}</td>
              </tr>
              <tr>
                <td colspan="4" class="benchmark-detail">
                  <details>
                    <summary>
                      查看明细<span v-if="row.reason"> · {{ row.reason }}</span>
                    </summary>
                    <p>
                      版本 {{ row.version || '未声明' }} · SHA-256
                      <code>{{ row.hash || '未获取' }}</code>
                    </p>
                    <p v-if="row.requiredHosts.length">待授权域名（本次不评分）：</p>
                    <div v-for="host in row.requiredHosts" :key="host" class="benchmark-host">
                      <code>{{ host }}</code><button
                        class="button"
                        :disabled="
                          state.running ||
                          sourceHostApprovals.busy ||
                          sourceHostApprovals.hosts.includes(host)
                        "
                        @click="approve(host)"
                      >
                        {{
                          sourceHostApprovals.hosts.includes(host)
                            ? '本次会话已允许，请重新测试'
                            : '信任并允许此域名'
                        }}
                      </button>
                    </div>
                    <ul>
                      <li v-for="item in row.cases" :key="`${item.sampleId}:${item.round}`">
                        第 {{ item.round }} 轮 · {{ item.platform === 'kw' ? '酷我' : '酷狗' }} ·
                        {{ item.name }} ·
                        {{
                          item.outcome === 'verified'
                            ? '通过'
                            : item.outcome === 'unsupported'
                              ? '不支持'
                              : '失败'
                        }}
                        · {{ (item.elapsedMs / 1000).toFixed(2) }} s
                        <p>{{ item.reason }}</p>
                      </li>
                    </ul>
                    <p v-if="!row.cases.length">尚无歌曲测试结果。</p>
                  </details>
                </td>
              </tr></template
            >
          </tbody>
        </table>
      </div>
    </template>
    <div v-else class="benchmark-empty">还没有测试报告。选择音源后开始，结果会自动保存在本机。</div>
    <details class="benchmark-method">
      <summary>评分方法与结果范围</summary>
      <p>
        评分 = 100 × 验证成功率 × (1 − 0.03 × min(成功耗时中位数秒,
        10))。仅完成全部样本的音源评分；初始化、授权或取消导致未完成时显示「—」，不支持的样本计入失败。
      </p>
      <p>
        通过表示 HTTP
        状态、音频文件头与已知长度符合检查。服务器未提供完整长度时无法排除试听；不检查整首播放、歌曲匹配或真实音质。排名会随网络、歌曲和服务状态变化。
      </p>
    </details>
  </section>
</template>
<style scoped>
.benchmark-panel {
  margin: 24px 0;
  padding: 26px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
}
.benchmark-heading,
.benchmark-controls,
.benchmark-toolbar,
.benchmark-progress > div,
.benchmark-host,
.benchmark-history {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}
.benchmark-kicker {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: var(--accent);
}
.benchmark-heading h2 {
  margin: 6px 0;
  font-size: 22px;
}
.benchmark-panel p {
  font-size: 12px;
  line-height: 1.7;
  color: var(--muted);
  margin: 6px 0;
}
.benchmark-panel .error {
  color: #d94d64;
}
.benchmark-selection {
  margin: 18px 0;
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px 14px;
}
.benchmark-panel summary {
  cursor: pointer;
  font-size: 12px;
}
.benchmark-selection summary span {
  float: right;
  color: var(--muted);
}
.benchmark-selection .button-row {
  margin-top: 12px;
}
.benchmark-selection fieldset {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(122px, 1fr));
  gap: 12px;
  border: 0;
  padding: 16px 0 4px;
}
.benchmark-selection label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.benchmark-selection input {
  accent-color: var(--accent);
}
.benchmark-controls {
  justify-content: flex-start;
  margin: 14px 0;
}
.benchmark-controls label {
  font-size: 12px;
}
.benchmark-controls select {
  margin-left: 8px;
}
.benchmark-progress {
  padding: 16px;
  background: var(--bg);
  border-radius: 12px;
  margin: 16px 0;
}
.benchmark-progress progress {
  width: 100%;
  height: 7px;
  accent-color: var(--accent);
}
.benchmark-progress strong,
.benchmark-progress span {
  font-size: 12px;
}
.benchmark-toolbar {
  margin: 22px 0 12px;
}
.benchmark-toolbar strong {
  font-size: 14px;
}
.benchmark-table-wrap {
  overflow-x: auto;
}
.benchmark-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.benchmark-table th {
  text-align: left;
  color: var(--muted);
  font-size: 10px;
  font-weight: 500;
  padding: 12px 8px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
.benchmark-table td {
  padding: 14px 8px 4px;
}
.benchmark-table td:first-child {
  min-width: 170px;
}
.benchmark-table td span {
  display: block;
  color: var(--muted);
  font-size: 10px;
  margin-top: 4px;
}
.benchmark-table .benchmark-score {
  font-size: 21px;
  font-weight: 650;
  color: var(--accent);
}
.benchmark-table .benchmark-detail {
  padding: 4px 8px 14px;
  border-bottom: 1px solid var(--line);
}
.benchmark-detail summary {
  color: var(--muted);
  font-size: 11px;
}
.benchmark-detail summary span {
  display: inline;
}
.benchmark-detail code {
  font-size: 10px;
  overflow-wrap: anywhere;
}
.benchmark-detail ul {
  padding-left: 18px;
}
.benchmark-detail li {
  margin: 12px 0;
}
.benchmark-host {
  justify-content: flex-start;
  margin: 12px 0;
}
.benchmark-host .button {
  font-size: 10px;
}
.benchmark-empty {
  text-align: center;
  padding: 32px 10px;
  color: var(--muted);
  font-size: 12px;
}
.benchmark-method {
  margin-top: 18px;
  color: var(--muted);
}
.benchmark-history {
  justify-content: flex-start;
  font-size: 12px;
  margin: 12px 0;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
@media (max-width: 700px) {
  .benchmark-panel {
    padding: 16px;
  }
  .benchmark-toolbar .button-row {
    flex-wrap: wrap;
  }
}
</style>
