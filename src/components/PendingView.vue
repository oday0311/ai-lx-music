<script setup lang="ts">
import StatePanel from './StatePanel.vue'
defineProps<{ title: string; description: string }>()
</script>
<template>
  <section>
    <div class="page-kicker">LX MUSIC</div>
    <div class="page-heading">
      <div>
        <h1>{{ title }}</h1>
      </div>
    </div>
    <StatePanel title="功能迁移中" :description="description" icon="folder" />
  </section>
</template>
