<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getPlaylists } from './providers'
import type { ItemPage } from './types'
import { createDiscoveryController } from './controller'
import { discoveryQuery } from './route'
import DiscoveryCover from './DiscoveryCover.vue'
const route = useRoute(),
  router = useRouter(),
  controller = createDiscoveryController<ItemPage>(),
  state = controller.state
function update(values: Record<string, string>) {
  void router.push({ path: '/songList/list', query: { ...route.query, page: '1', ...values } })
}
function load() {
  void controller.run((signal) => {
    const q = discoveryQuery(route.query)
    return getPlaylists(q.source, q.sort, q.page, signal)
  })
}
watch(() => route.fullPath, load, { immediate: true })
onBeforeUnmount(controller.cancel)
</script>
<template>
  <section>
    <div class="page-kicker">DISCOVER YOUR SOUND</div>
    <h1>发现歌单</h1>
    <div class="filters">
      <select
        aria-label="音乐平台"
        :value="route.query.source || 'kw'"
        @change="update({ source: ($event.target as HTMLSelectElement).value })"
      >
        <option value="kw">酷我音乐</option>
        <option value="kg">酷狗音乐</option>
        <option value="tx">QQ 音乐</option>
        <option value="wy">网易云音乐</option>
        <option value="mg">咪咕音乐</option></select
      ><select
        aria-label="歌单排序"
        :value="route.query.sort || 'recommend'"
        @change="update({ sort: ($event.target as HTMLSelectElement).value })"
      >
        <option value="recommend">推荐</option>
        <option value="hot">热门</option>
      </select>
    </div>
    <p v-if="state.loading" role="status">正在加载歌单…</p>
    <p v-else-if="state.error" role="alert">
      {{ state.error }} <button class="button" @click="load">重试</button>
    </p>
    <template v-else-if="state.value"
      ><p v-if="!state.value.items.length">本页暂无可展示的普通歌单，请尝试其他页或平台。</p>
      <div class="cards">
        <RouterLink
          v-for="item in state.value.items"
          :key="item.id"
          class="card"
          :to="{
            path: '/songList/detail',
            query: {
              source: route.query.source || 'kw',
              id: item.id,
              page: '1',
              listPage: String(state.value.page),
              listSort: route.query.sort || 'recommend',
            },
          }"
          ><DiscoveryCover :src="item.artwork" /><strong>{{ item.name }}</strong
          ><small>{{ item.author || '未知创建者' }}</small></RouterLink
        >
      </div>
      <div class="pagination">
        <button
          class="button"
          :disabled="state.value.page <= 1"
          @click="update({ page: String(state.value.page - 1) })"
        >
          上一页</button
        ><span>第 {{ state.value.page }} 页</span
        ><button
          class="button"
          :disabled="!state.value.hasMore"
          @click="update({ page: String(state.value.page + 1) })"
        >
          下一页
        </button>
      </div>
      <p class="muted">仅展示普通歌单；页码按平台原始结果分页。</p></template
    >
  </section>
</template>
<style scoped>
.filters,
.pagination {
  display: flex;
  gap: 16px;
  align-items: center;
  margin: 20px 0;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 22px;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: inherit;
  text-decoration: none;
  min-width: 0;
}
.card strong {
  overflow-wrap: anywhere;
}
.card small {
  opacity: 0.65;
}
.muted {
  font-size: 12px;
}
</style>
