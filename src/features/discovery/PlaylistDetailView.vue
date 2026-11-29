<script setup lang="ts">
import { watch, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getPlaylist } from './providers'
import { createDiscoveryController } from './controller'
import type { SongPage } from './types'
import { discoveryQuery, discoveryId } from './route'
import DiscoveryTracks from './DiscoveryTracks.vue'
import DiscoveryCover from './DiscoveryCover.vue'
const route = useRoute(),
  router = useRouter(),
  controller = createDiscoveryController<SongPage>(),
  state = controller.state
function load() {
  void controller.run((s) => {
    const q = discoveryQuery(route.query)
    return getPlaylist(q.source, discoveryId(route.query), q.page, s)
  })
}
function page(p: number) {
  void router.push({ query: { ...route.query, page: String(p) } })
}
watch(() => route.fullPath, load, { immediate: true })
onBeforeUnmount(controller.cancel)
</script>
<template>
  <section>
    <RouterLink
      :to="{
        path: '/songList/list',
        query: {
          source: route.query.source || 'kw',
          page: route.query.listPage || '1',
          sort: route.query.listSort || 'recommend',
        },
      }"
      >← 返回发现歌单</RouterLink
    >
    <h1>歌单详情</h1>
    <p v-if="state.loading" role="status">正在加载歌曲…</p>
    <p v-else-if="state.error" role="alert">
      {{ state.error }} <button class="button" @click="load">重试</button>
    </p>
    <template v-else-if="state.value"
      ><header>
        <div class="artwork"><DiscoveryCover :src="state.value.artwork" /></div>
        <div>
          <h2>{{ state.value.name }}</h2>
          <p>{{ state.value.author || '未知创建者' }}</p>
          <p class="description">{{ state.value.description }}</p>
        </div>
      </header>
      <p v-if="!state.value.tracks.length">本页暂无歌曲。</p>
      <DiscoveryTracks v-else :tracks="state.value.tracks" />
      <div class="pagination">
        <button
          class="button"
          :disabled="state.value.page <= 1"
          @click="page(state.value.page - 1)"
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
          @click="page(state.value.page + 1)"
        >
          下一页
        </button>
      </div></template
    >
  </section>
</template>
<style scoped>
header {
  display: flex;
  gap: 24px;
  margin: 20px 0;
  align-items: flex-start;
}
.artwork {
  width: 130px;
  flex-shrink: 0;
}
.description {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 180px;
  overflow: auto;
}
.pagination {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 20px 0;
}
@media (max-width: 600px) {
  header {
    flex-direction: column;
  }
}
</style>
