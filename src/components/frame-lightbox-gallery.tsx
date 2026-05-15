'use client'

import Image from 'next/image'
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'

export interface GalleryFrameItem {
  id: string
  imageUrl: string
  alt: string
  label: string
  meta?: string[]
  thumbnailWidth: number
  thumbnailHeight: number
  lightboxWidth?: number
  lightboxHeight?: number
  thumbnailClassName?: string
  thumbnailStyle?: CSSProperties
}

export function FrameLightboxGallery({
  title,
  emptyLabel,
  frames,
  galleryClassName = 'frame-lightbox-gallery',
  thumbnailButtonClassName = 'frame-lightbox-trigger',
  closeLabel = 'Close',
  initialActiveIndex = null,
}: {
  title: string
  emptyLabel: string
  frames: GalleryFrameItem[]
  galleryClassName?: string
  thumbnailButtonClassName?: string
  closeLabel?: string
  initialActiveIndex?: number | null
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(initialActiveIndex)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([])
  const previousBodyOverflowRef = useRef<string | null>(null)
  const activeFrame = activeIndex == null ? null : frames[activeIndex] ?? null
  const lightboxTitleId = useId()

  useEffect(() => {
    if (activeIndex == null) {
      return
    }

    previousBodyOverflowRef.current = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    return () => {
      document.body.style.overflow = previousBodyOverflowRef.current ?? ''
      previousBodyOverflowRef.current = null
    }
  }, [activeIndex])

  function closeLightbox() {
    const indexToRestore = activeIndex
    setActiveIndex(null)
    window.requestAnimationFrame(() => {
      if (indexToRestore != null) {
        triggerRefs.current[indexToRestore]?.focus()
      }
    })
  }

  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      closeLightbox()
    }
  }

  if (frames.length === 0) {
    return <p className="subtle-copy">{emptyLabel}</p>
  }

  return (
    <>
      <div className={galleryClassName}>
        {frames.map((frame, index) => (
          <button
            key={frame.id}
            type="button"
            className={thumbnailButtonClassName}
            onClick={() => setActiveIndex(index)}
            ref={(element) => {
              triggerRefs.current[index] = element
            }}
          >
            <Image
              src={frame.imageUrl}
              alt={frame.alt}
              width={frame.thumbnailWidth}
              height={frame.thumbnailHeight}
              unoptimized
              className={frame.thumbnailClassName}
              style={frame.thumbnailStyle}
            />
            <span className="sr-only">{frame.label}</span>
          </button>
        ))}
      </div>

      {activeFrame ? (
        <div
          className="frame-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={lightboxTitleId}
          onClick={closeLightbox}
          onKeyDown={handleDialogKeyDown}
          data-testid="frame-lightbox"
        >
          <div className="frame-lightbox-shell" onClick={(event) => event.stopPropagation()}>
            <div className="frame-lightbox-header">
              <div>
                <p className="eyebrow">{title}</p>
                <strong id={lightboxTitleId}>{activeFrame.label}</strong>
              </div>
              <button
                type="button"
                className="secondary-button frame-lightbox-close"
                onClick={closeLightbox}
                ref={closeButtonRef}
              >
                {closeLabel}
              </button>
            </div>
            <div className="frame-lightbox-media">
              <Image
                src={activeFrame.imageUrl}
                alt={activeFrame.alt}
                width={activeFrame.lightboxWidth ?? activeFrame.thumbnailWidth}
                height={activeFrame.lightboxHeight ?? activeFrame.thumbnailHeight}
                unoptimized
                className="frame-lightbox-image"
              />
              {activeFrame.meta?.length ? (
                <div className="inline-meta">
                  {activeFrame.meta.map((value) => (
                    <span key={`${activeFrame.id}:${value}`} className="tag">
                      {value}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
