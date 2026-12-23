/** 名前に使う 16 桁の短いハッシュ（FNV-1a 64bit）。秘密を守る用途には使わない */
export function hash(text: string) {
  let h = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(text))
    h = BigInt.asUintN(64, (h ^ BigInt(byte)) * 0x100000001b3n)
  return h.toString(16).padStart(16, '0')
}
