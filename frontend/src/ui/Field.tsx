import {
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import styles from './Field.module.css'

type Common = {
  label: string
  error?: string
  hint?: ReactNode
  /** Champs plus serrés (formulaires en modale / panneau). */
  compact?: boolean
  /** Chiffres, téléphones, montants : IBM Plex Mono. */
  mono?: boolean
  className?: string
}

type ControlProps = { id: string; className: string; 'aria-invalid'?: true; 'aria-describedby'?: string }

function FieldShell({ label, error, hint, compact, mono, className, id, render }: Common & {
  id?: string
  render: (props: ControlProps) => ReactElement
}) {
  const autoId = useId()
  const inputId = id ?? autoId
  const msgId = `${inputId}-msg`
  const cls = [styles.field, error && styles.invalid, compact && styles.compact, mono && styles.mono, className]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={cls}>
      <label className={styles.label} htmlFor={inputId}>{label}</label>
      {render({
        id: inputId,
        className: styles.input!,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error || hint ? msgId : undefined,
      })}
      {error ? (
        <span id={msgId} className={styles.error}>{error}</span>
      ) : hint ? (
        <span id={msgId} className={styles.hint}>{hint}</span>
      ) : null}
    </div>
  )
}

type TextFieldProps = Common & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>

export function TextField({ label, error, hint, compact, mono, className, id, ...rest }: TextFieldProps) {
  return (
    <FieldShell {...{ label, error, hint, compact, mono, className, id }} render={(p) => <input {...p} {...rest} />} />
  )
}

type SelectFieldProps = Common & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'>

export function SelectField({ label, error, hint, compact, mono, className, id, children, ...rest }: SelectFieldProps) {
  return (
    <FieldShell
      {...{ label, error, hint, compact, mono, className, id }}
      render={(p) => (
        <select {...p} {...rest}>
          {children}
        </select>
      )}
    />
  )
}

type TextAreaFieldProps = Common & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'>

export function TextAreaField({ label, error, hint, compact, mono, className, id, ...rest }: TextAreaFieldProps) {
  return (
    <FieldShell {...{ label, error, hint, compact, mono, className, id }} render={(p) => <textarea {...p} {...rest} />} />
  )
}

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }

export function Checkbox({ label, ...rest }: CheckboxProps) {
  return (
    <label className={styles.checkbox}>
      <input type="checkbox" {...rest} />
      {label}
    </label>
  )
}
