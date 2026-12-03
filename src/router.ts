import { createRouter, createWebHashHistory } from 'vue-router'
import LibraryView from './features/library/LibraryView.vue'
import SearchView from './features/search/SearchView.vue'
import SettingsView from './features/sources/SettingsView.vue'
import PlaylistsView from './features/discovery/PlaylistsView.vue'
import PlaylistDetailView from './features/discovery/PlaylistDetailView.vue'
import LeaderboardView from './features/discovery/LeaderboardView.vue'
import DownloadsView from './features/downloads/DownloadsView.vue'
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
      component: DownloadsView,
    },
    { path: '/:pathMatch(.*)*', redirect: '/list' },
  ],
})
