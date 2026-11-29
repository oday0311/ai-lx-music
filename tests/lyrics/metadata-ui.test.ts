import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
vi.mock('../../src/features/player/store', async () => {
  const { reactive } = await import('vue')
  const player = reactive({
    queue: [],
    index: 0,
    playing: false,
    loading: false,
    progress: 2,
    duration: 20,
    volume: 0.7,
    mode: 'sequence',
    error: '',
    lyric: '',
    tlyric: '',
    rlyric: '',
    artwork: '',
    lyricsLoading: false,
    artworkLoading: false,
    lyricsError: '',
    artworkError: '',
  })
  return {
    player,
    currentTrack: () => ({ name: 'Selected song', singer: 'Singer' }),
    togglePlay() {},
    skip() {},
    seek() {},
    setVolume() {},
    formatTime: () => '0:00',
    retryLyrics: async () => {
      player.lyricsError = ''
      player.lyric = '[00:01]Recovered line'
    },
    retryArtwork: async () => {
      player.artworkError = ''
      player.artwork = 'data:image/png;base64,iVBORw0KGgo='
    },
  }
})
vi.mock('../../src/features/library/store', () => ({ mutateLibrary: vi.fn() }))
import { player } from '../../src/features/player/store'
import LyricsPanel from '../../src/features/lyrics/LyricsPanel.vue'
import PlayerBar from '../../src/features/player/PlayerBar.vue'
enableAutoUnmount(afterEach)
const state = player as typeof player & {
  tlyric: string
  rlyric: string
  artwork: string
  lyricsLoading: boolean
  artworkLoading: boolean
  lyricsError: string
  artworkError: string
}
beforeEach(() => {
  Object.assign(state, {
    lyric: '',
    tlyric: '',
    rlyric: '',
    artwork: '',
    progress: 2,
    lyricsLoading: false,
    artworkLoading: false,
    lyricsError: '',
    artworkError: '',
  })
  HTMLElement.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})
afterEach(() => vi.unstubAllGlobals())
it('shows loading separately from the no-lyrics empty state', () => {
  state.lyricsLoading = true
  const view = mount(LyricsPanel)
  expect(view.get('[role="status"]').text()).toContain('加载')
  expect(view.text()).not.toContain('暂无歌词')
})
it('renders time-aligned translation and romanization as safe text', async () => {
  state.lyric = '[00:01]Original <script>text</script>\n[00:05]Next line'
  state.tlyric = '[00:01]Translation\n[00:05]Next translation'
  state.rlyric = '[00:01]Romanization'
  const view = mount(LyricsPanel)
  expect(view.text()).toContain('Translation')
  expect(view.text()).toContain('Romanization')
  expect(view.find('script').exists()).toBe(false)
  expect(view.get('.active').text()).toContain('Original')
  expect(view.get('.active').text()).toContain('Translation')
  expect(view.get('.active').text()).toContain('Romanization')
  state.progress = 6
  await flushPromises()
  expect(view.get('.active').text()).toContain('Next translation')
  expect(view.get('.active').text()).not.toContain('Romanization')
})
it('retries a failed lyric resource without replacing the song', async () => {
  state.lyricsError = '歌词连接失败'
  const view = mount(LyricsPanel)
  expect(view.get('[role="alert"]').text()).toContain('歌词连接失败')
  await view.get('button').trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Recovered line')
  expect(state.error).toBe('')
})
it('displays verified artwork and falls back after an image error', async () => {
  state.artwork = 'data:image/png;base64,iVBORw0KGgo='
  const view = mount(PlayerBar)
  expect(view.get('.now-cover img').attributes('src')).toBe(state.artwork)
  await view.get('.now-cover img').trigger('error')
  expect(view.find('.now-cover img').exists()).toBe(false)
  expect(view.find('.now-cover svg').exists()).toBe(true)
})
it('offers independent artwork retry after a fetch failure', async () => {
  state.artworkError = '封面连接失败'
  const view = mount(PlayerBar)
  await view.get('button[aria-label="重试封面"]').trigger('click')
  await flushPromises()
  expect(view.find('.now-cover img').exists()).toBe(true)
  expect(view.text()).toContain('Selected song')
})

it('does not render unverified remote or SVG artwork directly', async () => {
  state.artwork = 'https://unverified.example/image.svg'
  const view = mount(PlayerBar)
  expect(view.find('.now-cover img').exists()).toBe(false)
  state.artwork = 'data:image/svg+xml;base64,PHN2Zy8+'
  await flushPromises()
  expect(view.find('.now-cover img').exists()).toBe(false)
  expect(view.find('.now-cover svg').exists()).toBe(true)
})
