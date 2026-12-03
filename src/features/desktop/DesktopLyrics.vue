<script setup lang="ts">
import { computed } from 'vue'
import { useDesktopLyrics } from './lyrics-store'

const { snapshot, loading, readError, actionError, retryRead, toggle, hide, drag } =
  useDesktopLyrics()
const state = computed(() => snapshot.value?.state)
const song = computed(() => (state.value?.hasTrack ? state.value : undefined))
const message = computed(() => {
  if (loading.value && !snapshot.value) return '正在同步播放状态…'
  if (!song.value) return '未播放歌曲'
  switch (song.value.lyricStatus) {
    case 'loading':
      return '正在加载歌词…'
    case 'error':
      return '歌词加载失败'
    case 'ready':
      return ''
    default:
      return '暂无歌词'
  }
})
</script>

<template>
  <main class="desktop-lyrics" aria-label="桌面歌词">
    <header class="lyrics-header">
      <div class="lyrics-drag" title="拖动窗口" @mousedown="drag">
        <span class="lyrics-title">{{ song?.title || '桌面歌词' }}</span>
        <span v-if="song?.singer" class="lyrics-singer">{{ song.singer }}</span>
      </div>
      <div class="lyrics-controls">
        <button
          type="button"
          :aria-label="song?.playing ? '暂停' : '播放'"
          :title="song?.playing ? '暂停' : '播放'"
          :disabled="!song || song.loading"
          @click="toggle"
        >
          <span aria-hidden="true">{{ song?.playing ? 'Ⅱ' : '▶' }}</span>
        </button>
        <button type="button" aria-label="关闭桌面歌词" title="关闭桌面歌词" @click="hide">
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </header>
    <div class="lyrics-body">
      <p v-if="actionError" class="lyrics-error" role="alert">{{ actionError }}</p>
      <div v-if="readError" class="lyrics-recovery">
        <p class="lyrics-message" role="status">{{ readError }}</p>
        <button type="button" class="lyrics-retry" :disabled="loading" @click="retryRead">
          {{ loading ? '正在重试…' : '重试' }}
        </button>
      </div>
      <p v-else-if="message" class="lyrics-message" role="status">{{ message }}</p>
      <template v-else>
        <p class="lyrics-line">{{ song?.currentLine }}</p>
        <p class="lyrics-next">{{ song?.nextLine }}</p>
      </template>
    </div>
  </main>
</template>
