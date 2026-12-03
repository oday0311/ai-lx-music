<script setup lang="ts">
import { computed } from 'vue'
import { downloads, cancelDownload, clearDownload, resumeDownload } from './store'
const percent = (task: (typeof downloads.tasks)[number]) =>
  task.total && task.total > 0 ? Math.min(100, Math.round((task.downloaded / task.total) * 100)) : 0
const ordered = computed(() => [...downloads.tasks].reverse())
</script>
<template>
  <section>
    <div class="page-kicker">YOUR LIBRARY</div>
    <div class="page-heading">
      <div>
        <h1>下载管理</h1>
        <p>管理正在下载和已保存的音乐。</p>
      </div>
    </div>
    <p v-if="downloads.error" class="notice error" role="alert">{{ downloads.error }}</p>
    <div v-if="!ordered.length" class="empty-downloads">
      <h2>暂无下载任务</h2>
      <p>在搜索或在线歌单中点击下载按钮开始保存歌曲。</p>
    </div>
    <div v-else class="download-list">
      <article v-for="task in ordered" :key="task.id" class="download-card">
        <div class="download-main">
          <strong :title="task.track.name">{{ task.track.name }}</strong>
          <span class="muted">{{ task.track.singer || '未知艺术家' }}</span>
          <small class="muted">{{ task.destination }}</small>
        </div>
        <div class="download-status">
          <span v-if="task.status === 'downloading'">下载中 {{ percent(task) }}%</span>
          <span v-else-if="task.status === 'completed'">已完成</span>
          <span v-else-if="task.status === 'interrupted'"
            >已中断<span v-if="task.error">：{{ task.error }}</span></span
          >
          <span v-else-if="task.status === 'cancelled'">已取消</span>
          <span v-else-if="task.status === 'failed'">失败：{{ task.error }}</span>
          <span v-else>等待中</span>
          <progress v-if="task.status === 'downloading'" max="100" :value="percent(task)" />
          <div class="button-row">
            <button
              v-if="task.status === 'queued' || task.status === 'downloading'"
              class="button"
              @click="cancelDownload(task.id)"
            >
              取消
            </button>
            <button
              v-else-if="task.status === 'interrupted'"
              class="button"
              @click="resumeDownload(task.id)"
            >
              继续
            </button>
            <button v-else class="button" @click="clearDownload(task.id)">清理</button>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
