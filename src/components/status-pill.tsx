import { getStatusLabel, type Locale } from '@/lib/i18n'

export function StatusPill({ value, locale }: { value: string; locale: Locale }) {
  const normalizedValue = value.toLowerCase()
  const className = ['status-pill']

  if (normalizedValue.includes('active')) className.push('status-success')
  else if (normalizedValue.includes('manual')) className.push('status-info')
  else if (normalizedValue.includes('skipped')) className.push('status-warning')
  else if (normalizedValue.includes('failed') || normalizedValue.includes('removed')) className.push('status-danger')

  return <span className={className.join(' ')}>{getStatusLabel(value, locale)}</span>
}
