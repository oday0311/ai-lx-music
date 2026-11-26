import { reactive, computed } from 'vue'
import { defaultLibrary, errorMessage, type LibrarySnapshot, type Track } from '../../domain/music'
import { loadLibrary, saveLibrary, native } from '../../platform/desktop'
import { parseLibraryJson } from './importExport'
export const library = reactive({
  data: defaultLibrary(),
  ready: false,
  error: '',
  selectedId: 'favorites',
  saving: false,
})
export const selectedPlaylist = computed(
  () =>
    library.data.playlists.find((p) => p.id === library.selectedId) ?? library.data.playlists[0],
)
let jobs: Promise<void> = Promise.resolve()
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export async function initLibrary() {
  try {
    if (native) library.data = await loadLibrary()
    else library.error = '浏览器仅提供界面预览，请启动桌面应用以使用音乐和存储功能。'
    library.ready = true
  } catch (e) {
    library.error = errorMessage(e)
  }
}
export function mutateLibrary(edit: (data: LibrarySnapshot) => void): Promise<void> {
  const job = jobs.then(async () => {
    if (!native) throw new Error('请在桌面应用中操作')
    if (!library.ready) throw new Error('资料库尚未载入，已阻止覆盖数据')
    library.saving = true
    try {
      const next = copy(library.data)
      edit(next)
      parseLibraryJson(JSON.stringify(next))
      await saveLibrary(next)
      library.data = next
      library.error = ''
    } catch (e) {
      library.error = errorMessage(e)
      throw e
    } finally {
      library.saving = false
    }
  })
  jobs = job.catch(() => {})
  return job
}
export const createPlaylist = (name: string) => {
  const id = crypto.randomUUID()
  return mutateLibrary((d) => d.playlists.push({ id, name: name.trim(), tracks: [] })).then(() => {
    library.selectedId = id
  })
}
export const renamePlaylist = (id: string, name: string) =>
  mutateLibrary((d) => {
    const p = d.playlists.find((p) => p.id === id)
    if (p) p.name = name.trim()
  })
export const deletePlaylist = (id: string) =>
  mutateLibrary((d) => {
    d.playlists = d.playlists.filter((p) => p.id !== id)
  })
export const addTracks = (id: string, tracks: Track[]) =>
  mutateLibrary((d) => {
    const p = d.playlists.find((p) => p.id === id)
    if (!p) throw new Error('请先创建歌单')
    for (const track of tracks)
      if (!p.tracks.some((t) => t.source === track.source && t.sourceId === track.sourceId))
        p.tracks.push(track)
  })
export const removeTrack = (id: string, trackId: string) =>
  mutateLibrary((d) => {
    const p = d.playlists.find((p) => p.id === id)
    if (p) p.tracks = p.tracks.filter((t) => t.id !== trackId)
  })
export const replaceLibrary = (snapshot: LibrarySnapshot) =>
  mutateLibrary((d) => Object.assign(d, parseLibraryJson(JSON.stringify(snapshot))))
