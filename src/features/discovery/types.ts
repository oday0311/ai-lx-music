import type { Track } from '../../domain/music'
export type DiscoverySource = 'kw' | 'kg' | 'tx' | 'wy' | 'mg'
export type DiscoverySort = 'recommend' | 'hot'
export type DiscoveryOperation = 'playlists' | 'playlist' | 'boards' | 'board'
export interface DiscoveryItem {
  id: string
  name: string
  description: string
  author: string
  artwork?: string
}
export interface ItemPage {
  items: DiscoveryItem[]
  page: number
  hasMore: boolean
  total?: number
}
export interface SongPage extends DiscoveryItem {
  tracks: Track[]
  page: number
  limit: number
  total?: number
  hasMore: boolean
}
