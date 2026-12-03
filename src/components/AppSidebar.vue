<script setup lang="ts">
import Icon from './Icon.vue'
import appIcon from '../assets/app-icon.svg'
import { library } from '../features/library/store'
const nav = [
  ['/search', 'search', '搜索音乐'],
  ['/songList/list', 'list', '发现歌单'],
  ['/leaderboard', 'chart', '排行榜'],
  ['/list', 'heart', '我的音乐'],
  ['/download', 'download', '下载管理'],
]
</script>
<template>
  <aside class="sidebar">
    <div class="brand">
      <img class="brand-mark" :src="appIcon" alt="AI LX Music" />
      <div>
        <strong>LX Music<span class="brand-dot">.</span></strong
        ><small>让音乐回归纯粹</small>
      </div>
    </div>
    <div class="nav-caption">音乐空间</div>
    <nav>
      <RouterLink v-for="[to, icon, label] in nav" :key="to" :to="to"
        ><Icon :name="icon" /><span>{{ label }}</span></RouterLink
      >
    </nav>
    <div class="sidebar-lists">
      <div class="nav-caption">
        我的歌单
        <RouterLink :to="{ path: '/list', query: { create: '1' } }" aria-label="创建歌单"
          ><Icon name="plus" :size="15"
        /></RouterLink>
      </div>
      <RouterLink
        v-for="p in library.data.playlists"
        :key="p.id"
        :to="{ path: '/list', query: { id: p.id } }"
        class="playlist-link"
        @click="library.selectedId = p.id"
        ><Icon name="music" :size="16" /><span>{{ p.name }}</span
        ><small>{{ p.tracks.length }}</small></RouterLink
      >
    </div>
    <div class="sidebar-bottom">
      <RouterLink to="/setting"><Icon name="settings" /><span>设置</span></RouterLink>
      <div class="native-badge"><i /> TAURI EDITION <span>0.1</span></div>
    </div>
  </aside>
</template>
