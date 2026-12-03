<script setup lang="ts">
import { computed } from 'vue'
import { isTauri } from '@tauri-apps/api/core'
import { desktop, retryDesktopPublish, refreshDesktopStatus, updateDesktopSettings } from './store'
import type { DesktopSettingsPatch } from './types'

const available = isTauri()
const modifier = /Mac/.test(navigator.platform) ? 'Command' : 'Ctrl'
const disabled = computed(() => !desktop.status || desktop.busy)
const error = computed(() => desktop.settingsError || desktop.status?.error)

function change(key: keyof DesktopSettingsPatch, event: Event) {
  const input = event.target as HTMLInputElement
  const checked = input.checked
  // Display the last confirmed native setting until the command completes.
  input.checked = desktop.status?.settings[key] ?? false
  void updateDesktopSettings({ [key]: checked })
}
</script>

<template>
  <section class="settings-card desktop-settings" aria-labelledby="desktop-settings-heading">
    <h3 id="desktop-settings-heading">桌面功能</h3>
    <p v-if="!available">请在桌面客户端使用这些功能。</p>
    <p v-else-if="!desktop.status && !desktop.connectionError" role="status">正在读取桌面设置…</p>
    <div class="desktop-options">
      <label>
        <input
          type="checkbox"
          :checked="desktop.status?.settings.closeToTray ?? false"
          :disabled="disabled || !desktop.status?.trayAvailable"
          aria-describedby="desktop-tray-status"
          @change="change('closeToTray', $event)"
        />
        关闭主窗口时保留在系统托盘
      </label>
      <p v-if="desktop.status" id="desktop-tray-status">
        {{ desktop.status.trayAvailable ? '系统托盘可用' : '系统托盘不可用' }}
      </p>
      <label>
        <input
          type="checkbox"
          :checked="desktop.status?.settings.globalShortcuts ?? false"
          :disabled="disabled"
          aria-describedby="desktop-shortcuts-status"
          @change="change('globalShortcuts', $event)"
        />
        启用全局快捷键
      </label>
      <p id="desktop-shortcuts-status">
        <template v-if="desktop.status">
          {{ desktop.status.shortcutsActive ? '全局快捷键已启用' : '全局快捷键未启用' }}<br />
        </template>
        {{ modifier }}+Alt+Space 播放或暂停 · {{ modifier }}+Alt+Left 上一首 ·
        {{ modifier }}+Alt+Right 下一首
      </p>
      <label>
        <input
          type="checkbox"
          :checked="desktop.status?.settings.lyricsVisible ?? false"
          :disabled="disabled"
          @change="change('lyricsVisible', $event)"
        />
        显示桌面歌词
      </label>
    </div>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <div v-if="desktop.connectionError">
      <p class="notice error" role="alert">{{ desktop.connectionError }}</p>
      <button type="button" class="button" :disabled="desktop.busy" @click="refreshDesktopStatus">
        重新读取设置
      </button>
    </div>
    <div v-if="desktop.publishError">
      <p class="notice error" role="alert">{{ desktop.publishError }}</p>
      <button type="button" class="button" @click="retryDesktopPublish">重新同步播放状态</button>
    </div>
  </section>
</template>

<style scoped>
.desktop-settings {
  display: block;
}
.desktop-options {
  display: grid;
  gap: 8px;
  margin-top: 14px;
}
.desktop-options label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.desktop-options p {
  margin: -4px 0 4px 24px;
}
</style>
