<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { providers, searchMusic } from './providers'
import { createSearchController } from './store'
import { type SearchPage, type SourceId, type Track, errorMessage } from '../../domain/music'
import { library, addTracks, selectedPlaylist, createPlaylist } from '../library/store'
import { playTracks, currentTrack } from '../player/store'
import { resolveDownloadUrl } from '../sources/store'
import { downloadTrack } from '../downloads/store'
import TrackTable from '../../components/TrackTable.vue'
import StatePanel from '../../components/StatePanel.vue'
import Icon from '../../components/Icon.vue'
const query = ref('')
const source = ref<SourceId>('kw')
const page = ref(1)
const added = ref('')
const searched = ref(false)
const controller = createSearchController<SearchPage>()
const state = controller.state
async function search(p = 1) {
  if (!query.value.trim()) return
  page.value = p
  searched.value = true
  await controller.run((signal) => searchMusic(source.value, query.value.trim(), p, signal))
}
async function add(track: Track) {
  try {
    if (!selectedPlaylist.value) await createPlaylist('我喜欢的音乐')
    await addTracks(selectedPlaylist.value!.id, [track])
    added.value = `已加入「${selectedPlaylist.value!.name}」`
  } catch (e) {
    added.value = errorMessage(e)
  }
}
async function download(track: Track) {
  try {
    await downloadTrack(track, await resolveDownloadUrl(track))
  } catch (e) {
    added.value = errorMessage(e)
  }
}
onBeforeUnmount(() => controller.cancel())
</script>
<template>
  <section>
    <div class="page-kicker">DISCOVER YOUR SOUND</div>
    <div class="page-heading">
      <div>
        <h1>搜索音乐</h1>
        <p>总有一首歌，刚好懂你。</p>
      </div>
    </div>
    <form class="search-box" @submit.prevent="search()">
      <select v-model="source" aria-label="音乐平台">
        <option v-for="p in providers" :key="p.id" :value="p.id">{{ p.name }}</option></select
      ><input
        v-model="query"
        placeholder="搜索歌曲、艺术家…"
        maxlength="200"
        aria-label="搜索歌曲"
      /><button class="button primary" :disabled="!query.trim()">
        <Icon name="search" :size="17" />搜索
      </button>
    </form>
    <p v-if="added" class="notice" role="status">{{ added }}</p>
    <p v-if="state.error" class="notice error" role="alert">
      {{ state.error }} <button class="text-button" @click="search(page)">重试</button>
    </p>
    <StatePanel
      v-if="state.loading"
      title="正在寻找好音乐…"
      description="正在连接音乐平台"
      icon="search"
    /><template v-else-if="state.value?.tracks.length"
      ><div class="section-heading">
        <div class="tabs">
          <button class="selected">
            单曲 <span>{{ state.value.total }}</span>
          </button>
        </div>
        <select v-model="library.selectedId" aria-label="收藏目标歌单">
          <option v-for="p in library.data.playlists" :value="p.id">{{ p.name }}</option>
        </select>
      </div>
      <TrackTable
        :tracks="state.value.tracks"
        :active-id="currentTrack()?.id"
        @play="
          (t) =>
            playTracks(
              state.value!.tracks,
              state.value!.tracks.findIndex((x) => x.id === t.id),
            )
        "
        @add="add"
        :downloadable="true"
        @download="download"
      />
      <div class="search-footer">
        <span>第 {{ page }} 页 · {{ state.value.total }} 首结果</span>
        <div class="button-row">
          <button class="button" :disabled="page <= 1" @click="search(page - 1)">上一页</button
          ><button
            class="button"
            :disabled="page * 30 >= state.value.total"
            @click="search(page + 1)"
          >
            下一页
          </button>
        </div>
      </div></template
    ><StatePanel
      v-else
      :title="searched ? '没有找到相关音乐' : '下一首心动，从这里开始'"
      :description="
        searched ? '试试其他关键词或音乐平台。' : '搜索喜欢的歌曲和艺术家，收藏属于你的声音。'
      "
      icon="search"
    />
    <p class="muted" style="font-size: 10px; margin-top: 24px">
      在线音频播放需要在设置中激活兼容的自定义源。
    </p>
  </section>
</template>
