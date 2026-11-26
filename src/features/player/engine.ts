export function createPlayer(audio: HTMLAudioElement) {
  return {
    audio,
    async play(url: string) {
      audio.src = url
      audio.load()
      await audio.play()
    },
    pause() {
      audio.pause()
    },
    seek(seconds: number) {
      if (Number.isFinite(audio.duration))
        audio.currentTime = Math.max(0, Math.min(seconds, audio.duration))
    },
    setVolume(volume: number) {
      audio.volume = Math.max(0, Math.min(1, volume))
    },
    reset() {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    },
    dispose() {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    },
  }
}
