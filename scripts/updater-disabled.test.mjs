import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkForUpdate,
  clearUpdateCache,
  CURRENT_VERSION,
  FORK_RELEASES_URL,
  installUpdate,
  UPDATES_DISABLED_MESSAGE,
  UPDATES_ENABLED,
} from '../src/updater.ts'

test('fork updater is disabled and never contacts GitHub', async () => {
  clearUpdateCache()
  assert.equal(UPDATES_ENABLED, false)
  let fetchCalls = 0
  const info = await checkForUpdate(async () => {
    fetchCalls += 1
    throw new Error('network should not be reached')
  })
  assert.equal(fetchCalls, 0)
  assert.equal(info.currentVersion, CURRENT_VERSION)
  assert.equal(info.latestVersion, CURRENT_VERSION)
  assert.equal(info.updateAvailable, false)
  assert.equal(info.releaseUrl, FORK_RELEASES_URL)
})

test('fork updater refuses every install path, including host-managed installs', async () => {
  let spawns = 0
  let hostInstalls = 0
  const spawn = () => {
    spawns += 1
    throw new Error('spawn should not be reached')
  }
  const host = {
    profile: 'web',
    installBundle: async () => {
      hostInstalls += 1
      return { application: 'applied', bundle: '@dickpy/dsh-imagegen', version: '9.9.9' }
    },
  }
  await assert.rejects(
    installUpdate('9.9.9', spawn, ['node', 'dsh', 'web'], {}, host),
    error => error instanceof Error && error.message === UPDATES_DISABLED_MESSAGE,
  )
  assert.equal(spawns, 0)
  assert.equal(hostInstalls, 0)
})
