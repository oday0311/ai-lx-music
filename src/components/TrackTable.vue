<script setup lang="ts">
import type { Track } from '../domain/music'
import { formatTime } from '../features/player/store'
import Icon from './Icon.vue'
defineProps<{ tracks: Track[]; activeId?: string; removable?: boolean; downloadable?: boolean }>()
defineEmits<{
  play: [track: Track]
  add: [track: Track]
  remove: [track: Track]
  download: [track: Track]
}>()
</script>
<template>
  <div class="track-table" role="table" aria-label="歌曲列表">
    <div class="track-head track-row" role="row">
      <span>#</span><span>歌曲 / 艺术家</span><span>专辑</span><span>时长</span><span />
    </div>
    <div
      v-for="(t, i) in tracks"
      :key="t.id"
      class="track-row"
      :class="{ current: t.id === activeId }"
      role="row"
      @dblclick="$emit('play', t)"
    >
      <span class="row-number">{{ String(i + 1).padStart(2, '0') }}</span><button
        class="track-name"
        @click="$emit('play', t)"
      >
        <span class="mini-cover"
          ><Icon :name="t.id === activeId ? 'play' : 'music'" :size="18" /></span
        ><span
          ><strong :title="t.name">{{ t.name }}</strong
          ><small
            >{{ t.singer || '未知艺术家' }}
            <span class="source-tag">{{
              t.source === 'local'
                ? '本地'
                : { kw: '酷我', kg: '酷狗', tx: 'QQ', wy: '网易', mg: '咪咕' }[t.source]
            }}</span></small
          ></span
        ></button
      ><span class="muted ellipsis" :title="t.album">{{ t.album || '—' }}</span
      ><span class="muted tabular">{{ t.duration ? formatTime(t.duration) : '—' }}</span>
      <div class="row-actions">
        <button class="icon-button" title="播放" @click="$emit('play', t)">
          <Icon name="play" :size="16" /></button
        ><button
          v-if="downloadable && t.source !== 'local'"
          class="icon-button"
          title="下载"
          @click="$emit('download', t)"
        >
          <Icon name="download" :size="16" /></button
        ><button
          class="icon-button"
          :title="removable ? '移除歌曲' : '加入歌单'"
          @click="removable ? $emit('remove', t) : $emit('add', t)"
        >
          <Icon :name="removable ? 'trash' : 'plus'" :size="16" />
        </button>
      </div>
    </div>
  </div>
</template>
