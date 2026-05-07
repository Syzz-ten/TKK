type RepositoryModule = typeof import('../src/lib/repository')
type RepositoryModuleWithDefault = RepositoryModule & {
  default?: RepositoryModule
}

async function main() {
  const repoModule = (await import('../src/lib/repository')) as RepositoryModuleWithDefault
  const repo = repoModule.default ?? repoModule
  const result = repo.cleanupHistoricalUiNoise({ olderThanHours: 24 })
  console.log(JSON.stringify(result, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

