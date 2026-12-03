/** Sama dengan TextNormalizer Android: huruf kecil, buang diakritik & tanda baca, rapikan spasi. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export const tokens = (text: string): string[] => normalize(text).split(' ').filter((t) => t.length > 0)
