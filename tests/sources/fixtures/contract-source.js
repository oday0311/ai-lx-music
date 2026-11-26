// @name 沙箱自检（非实际音源）
// @version 0.1.0
// @description 仅验证隔离和 LX API 契约，不提供真实音乐。
;(async () => {
  if (typeof window !== 'undefined' || typeof self.__TAURI_INTERNALS__ !== 'undefined')
    throw new Error('沙箱暴露了窗口或 Tauri IPC')
  if (lx.utils.crypto.md5('abc') !== '900150983cd24fb0d6963f7d28e17f72')
    throw new Error('MD5 不兼容')
  const original = lx.utils.buffer.from('hello', 'utf8')
  const packed = await lx.utils.zlib.deflate(original)
  const unpacked = await lx.utils.zlib.inflate(packed)
  if (lx.utils.buffer.bufToString(unpacked, 'utf8') !== 'hello') throw new Error('压缩不兼容')
  let blocked = false
  try {
    await fetch('https://example.com')
  } catch {
    blocked = true
  }
  if (!blocked) throw new Error('沙箱允许了直接网络访问')
  await lx.on(lx.EVENT_NAMES.request, async () => 'https://example.com/contract-only.mp3')
  await lx.send(lx.EVENT_NAMES.inited, {
    sources: { kw: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] } },
  })
})().catch((error) => {
  throw error
})
