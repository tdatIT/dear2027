const MAX_BYTES = 2 * 1024 * 1024
const SIDE = 512

export const AVATAR_TYPES = 'image/jpeg,image/png,image/webp'

/** Why the picture is refused, or an empty string when it is fine. */
export function avatarProblem(file: Pick<File, 'size' | 'type'>): string {
  if (!AVATAR_TYPES.split(',').includes(file.type)) return 'Bạn chọn ảnh JPEG, PNG hoặc WebP nhé.'
  if (file.size >= MAX_BYTES) return 'Ảnh này nặng quá. Bạn chọn ảnh dưới 2 MB nhé.'
  return ''
}

/** The square in the middle of the picture. */
export function centerSquare(width: number, height: number) {
  const side = Math.min(width, height)
  return { x: (width - side) / 2, y: (height - side) / 2, side }
}

/** Crops and shrinks on the device. Redrawing also drops the location stored in the original file. */
export async function shrinkAvatar(file: File): Promise<Blob> {
  const image = await createImageBitmap(file)
  try {
    const { x, y, side } = centerSquare(image.width, image.height)
    const size = Math.max(1, Math.min(SIDE, Math.round(side)))
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, size, size)
    g.imageSmoothingQuality = 'high'
    g.drawImage(image, x, y, side, side, 0, 0, size, size)
    return await new Promise((done, fail) =>
      canvas.toBlob((b) => (b ? done(b) : fail(new Error('toBlob'))), 'image/jpeg', 0.88))
  } finally {
    image.close()
  }
}
