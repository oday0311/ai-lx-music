<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  library,
  selectedPlaylist,
  createPlaylist,
  renamePlaylist,
  deletePlaylist,
  addTracks,
  removeTrack,
  replaceLibrary,
} from './store'
import { importLocalTracks, importBackup, exportBackup } from '../../platform/desktop'
import { errorMessage } from '../../domain/music'
import { playTracks, currentTrack } from '../player/store'
import Icon from '../../components/Icon.vue'
import TrackTable from '../../components/TrackTable.vue'
import StatePanel from '../../components/StatePanel.vue'
const route = useRoute()
const form = ref<'create' | 'rename' | 'delete' | 'restore' | null>(null)
const name = ref('')
const busy = ref(false)
const message = ref('')
watch(
  () => route.query.create,
  (value) => {
    if (value === '1') {
      form.value = 'create'
      name.value = ''
    }
  },
  { immediate: true },
)
watch(
  () => route.query.id,
  (id) => {
    if (typeof id === 'string') library.selectedId = id
  },
  { immediate: true },
)
function openForm(mode: 'create' | 'rename') {
  form.value = mode
  name.value = mode === 'rename' ? selectedPlaylist.value?.name || '' : ''
}
async function perform(action: () => Promise<unknown>) {
  busy.value = true
  message.value = ''
  try {
    await action()
  } catch (e) {
    message.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
async function submit() {
  await perform(async () => {
    if (form.value === 'create') await createPlaylist(name.value)
    if (form.value === 'rename' && selectedPlaylist.value)
      await renamePlaylist(selectedPlaylist.value.id, name.value)
    if (form.value === 'delete' && selectedPlaylist.value)
      await deletePlaylist(selectedPlaylist.value.id)
    if (form.value === 'restore') {
      const data = await importBackup()
      if (data) await replaceLibrary(data)
    }
    form.value = null
    name.value = ''
  })
}
async function importFiles() {
  await perform(async () => {
    if (!selectedPlaylist.value) await createPlaylist('本地音乐')
    const tracks = await importLocalTracks()
    if (tracks.length) await addTracks(selectedPlaylist.value!.id, tracks)
  })
}
</script>
<template>
  <section>
    <div class="page-kicker">YOUR COLLECTION</div>
    <div class="page-heading">
      <div>
        <h1>我的音乐</h1>
        <p>喜欢的声音，值得好好收藏。</p>
      </div>
      <button class="button" @click="openForm('create')">
        <Icon name="plus" :size="17" />新建歌单
      </button>
    </div>
    <div class="collection-card">
      <div class="collection-art">
        <Icon name="heart" :size="62" /><span>FAVORITES / 音乐收藏</span>
      </div>
      <div class="collection-info">
        <span class="pill">我的歌单</span>
        <h2>{{ selectedPlaylist?.name || '创建你的第一张歌单' }}</h2>
        <p>{{ selectedPlaylist?.tracks.length || 0 }} 首音乐 <span>·</span> 为每一刻，留一段旋律</p>
        <div class="button-row">
          <button
            class="button primary"
            :disabled="!selectedPlaylist?.tracks.length"
            @click="playTracks(selectedPlaylist!.tracks)"
          >
            <Icon name="play" :size="16" />播放全部</button
          ><button class="button" :disabled="busy" @click="importFiles">
            <Icon name="folder" :size="17" />导入音乐
          </button>
        </div>
      </div>
    </div>
    <div class="section-heading">
      <div class="tabs">
        <button class="selected">
          歌曲 <span>{{ selectedPlaylist?.tracks.length || 0 }}</span>
        </button>
      </div>
      <div class="button-row compact">
        <button class="text-button" :disabled="!selectedPlaylist" @click="openForm('rename')">
          重命名</button
        ><button class="text-button" @click="perform(() => exportBackup(library.data))">
          导出备份</button
        ><button class="text-button" @click="form = 'restore'">导入备份</button
        ><button
          class="icon-button"
          aria-label="删除歌单"
          :disabled="!selectedPlaylist"
          @click="form = 'delete'"
        >
          <Icon name="trash" :size="17" />
        </button>
      </div>
    </div>
    <p v-if="message" class="notice error" role="alert">{{ message }}</p>
    <TrackTable
      v-if="selectedPlaylist?.tracks.length"
      :tracks="selectedPlaylist.tracks"
      :active-id="currentTrack()?.id"
      removable
      @play="
        (t) =>
          playTracks(
            selectedPlaylist!.tracks,
            selectedPlaylist!.tracks.findIndex((x) => x.id === t.id),
          )
      "
      @remove="(t) => perform(() => removeTrack(selectedPlaylist!.id, t.id))"
    /><StatePanel
      v-else
      title="把喜欢的音乐，放进这里"
      description="导入本地歌曲，或在搜索中发现下一首心动。"
      icon="music"
      ><button class="text-button accent" @click="importFiles">导入本地音乐 ↗</button></StatePanel
    >
    <div v-if="form" class="modal-backdrop" @click.self="form = null">
      <form class="modal" @submit.prevent="submit">
        <h2>
          {{
            {
              create: '新建歌单',
              rename: '重命名歌单',
              delete: '删除歌单？',
              restore: '导入歌单备份？',
            }[form]
          }}
        </h2>
        <p v-if="form === 'delete'">
          将删除“{{ selectedPlaylist?.name }}”及其中的列表记录，本地音频文件不受影响。
        </p>
        <p v-else-if="form === 'restore'">
          选择的 JSON 备份将替换当前全部歌单。建议先导出现有备份。
        </p>
        <input
          v-else
          v-model="name"
          maxlength="100"
          placeholder="给歌单起个名字"
          autofocus
          required
        />
        <div class="button-row modal-actions">
          <button type="button" class="button" @click="form = null">取消</button
          ><button class="button primary" :disabled="busy">{{ busy ? '处理中…' : '确认' }}</button>
        </div>
      </form>
    </div>
  </section>
</template>
