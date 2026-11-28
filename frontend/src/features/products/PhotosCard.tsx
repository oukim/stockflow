import { useQueryClient } from '@tanstack/react-query'
import { Camera, ImagePlus, X } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { mediaUrl } from '../../api/client'
import { errorMessage } from '../../api/errors'
import { Button } from '../../ui/Button'
import { Modal } from '../../ui/Modal'
import { deleteImage, productKeys, uploadImage, type ProductImage } from './api'
import { preparePhoto } from './preparePhoto'
import styles from './ProductForm.module.css'

/** Photo prête à l'envoi, ou message d'erreur affichable. */
async function prepare(file: File): Promise<File | string> {
  try {
    return await preparePhoto(file)
  } catch (err) {
    return err instanceof Error ? err.message : `${file.name} : fichier image illisible.`
  }
}

export type PendingPhoto = { id: number; file: File; preview: string }

type Props =
  | { mode: 'create'; pending: PendingPhoto[]; onPendingChange: (files: PendingPhoto[]) => void }
  | { mode: 'edit'; productId: number; images: ProductImage[]; readOnly: boolean }

let nextId = 1

/**
 * Photos du produit. Création : les fichiers attendent l'enregistrement du produit.
 * Édition : chaque photo est envoyée (ou supprimée) immédiatement.
 */
export function PhotosCard(props: Props) {
  const qc = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [uploading, setUploading] = useState(0)
  const [preparing, setPreparing] = useState(false)
  const [toDelete, setToDelete] = useState<ProductImage | null>(null)
  const [deleting, setDeleting] = useState(false)
  const readOnly = props.mode === 'edit' && props.readOnly

  // Aperçus locaux (création) : libérés au retrait d'une photo et au démontage.
  const pendingRef = useRef<PendingPhoto[]>([])
  useEffect(() => {
    pendingRef.current = props.mode === 'create' ? props.pending : []
  })
  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), [])

  const addFiles = async (files: File[]) => {
    const problems: string[] = []
    const ok: File[] = []
    setPreparing(true)
    for (const f of files) {
      const out = await prepare(f)
      if (typeof out === 'string') problems.push(out)
      else ok.push(out)
    }
    setPreparing(false)
    if (props.mode === 'create') {
      props.onPendingChange([...props.pending, ...ok.map((file) => ({ id: nextId++, file, preview: URL.createObjectURL(file) }))])
    } else if (ok.length) {
      setUploading((n) => n + ok.length)
      for (const f of ok) {
        try {
          await uploadImage(props.productId, f)
        } catch (err) {
          problems.push(`${f.name} : ${errorMessage(err)}`)
        } finally {
          setUploading((n) => n - 1)
        }
      }
      await qc.invalidateQueries({ queryKey: productKeys.all })
    }
    setErrors(problems)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    if (!readOnly) void addFiles(Array.from(e.dataTransfer.files))
  }

  const confirmDelete = async () => {
    if (!toDelete || props.mode !== 'edit') return
    setDeleting(true)
    try {
      await deleteImage(props.productId, toDelete.id)
      await qc.invalidateQueries({ queryKey: productKeys.all })
      setToDelete(null)
    } catch (err) {
      setErrors([errorMessage(err)])
    } finally {
      setDeleting(false)
    }
  }

  const thumbs =
    props.mode === 'create'
      ? props.pending.map((p) => ({
          key: `p${p.id}`,
          src: p.preview,
          onRemove: () => {
            URL.revokeObjectURL(p.preview)
            props.onPendingChange(props.pending.filter((x) => x.id !== p.id))
          },
        }))
      : props.images.map((img) => ({ key: `i${img.id}`, src: mediaUrl(img.url), onRemove: readOnly ? null : () => setToDelete(img) }))

  return (
    <section className={styles.card} aria-label="Photos">
      <span className={styles.sectionLabel}>Photos</span>
      {!readOnly && (
        <div
          className={`${styles.drop} ${over ? styles.dropActive : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <span className={styles.dropIcon}><Camera /></span>
          <span className={styles.dropMain}>{preparing ? 'préparation des photos…' : uploading ? `envoi en cours (${uploading})…` : 'ajouter ou glisser une photo'}</span>
          <span className={styles.dropHint}>Photo du téléphone ou de l'ordinateur · toutes tailles · optimisée automatiquement</span>
          <input
            ref={inputRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            hidden
            data-testid="photo-input"
            onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
        </div>
      )}
      {(thumbs.length > 0 || !readOnly) && (
        <div className={styles.thumbs}>
          {thumbs.map((t, i) => (
            <div key={t.key} className={styles.thumb} data-testid="photo-thumb">
              <img src={t.src} alt={`Photo ${i + 1}`} />
              {i === 0 && <span className={styles.thumbBadge}>Principale</span>}
              {t.onRemove && (
                <button type="button" className={styles.thumbRemove} onClick={t.onRemove} aria-label={`Retirer la photo ${i + 1}`}><X /></button>
              )}
            </div>
          ))}
          {!readOnly && (
            <button type="button" className={styles.addThumb} onClick={() => inputRef.current?.click()} aria-label="Ajouter une photo"><ImagePlus /></button>
          )}
        </div>
      )}
      {readOnly && thumbs.length === 0 && <p className={styles.note}>Aucune photo.</p>}
      {props.mode === 'create' && props.pending.length > 0 && (
        <p className={styles.note}>Les photos seront envoyées à l'enregistrement du produit.</p>
      )}
      {errors.length > 0 && (
        <ul className={styles.photoErrors} role="alert">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}

      {toDelete && (
        <Modal
          title="Supprimer la photo"
          onClose={() => setToDelete(null)}
          width={400}
          footer={
            <>
              <Button variant="secondary" onClick={() => setToDelete(null)}>Annuler</Button>
              <Button onClick={confirmDelete} disabled={deleting}>{deleting ? 'Suppression…' : 'Supprimer'}</Button>
            </>
          }
        >
          <img src={mediaUrl(toDelete.url)} alt="" style={{ width: '100%', borderRadius: 10, maxHeight: 260, objectFit: 'cover' }} />
        </Modal>
      )}
    </section>
  )
}
