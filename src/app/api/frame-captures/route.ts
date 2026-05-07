import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

import type { NextRequest } from 'next/server'

const FRAME_ROOT = join(process.cwd(), '.data', 'frame-captures')

function resolveFramePath(rawPath: string) {
  const trimmed = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '')
  const relativePath = trimmed.replace(/^\.data\/frame-captures\//, '')
  const absolutePath = normalize(join(FRAME_ROOT, relativePath))
  const normalizedRoot = normalize(FRAME_ROOT + '\\')

  if (!absolutePath.startsWith(normalizedRoot)) {
    return null
  }

  return absolutePath
}

function inferContentType(filePath: string) {
  const extension = extname(filePath).toLowerCase()

  if (extension === '.png') {
    return 'image/png'
  }

  if (extension === '.jpg' || extension === '.jpeg') {
    return 'image/jpeg'
  }

  if (extension === '.webp') {
    return 'image/webp'
  }

  return 'application/octet-stream'
}

export async function GET(request: NextRequest) {
  const rawPath = request.nextUrl.searchParams.get('path')

  if (!rawPath) {
    return new Response('Missing frame path.', { status: 400 })
  }

  const resolvedPath = resolveFramePath(rawPath)
  if (!resolvedPath) {
    return new Response('Invalid frame path.', { status: 403 })
  }

  try {
    const buffer = await readFile(resolvedPath)
    const body = new Uint8Array(buffer)
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': inferContentType(resolvedPath),
        'cache-control': 'private, max-age=60',
      },
    })
  } catch {
    return new Response('Frame not found.', { status: 404 })
  }
}


