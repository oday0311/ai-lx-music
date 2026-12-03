<script setup lang="ts">
import { ref } from 'vue'
import type { Track } from '../../domain/music'
import { errorMessage } from '../../domain/music'
import TrackTable from '../../components/TrackTable.vue'
import { playTracks, currentTrack } from '../player/store'
import { library, selectedPlaylist, addTracks, createPlaylist } from '../library/store'
import { resolveDownloadUrl } from '../sources/store'
import { downloadTrack } from '../downloads/store'
const props = defineProps<{ tracks: Track[] }>()
const notice = ref('')
const saving = ref(false)
async function add(track: Track) {
  saving.value = true
  notice.value = ''
  try {
    if (!selectedPlaylist.value) await createPlaylist('我喜欢的音乐')
    await addTracks(selectedPlaylist.value!.id, [track])
    notice.value = `已加入「${selectedPlaylist.value!.name}」`
  } catch (e) {
    notice.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}
async function download(track: Track) {
  try {
    await downloadTrack(track, await resolveDownloadUrl(track))
  } catch (e) {
    notice.value = errorMessage(e)
  }
}
</script>
<template>
  <div class="discovery-actions">
    <button class="button primary" :disabled="!tracks.length" @click="playTracks(props.tracks, 0)">
      播放本页</button
    ><label
      >收藏到
      <select v-model="library.selectedId" aria-label="收藏目标歌单" :disabled="saving">
        <option v-for="p in library.data.playlists" :key="p.id" :value="p.id">{{ p.name }}</option>
        <option v-if="!library.data.playlists.length" value="">我喜欢的音乐（新建）</option>
      </select></label
    >
  </div>
  <p v-if="notice" role="status">{{ notice }}</p>
  <TrackTable
    :tracks="tracks"
    :active-id="currentTrack()?.id"
    @play="
      (t) =>
        playTracks(
          props.tracks,
          props.tracks.findIndex((x) => x.id === t.id),
        )
    "
    @add="add"
    :downloadable="true"
    @download="download"
  />
  <p class="muted">在线音频播放需要在设置中激活兼容的自定义源。</p>
</template>
<style scoped>
.discovery-actions {
  display: flex;
  gap: 16px;
  align-items: center;
  flex-wrap: wrap;
  margin: 18px 0;
}
label {
  display: flex;
  gap: 8px;
  align-items: center;
}
.muted {
  font-size: 12px;
}
</style>
