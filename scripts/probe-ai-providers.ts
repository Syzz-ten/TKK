import { ensureScriptEnvLoaded } from './load-env'
import { probeAiProvider } from '../src/lib/ai/provider'

ensureScriptEnvLoaded()

async function main() {
  const local = await probeAiProvider('local')
  const cloud = await probeAiProvider('cloud')

  console.log(
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        local,
        cloud,
      },
      null,
      2,
    ),
  )
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

