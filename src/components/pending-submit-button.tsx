'use client'

import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useFormStatus } from 'react-dom'

type PendingSubmitButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  pendingLabel?: ReactNode
}

export function PendingSubmitButton({
  children,
  disabled,
  pendingLabel,
  type = 'submit',
  'aria-disabled': ariaDisabled,
  ...buttonProps
}: PendingSubmitButtonProps) {
  const { pending } = useFormStatus()
  const isDisabled = disabled || pending

  return (
    <button
      {...buttonProps}
      type={type}
      disabled={isDisabled}
      aria-disabled={pending ? true : ariaDisabled}
    >
      {pending && pendingLabel !== undefined ? pendingLabel : children}
    </button>
  )
}
