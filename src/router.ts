import { createRouter, createWebHashHistory } from 'vue-router'
import LibraryView from './features/library/LibraryView.vue'
import SearchView from './features/search/SearchView.vue'
import SettingsView from './features/sources/SettingsView.vue'
import PlaylistsView from './features/discovery/PlaylistsView.vue'
import PlaylistDetailView from './features/discovery/PlaylistDetailView.vue'
import LeaderboardView from './features/discovery/LeaderboardView.vue'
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
      component: PlaylistsView,
    },
    {
      path: '/songList/detail',
      component: PlaylistDetailView,
    },
    {
      path: '/leaderboard',
      component: LeaderboardView,
    },
    {
      path: '/download',
      component: PendingView,
      props: { title: '下载管理', description: '下载任务功能安排在核心播放流程完成后迁移。' },
    },
    { path: '/:pathMatch(.*)*', redirect: '/list' },
  ],
})
