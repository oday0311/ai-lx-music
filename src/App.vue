<script setup lang="ts">
import { onMounted, onBeforeUnmount, watch, ref } from 'vue'
import { library, initLibrary } from './features/library/store'
import { initPlayer, setVolume, player } from './features/player/store'
import { initSources } from './features/sources/store'
import { initDownloads } from './features/downloads/store'
import { initDesktop, stopDesktop } from './features/desktop/store'
import { health, native } from './platform/desktop'
import AppSidebar from './components/AppSidebar.vue'
import PlayerBar from './features/player/PlayerBar.vue'
import LyricsPanel from './features/lyrics/LyricsPanel.vue'
import Icon from './components/Icon.vue'
const version = ref('Tauri Edition')
const showLyrics = ref(false)
watch(
  () => library.data.settings.theme,
  (value) => {
    document.documentElement.dataset.theme = value
  },
  { immediate: true },
)
onMounted(async () => {
  initPlayer()
  void initDesktop()
  await initLibrary()
  await initSources()
  await initDownloads()
  setVolume(library.data.settings.volume)
  if (native)
    try {
      version.value = await health()
    } catch {
      version.value = '原生服务连接失败'
    }
})
onBeforeUnmount(stopDesktop)
</script>
<template>
  <div class="app-shell">
    <AppSidebar />
    <main class="main-panel">
      <header class="topbar">
        <span class="breadcrumb">音乐，与你同频 <span> / </span> <span>LX MUSIC</span></span>
        <div class="topbar-actions">
          <button class="text-button" @click="showLyrics = !showLyrics">
            {{ showLyrics ? '返回音乐' : '歌词' }}</button><span
            class="edition-tag"
            :title="version"
            >TAURI EDITION</span
          ><span class="avatar"><Icon name="music" :size="17" /></span>
        </div>
      </header>
      <div class="content">
        <div v-if="library.error" class="notice" role="alert">{{ library.error }}</div>
        <div v-if="player.error" class="notice error" role="alert">
          {{ player.error }}
          <RouterLink v-if="player.error.includes('音源')" to="/setting">前往设置</RouterLink>
        </div>
        <LyricsPanel v-if="showLyrics" /><RouterView v-else />
      </div>
    </main>
    <PlayerBar />
  </div>
</template>
