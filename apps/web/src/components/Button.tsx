import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.css';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
}

/** Figma 'Button/Primary', 'Button/Secondary' */
export function Button({ variant = 'primary', className, ...rest }: Props) {
  return <button className={`${styles.button} ${styles[variant]} ${className ?? ''}`} {...rest} />;
}
