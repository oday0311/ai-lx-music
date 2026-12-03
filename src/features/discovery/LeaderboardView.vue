<script setup lang="ts">
import { watch, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getBoards, getBoard } from './providers'
import { createDiscoveryController } from './controller'
import type { ItemPage, SongPage } from './types'
import { discoveryQuery, discoveryId } from './route'
import DiscoveryTracks from './DiscoveryTracks.vue'
const route = useRoute(),
  router = useRouter(),
  catalog = createDiscoveryController<ItemPage>(),
  songs = createDiscoveryController<SongPage>(),
  state = songs.state,
  boards = catalog.state
function loadBoards() {
  void catalog.run((s) => getBoards(discoveryQuery(route.query).source, s))
}
function loadSongs() {
  if (!route.query.id) {
    songs.cancel()
    return
  }
  void songs.run((s) => {
    const q = discoveryQuery(route.query)
    return getBoard(q.source, discoveryId(route.query), q.page, s)
  })
}
function update(values: Record<string, string>) {
  void router.push({ query: { ...route.query, page: '1', ...values } })
}
watch(
  () => route.query.source,
  () => {
    loadBoards()
  },
  { immediate: true },
)
watch(() => route.fullPath, loadSongs, { immediate: true })
onBeforeUnmount(() => {
  catalog.cancel()
  songs.cancel()
})
</script>
<template>
  <section>
    <div class="page-kicker">DISCOVER YOUR SOUND</div>
    <h1>排行榜</h1>
    <select
      aria-label="音乐平台"
      :value="route.query.source || 'kw'"
      @change="
        router.push({
          path: '/leaderboard',
          query: { source: ($event.target as HTMLSelectElement).value, page: '1' },
        })
      "
    >
      <option value="kw">酷我音乐</option>
      <option value="kg">酷狗音乐</option>
      <option value="tx">QQ 音乐</option>
      <option value="wy">网易云音乐</option>
      <option value="mg">咪咕音乐</option>
    </select>
    <p v-if="boards.loading" role="status">正在加载榜单目录…</p>
    <p v-else-if="boards.error" role="alert">
      {{ boards.error }} <button class="button" @click="loadBoards">重试</button>
    </p>
    <nav v-else-if="boards.value" aria-label="榜单目录">
      <button
        v-for="item in boards.value.items"
        :key="item.id"
        class="button"
        :aria-pressed="route.query.id === item.id"
        @click="update({ id: item.id })"
      >
        {{ item.name }}
      </button>
      <p v-if="!boards.value.items.length">暂无榜单。</p>
    </nav>
    <p v-if="state.loading" role="status">正在加载榜单歌曲…</p>
    <p v-else-if="state.error" role="alert">
      {{ state.error }} <button class="button" @click="loadSongs">重试</button>
    </p>
    <template v-else-if="state.value"
      ><h2>
        {{
          boards.value?.items.find((item) => item.id === route.query.id)?.name || state.value.name
        }}
      </h2>
      <p>{{ state.value.description }}</p>
      <p v-if="!state.value.tracks.length">本页暂无歌曲。</p>
      <DiscoveryTracks v-else :tracks="state.value.tracks" />
      <div class="pagination">
        <button
          class="button"
          :disabled="state.value.page <= 1"
          @click="update({ page: String(state.value.page - 1) })"
        >
          上一页</button
        ><span
          >第 {{ state.value.page }} 页
          <template v-if="state.value.total !== undefined"
            >· 共 {{ state.value.total }} 首</template
          ></span
        ><button
          class="button"
          :disabled="!state.value.hasMore"
          @click="update({ page: String(state.value.page + 1) })"
        >
          下一页
        </button>
      </div></template
    >
    <p v-else-if="!route.query.id && !boards.loading && !boards.error">请选择榜单查看歌曲。</p>
  </section>
</template>
<style scoped>
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 240px;
  overflow: auto;
  margin: 20px 0;
}
nav [aria-pressed='true'] {
  outline: 2px solid currentColor;
}
.pagination {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 20px 0;
}
</style>
