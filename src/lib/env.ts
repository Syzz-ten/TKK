import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

let loaded = false

function parseEnvLine(line: string) {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) {
    return null
  }

  const separatorIndex = trimmed.indexOf('=')
  if (separatorIndex === -1) {
    return null
  }

  const key = trimmed.slice(0, separatorIndex).trim()
  if (!key) {
    return null
  }

  let value = trimmed.slice(separatorIndex + 1).trim()
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1)
  }

  return { key, value }
}

export function loadLocalEnvIfPresent() {
  if (loaded) {
    return
  }

  const localEnvPath = join(process.cwd(), '.env.local')
  if (!existsSync(localEnvPath)) {
    loaded = true
    return
  }

  const content = readFileSync(localEnvPath, 'utf8')
  for (const line of content.split(/\r?\n/g)) {
    const parsed = parseEnvLine(line)
    if (!parsed) {
      continue
    }

    if (!(parsed.key in process.env)) {
      process.env[parsed.key] = parsed.value
    }
  }

  loaded = true
}
