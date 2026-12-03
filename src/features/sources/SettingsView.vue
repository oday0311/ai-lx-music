<script setup lang="ts">
import { library, mutateLibrary } from '../library/store'
import { setLocalLyrics } from '../player/store'
import { importLyric, importScript, downloadSourceScript } from '../../platform/desktop'
import { errorMessage } from '../../domain/music'
import {
  sources,
  sourceMetadata,
  activateSource,
  deactivateSource,
  replaceSource,
  approveHost,
  approveHosts,
} from './store'
import { computed, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { sourceCatalog } from './catalog'
import BenchmarkPanel from '../source-benchmark/BenchmarkPanel.vue'
import DesktopSettingsPanel from '../desktop/DesktopSettingsPanel.vue'
import { benchmark } from '../source-benchmark/store'
import { sourceHostApprovals } from './hostApprovals'
const pendingHosts = computed(() =>
  [
    ...new Set([
      ...sources.pendingHosts,
      ...[benchmark.state.report, benchmark.state.previous].flatMap(
        (report) => report?.rows.flatMap((row) => row.requiredHosts) ?? [],
      ),
    ]),
  ].filter((host) => !sourceHostApprovals.hosts.includes(host)),
)
const error = ref('')
const repositorySource = ref('qingliang')
const downloading = ref(false)
const pendingUrl = ref('')
const pendingHash = ref('')
const catalog = sourceCatalog

async function fetchLatest() {
  downloading.value = true
  error.value = ''
  try {
    const result = await downloadSourceScript(repositorySource.value)
    pendingScript.value = result.script
    pendingUrl.value = result.url
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(result.script))
    pendingHash.value = Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    downloading.value = false
  }
}
const confirmRemove = ref(false)
const pendingScript = ref<string | null>(null)
const metadata = computed(sourceMetadata)
const qualities = computed(() =>
  Array.from(
    new Set(Object.values(sources.manifest?.sources ?? {}).flatMap((s) => s?.qualitys ?? [])),
  ),
)
function cancelScript() {
  pendingScript.value = null
  confirmRemove.value = false
}
async function theme() {
  try {
    await mutateLibrary((d) => {
      d.settings.theme = d.settings.theme === 'light' ? 'dark' : 'light'
    })
  } catch (e) {
    error.value = errorMessage(e)
  }
}
async function lyric() {
  try {
    const text = await importLyric()
    if (text !== null) setLocalLyrics(text)
  } catch (e) {
    error.value = errorMessage(e)
  }
}
async function chooseScript() {
  try {
    pendingUrl.value = ''
    pendingHash.value = ''
    pendingScript.value = await importScript()
  } catch (e) {
    error.value = errorMessage(e)
  }
}
async function acceptScript() {
  try {
    await replaceSource(pendingScript.value!)
    pendingScript.value = null
  } catch (e) {
    error.value = errorMessage(e)
  }
}
async function removeScript() {
  try {
    await replaceSource('')
    confirmRemove.value = false
  } catch (e) {
    error.value = errorMessage(e)
  }
}
</script>
<template>
  <section>
    <div class="page-kicker">MAKE IT YOURS</div>
    <div class="page-heading">
      <div>
        <h1>设置</h1>
        <p>让每一次聆听，更合你意。</p>
      </div>
    </div>
    <div class="settings-card">
      <div>
        <h3>外观主题</h3>
        <p>浅色清爽，深色沉静。</p>
      </div>
      <button class="button" @click="theme">
        {{ library.data.settings.theme === 'light' ? '切换深色' : '切换浅色' }}
      </button>
    </div>
    <DesktopSettingsPanel />
    <div class="settings-card">
      <div>
        <h3>从音源仓库获取最新脚本</h3>
        <p>pdone/lx-music-source · 每次点击获取 main 分支的 latest.js。</p>
      </div>
      <div class="button-row">
        <select v-model="repositorySource" aria-label="仓库音源">
          <option v-for="item in catalog" :key="item" :value="item">{{ item }}</option></select
        ><button
          class="button"
          :disabled="downloading || sourceHostApprovals.busy"
          @click="fetchLatest"
        >
          {{ downloading ? '获取中…' : '获取最新' }}
        </button>
      </div>
    </div>
    <div class="settings-card">
      <div>
        <h3>
          自定义音源 <span class="pill">{{ sources.active ? '已激活' : '未激活' }}</span>
        </h3>
        <p v-if="sources.script">
          {{ metadata.name || '自定义脚本' }} {{ metadata.version }}<br />{{
            metadata.description || '由用户提供的音频链接解析脚本'
          }}
        </p>
        <p v-else>导入兼容的 LX 脚本，为在线音乐提供音频链接。<br />脚本每次启动均需手动激活。</p>
      </div>
      <div class="button-row">
        <button
          class="button"
          :disabled="sources.busy || sourceHostApprovals.busy"
          @click="chooseScript"
        >
          <Icon name="folder" :size="16" />导入脚本</button
        ><button
          v-if="sources.script"
          class="button primary"
          :disabled="sources.busy || sourceHostApprovals.busy"
          @click="sources.active ? deactivateSource() : activateSource()"
        >
          {{ sources.busy ? '初始化中…' : sources.active ? '停用' : '激活' }}</button
        ><button
          v-if="sources.script"
          class="icon-button"
          title="移除脚本"
          :disabled="sourceHostApprovals.busy"
          @click="confirmRemove = true"
        >
          <Icon name="trash" :size="17" />
        </button>
      </div>
    </div>
    <div v-if="sources.active" class="settings-card">
      <div>
        <h3>在线音质</h3>
        <p>可用音质由音源声明，部分平台可能不支持所选音质。</p>
      </div>
      <select v-model="sources.quality" aria-label="在线音质">
        <option v-for="q in qualities" :key="q" :value="q">{{ q }}</option>
      </select>
    </div>
    <div class="settings-card">
      <div>
        <h3>本地歌词</h3>
        <p>为当前播放的音乐载入 LRC 时间轴。</p>
      </div>
      <button class="button" @click="lyric">导入 LRC</button>
    </div>
    <p v-if="sources.error || error" class="notice error" role="alert">
      {{ sources.error || error }}
    </p>
    <div class="settings-card">
      <div>
        <h3>待授权音源域名</h3>
        <p>仅本次会话有效；仅允许下列域名，后续新域名仍需确认。其他内网地址仍被拦截。</p>
        <p v-if="!pendingHosts.length">暂无待授权域名。</p>
        <ul v-else>
          <li v-for="host in pendingHosts" :key="host">
            <code>{{ host }}</code>
          </li>
        </ul>
      </div>
      <button
        class="button primary"
        data-test="approve-all-hosts"
        :disabled="!pendingHosts.length || sourceHostApprovals.busy || sources.busy"
        @click="approveHosts([...pendingHosts])"
      >
        一键同意全部待授权域名（{{ pendingHosts.length }}）
      </button>
    </div>
    <div v-for="host in sources.pendingHosts" :key="host" class="settings-card">
      <div>
        <h3>音源请求访问 {{ host }}</h3>
        <p>
          此域名被本机代理解析为
          Fake-IP。确认信任该域名后，可允许当前脚本在本次会话访问；其他内网地址仍被拦截。
        </p>
      </div>
      <button
        class="button"
        :disabled="sourceHostApprovals.busy || sources.busy"
        @click="approveHost(host)"
      >
        允许并重新激活
      </button>
    </div>
    <BenchmarkPanel />
    <div class="notice">
      此版本支持基础 LX 事件、HTTP 请求、Buffer、MD5、AES-CBC/ECB、1024 位 RSA_NO_PADDING、 受限
      multipart 和 zlib。音源更新提示尚未兼容。
    </div>
    <div v-if="pendingScript !== null || confirmRemove" class="modal-backdrop">
      <div class="modal">
        <h2>{{ confirmRemove ? '移除音源？' : '导入自定义音源' }}</h2>
        <p>
          {{
            confirmRemove
              ? '将移除当前保存的脚本并停用音源。'
              : '请确认脚本来源可信。脚本激活后可以通过受控网络访问公开网站；不会获得文件系统和系统命令权限。导入会替换当前脚本。'
          }}
        </p>
        <p v-if="pendingUrl" class="script-origin">
          来源：{{ pendingUrl }}<br />SHA-256：{{ pendingHash }}
        </p>
        <pre v-if="pendingScript" class="script-preview">{{ pendingScript.slice(0, 500) }}</pre>
        <div class="button-row modal-actions">
          <button class="button" @click="cancelScript">取消</button
          ><button
            class="button primary"
            :disabled="sourceHostApprovals.busy"
            @click="confirmRemove ? removeScript() : acceptScript()"
          >
            确认
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
