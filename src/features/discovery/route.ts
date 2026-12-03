import type { LocationQuery } from 'vue-router'
export function discoveryQuery(q: LocationQuery) {
  const source = q.source ?? 'kw'
  const sort = q.sort ?? 'recommend'
  const p = q.page ?? '1'
  if (!['kw', 'kg', 'tx', 'wy', 'mg'].includes(String(source))) throw new Error('不支持的音乐平台')
  if (sort !== 'recommend' && sort !== 'hot') throw new Error('不支持的歌单排序')
  if (typeof p !== 'string' || !/^\d+$/.test(p) || Number(p) < 1 || Number(p) > 1000)
    throw new Error('无效页码')
  return { source: source as 'kw' | 'kg' | 'tx' | 'wy' | 'mg', sort, page: Number(p) } as const
}
export function discoveryId(q: LocationQuery) {
  if (typeof q.id !== 'string' || !/^\d+$/.test(q.id) || /^0+$/.test(q.id))
    throw new Error('请先选择有效的歌单或榜单')
  return q.id
}
