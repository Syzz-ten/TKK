import { statSync } from 'node:fs'
import { join } from 'node:path'
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'

export type DetachedTsxLaunchErrorCode =
  | 'node_missing'
  | 'tsx_missing'
  | 'script_missing'
  | 'spawn_failed'

export class DetachedTsxLaunchError extends Error {
  readonly code: DetachedTsxLaunchErrorCode
  readonly path: string | null
  readonly scriptRelativePath: string

  constructor(input: {
    code: DetachedTsxLaunchErrorCode
    path: string | null
    scriptRelativePath: string
    message: string
    cause?: unknown
  }) {
    super(input.message, { cause: input.cause })
    this.name = 'DetachedTsxLaunchError'
    this.code = input.code
    this.path = input.path
    this.scriptRelativePath = input.scriptRelativePath
  }
}

export interface DetachedTsxPreflightResult {
  command: string
  tsxCliPath: string
  scriptPath: string
}

interface DetachedTsxRuntimeOptions {
  cwd?: string
  execPath?: string
}

interface DetachedTsxSpawnOptions extends DetachedTsxRuntimeOptions {
  spawn?: (command: string, args: string[], options: SpawnOptions) => Pick<ChildProcess, 'unref'>
}

function isFile(path: string) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

export function getDetachedTsxSpawnSpec(
  scriptRelativePath: string,
  args: string[],
  options: DetachedTsxRuntimeOptions = {},
) {
  const cwd = options.cwd ?? process.cwd()
  const command = options.execPath ?? process.execPath
  const commandArgs = [
    join(cwd, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    scriptRelativePath,
    ...args,
  ]

  return {
    command,
    args: commandArgs,
  }
}

export function preflightDetachedTsx(
  scriptRelativePath: string,
  options: DetachedTsxRuntimeOptions = {},
): DetachedTsxPreflightResult {
  const cwd = options.cwd ?? process.cwd()
  const command = options.execPath ?? process.execPath
  const tsxCliPath = join(cwd, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const scriptPath = join(cwd, scriptRelativePath)

  if (!command || !isFile(command)) {
    throw new DetachedTsxLaunchError({
      code: 'node_missing',
      path: command || null,
      scriptRelativePath,
      message: `Worker launch failed (node_missing): Node executable is not available at ${command || 'process.execPath'}.`,
    })
  }

  if (!isFile(tsxCliPath)) {
    throw new DetachedTsxLaunchError({
      code: 'tsx_missing',
      path: tsxCliPath,
      scriptRelativePath,
      message: `Worker launch failed (tsx_missing): tsx CLI was not found at ${tsxCliPath}.`,
    })
  }

  if (!isFile(scriptPath)) {
    throw new DetachedTsxLaunchError({
      code: 'script_missing',
      path: scriptPath,
      scriptRelativePath,
      message: `Worker launch failed (script_missing): worker script was not found at ${scriptPath}.`,
    })
  }

  return {
    command,
    tsxCliPath,
    scriptPath,
  }
}

export function isDetachedTsxLaunchError(error: unknown): error is DetachedTsxLaunchError {
  return error instanceof DetachedTsxLaunchError
}

export function spawnDetachedTsx(
  scriptRelativePath: string,
  args: string[],
  options: DetachedTsxSpawnOptions = {},
) {
  const cwd = options.cwd ?? process.cwd()
  preflightDetachedTsx(scriptRelativePath, options)

  const spawnSpec = getDetachedTsxSpawnSpec(scriptRelativePath, args, options)
  const spawnImpl = options.spawn ?? spawn
  let child: Pick<ChildProcess, 'unref'>

  try {
    child = spawnImpl(spawnSpec.command, spawnSpec.args, {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
  } catch (error) {
    throw new DetachedTsxLaunchError({
      code: 'spawn_failed',
      path: spawnSpec.command,
      scriptRelativePath,
      message: `Worker launch failed (spawn_failed): Node could not spawn ${scriptRelativePath}.`,
      cause: error,
    })
  }

  child.unref()
}
