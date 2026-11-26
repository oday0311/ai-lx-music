<script setup lang="ts">
import Icon from './Icon.vue'
defineProps<{ title: string; description?: string; icon?: string }>()
</script>
<template>
  <div class="state-panel">
    <div class="state-icon"><Icon :name="icon || 'music'" :size="30" /></div>
    <h3>{{ title }}</h3>
    <p>{{ description }}</p>
    <slot />
  </div>
</template>
