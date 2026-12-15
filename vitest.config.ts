import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Integration tests drive real git repositories through many child processes;
    // under parallel load and on shared runners they routinely outlast the 5 s default.
    testTimeout: 60_000,
    hookTimeout: 60_000
  }
})
