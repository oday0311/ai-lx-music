import { createRouter, createWebHashHistory } from 'vue-router'
import LibraryView from './features/library/LibraryView.vue'
import SearchView from './features/search/SearchView.vue'
import SettingsView from './features/sources/SettingsView.vue'
import PendingView from './components/PendingView.vue'
export default createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/list' },
    { path: '/search', component: SearchView },
    { path: '/list', component: LibraryView },
    { path: '/setting', component: SettingsView },
    {
      path: '/songList/list',
      component: PendingView,
      props: { title: '发现歌单', description: '在线歌单浏览将在平台适配完成后开放。' },
    },
    {
      path: '/songList/detail',
      component: PendingView,
      props: { title: '歌单详情', description: '在线歌单详情尚未迁移。' },
    },
    {
      path: '/leaderboard',
      component: PendingView,
      props: { title: '排行榜', description: '排行榜将在平台适配完成后开放。' },
    },
    {
      path: '/download',
      component: PendingView,
      props: { title: '下载管理', description: '下载任务功能安排在核心播放流程完成后迁移。' },
    },
    { path: '/:pathMatch(.*)*', redirect: '/list' },
  ],
})
