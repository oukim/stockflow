import type { ButtonHTMLAttributes } from 'react'
import styles from './Button.module.css'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'normal' | 'large'
  block?: boolean
}

export function Button({ variant = 'primary', size = 'normal', block, className, type = 'button', ...rest }: Props) {
  const cls = [styles.button, styles[variant], size === 'large' && styles.large, block && styles.block, className]
    .filter(Boolean)
    .join(' ')
  return <button type={type} className={cls} {...rest} />
}
