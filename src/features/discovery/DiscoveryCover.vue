<script setup lang="ts">
import { ref, watch } from 'vue'
import Icon from '../../components/Icon.vue'
const props = defineProps<{ src?: string }>()
const failed = ref(false)
watch(
  () => props.src,
  () => (failed.value = false),
)
</script>
<template>
  <span class="cover"
    ><img
      v-if="src && !failed"
      :src="src"
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
      @error="failed = true" /><Icon v-else name="music" :size="32"
  /></span>
</template>
<style scoped>
.cover {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  background: var(--sidebar);
  border-radius: 12px;
  overflow: hidden;
  width: 100%;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
