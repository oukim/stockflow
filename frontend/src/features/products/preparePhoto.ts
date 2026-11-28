/**
 * Préparation d'une photo avant envoi (POST /products/{id}/images).
 *
 * Les photos viennent surtout du téléphone : aucune taille minimale. Le navigateur redresse la photo
 * (orientation EXIF), la réduit à MAX_SIDE px et la recompresse en JPEG : envoi rapide, même en 4G.
 * S'il ne sait pas la lire (HEIC sous Chrome…), l'original part tel quel et l'API la convertit.
 * L'API refait de toute façon ce traitement (et retire les métadonnées, dont la position GPS).
 */
export const MAX_MB = 20      // limite de l'API pour un original non converti
const MAX_SIDE = 2000         // plus grand côté, comme l'API
const JPEG_QUALITY = 0.85

const HEIC = /\.(heic|heif)$/i

/** Photo reconnue : type image/* (ou HEIC sans type, fréquent sur Android). */
export function isPhoto(file: File): boolean {
  return file.type.startsWith('image/') || HEIC.test(file.name)
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** Renvoie le fichier à envoyer, ou lève une Error avec un message affichable. */
export async function preparePhoto(file: File): Promise<File> {
  if (!isPhoto(file)) throw new Error(`${file.name} : ce fichier n'est pas une photo.`)

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // Format que le navigateur ne décode pas : l'API s'en charge.
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(`${file.name} : photo trop lourde (max ${MAX_MB} Mo).`)
    return file
  }

  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    // PNG / WEBP : garder la transparence éventuelle (l'API passe en JPEG si l'image est opaque).
    const keepAlpha = file.type === 'image/png' || file.type === 'image/webp'
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const type = keepAlpha ? 'image/png' : 'image/jpeg'
    const blob = await toBlob(canvas, type, keepAlpha ? undefined : JPEG_QUALITY)
    // Rien de gagné (petite image déjà compressée) : on garde l'original.
    if (!blob || (blob.size >= file.size && file.size <= MAX_MB * 1024 * 1024)) return file
    const name = file.name.replace(/\.[^.]+$/, '') + (keepAlpha ? '.png' : '.jpg')
    return new File([blob], name, { type, lastModified: file.lastModified })
  } finally {
    bitmap.close()
  }
}
