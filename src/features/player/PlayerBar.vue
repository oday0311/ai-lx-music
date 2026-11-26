<script setup lang="ts">
import { computed } from 'vue'
import { player, currentTrack, togglePlay, skip, seek, setVolume, formatTime } from './store'
import { mutateLibrary } from '../library/store'
import Icon from '../../components/Icon.vue'
const track = computed(currentTrack)
let timer: ReturnType<typeof setTimeout> | undefined
function volume(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  setVolume(value)
  clearTimeout(timer)
  timer = setTimeout(() => {
    void mutateLibrary((d) => {
      d.settings.volume = value
    }).catch(() => {})
  }, 400)
}
const modes = { sequence: '顺序播放', 'repeat-one': '单曲循环', 'repeat-all': '列表循环' }
</script>
<template>
  <footer class="player-bar">
    <div class="now-playing">
      <div class="now-cover" :class="{ spinning: player.playing }">
        <Icon name="music" :size="24" />
      </div>
      <div>
        <strong>{{ track?.name || '每一天，都有好音乐' }}</strong><small>{{
          track?.singer || '选择一首歌曲，开启聆听'
        }}</small>
      </div>
    </div>
    <div class="transport">
      <div class="transport-buttons">
        <button
          class="icon-button"
          :title="modes[player.mode]"
          @click="
            player.mode =
              player.mode === 'sequence'
                ? 'repeat-all'
                : player.mode === 'repeat-all'
                  ? 'repeat-one'
                  : 'sequence'
          "
        >
          <Icon name="repeat" :size="17" /><sup v-if="player.mode === 'repeat-one'">1</sup></button
        ><button
          class="icon-button"
          aria-label="上一首"
          :disabled="player.index <= 0"
          @click="skip(-1)"
        >
          <Icon name="prev" :size="18" /></button
        ><button
          class="play-button"
          :disabled="!track || player.loading"
          :aria-label="player.playing ? '暂停' : '播放'"
          @click="togglePlay"
        >
          <Icon :name="player.playing ? 'pause' : 'play'" :size="20" /></button
        ><button
          class="icon-button"
          aria-label="下一首"
          :disabled="player.index >= player.queue.length - 1"
          @click="skip(1)"
        >
          <Icon name="next" :size="18" /></button
        ><span class="quality">{{ player.loading ? '载入中' : 'AUDIO' }}</span>
      </div>
      <div class="progress-row">
        <span>{{ formatTime(player.progress) }}</span><input
          aria-label="播放进度"
          type="range"
          min="0"
          :max="player.duration || 1"
          step="0.1"
          :value="player.progress"
          :disabled="!player.duration"
          @input="seek(Number(($event.target as HTMLInputElement).value))"
        /><span>{{ formatTime(player.duration) }}</span>
      </div>
    </div>
    <div class="volume-control">
      <Icon name="volume" :size="18" /><input
        aria-label="音量"
        type="range"
        min="0"
        max="1"
        step="0.01"
        :value="player.volume"
        @input="volume"
      /><span class="queue-count" title="播放队列"
        ><Icon name="list" :size="18" />{{ player.queue.length }}</span
      >
    </div>
  </footer>
</template>
