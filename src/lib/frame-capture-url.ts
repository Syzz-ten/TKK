export function buildFrameCaptureImageUrl(imagePath: string) {
  return `/api/frame-captures?path=${encodeURIComponent(imagePath)}`
}
