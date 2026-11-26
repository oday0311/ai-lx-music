<script setup lang="ts">
import { computed, watch, nextTick, ref } from 'vue'
import { player } from '../player/store'
import { parseLrc, lyricAt } from './parse'
const lines = computed(() => parseLrc(player.lyric))
const active = computed(() => lyricAt(lines.value, player.progress))
const root = ref<HTMLElement>()
let userUntil = 0
watch(active, async () => {
  await nextTick()
  if (Date.now() < userUntil) return
  root.value?.querySelector('.active')?.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
})
</script>
<template>
  <div ref="root" class="lyrics-panel" @wheel="userUntil = Date.now() + 4000">
    <p v-if="!lines.length" class="muted">暂无歌词，可在设置中导入本地 LRC 文件。</p>
    <p v-for="(line, i) in lines" :key="i" :class="{ active: i === active }">
      {{ line.text || '♪' }}
    </p>
  </div>
</template>
