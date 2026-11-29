<script setup lang="ts">
import { computed, watch, nextTick, ref } from 'vue'
import { player, retryLyrics } from '../player/store'
import { parseLrc, lyricAt } from './parse'
function byTime(text: string) {
  const map = new Map<number, string>()
  for (const line of parseLrc(text))
    map.set(line.time, [map.get(line.time), line.text].filter(Boolean).join('\n'))
  return map
}
const lines = computed(() => {
  const translation = byTime(player.tlyric)
  const romanization = byTime(player.rlyric)
  return parseLrc(player.lyric).map((line) => ({
    ...line,
    translation: translation.get(line.time) ?? '',
    romanization: romanization.get(line.time) ?? '',
  }))
})
const active = computed(() => lyricAt(lines.value, player.progress))
const root = ref<HTMLElement>()
let userUntil = 0
watch([active, () => player.lyric], async () => {
  await nextTick()
  if (Date.now() < userUntil) return
  root.value?.querySelector('.active')?.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
})
</script>
<template>
  <div
    ref="root"
    class="lyrics-panel"
    @wheel="userUntil = Date.now() + 4000"
    @touchmove="userUntil = Date.now() + 4000"
  >
    <p v-if="player.lyricsLoading" role="status" class="muted">正在加载歌词…</p>
    <div v-if="player.lyricsError" class="lyric-error" role="alert">
      {{ player.lyricsError }}
      <button class="button" :disabled="player.lyricsLoading" @click="retryLyrics">重试歌词</button>
    </div>
    <p v-if="!lines.length && !player.lyricsLoading && !player.lyricsError" class="muted">
      暂无歌词，可在设置中导入本地 LRC 文件。
    </p>
    <p
      v-for="(line, i) in lines"
      :key="i"
      :class="{ active: i === active }"
      :aria-current="i === active ? 'true' : undefined"
    >
      <span class="original">{{ line.text || '♪' }}</span>
      <small v-if="line.romanization" class="romanization">{{ line.romanization }}</small>
      <small v-if="line.translation" class="translation">{{ line.translation }}</small>
    </p>
  </div>
</template>
<style scoped>
.original,
small {
  display: block;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
small {
  font-size: 0.8em;
  font-weight: 400;
  margin-top: 4px;
  opacity: 0.8;
}
.lyric-error {
  color: var(--text);
  padding: 16px;
  overflow-wrap: anywhere;
}
</style>
