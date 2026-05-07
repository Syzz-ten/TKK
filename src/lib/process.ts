import { join } from 'node:path'
import { spawn } from 'node:child_process'

export function getDetachedTsxSpawnSpec(scriptRelativePath: string, args: string[]) {
  const command = process.execPath
  const commandArgs = [
    join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    scriptRelativePath,
    ...args,
  ]

  return {
    command,
    args: commandArgs,
  }
}

export function spawnDetachedTsx(scriptRelativePath: string, args: string[]) {
  const spawnSpec = getDetachedTsxSpawnSpec(scriptRelativePath, args)
  const child = spawn(spawnSpec.command, spawnSpec.args, {
    cwd: process.cwd(),
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  })

  child.unref()
}
