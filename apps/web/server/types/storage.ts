import type { useRuntimeConfig } from 'nuxt/server'

export type ObjectStorageConfig = ReturnType<typeof useRuntimeConfig>['s3']
