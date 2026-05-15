'use client'

import { useEffect, useState } from 'react'

type Locale = 'zh-CN' | 'en'

interface QuickPresetAnalysisProfile {
  presetId: string
  profileName: string
}

const FALLBACK_DEFAULT_PROFILE_NAME = '默认真人素材判断 / Default Real-Footage Review'

export function QuickAnalysisProfileHint(props: {
  locale: Locale
  defaultProfileName?: string | null
  presetProfiles: QuickPresetAnalysisProfile[]
}) {
  const [selectedPresetId, setSelectedPresetId] = useState('')
  const defaultProfileName = props.defaultProfileName?.trim() || FALLBACK_DEFAULT_PROFILE_NAME
  const selectedPreset = props.presetProfiles.find((preset) => preset.presetId === selectedPresetId) ?? null
  const profileName = selectedPreset?.profileName || defaultProfileName

  useEffect(() => {
    const presetSelect = document.getElementById('quickPresetId') as HTMLSelectElement | null
    if (!presetSelect) {
      return undefined
    }

    const syncSelectedPreset = () => setSelectedPresetId(presetSelect.value)
    syncSelectedPreset()
    presetSelect.addEventListener('change', syncSelectedPreset)
    return () => presetSelect.removeEventListener('change', syncSelectedPreset)
  }, [])

  return (
    <div className="quick-analysis-profile-hint" data-testid="quick-analysis-profile-hint" aria-live="polite">
      <span className="eyebrow">{props.locale === 'zh-CN' ? '当前判断依据' : 'Current analysis profile'}</span>
      <strong>{profileName}</strong>
      <p className="subtle-copy">
        {selectedPreset
          ? props.locale === 'zh-CN'
            ? '来自所选预设；快速开始不会提交额外判断依据参数。'
            : 'From the selected preset. Quick start does not submit an extra analysis profile field.'
          : props.locale === 'zh-CN'
            ? '未选预设时使用默认判断依据。'
            : 'No preset selected, so the default analysis profile will be used.'}
      </p>
    </div>
  )
}
