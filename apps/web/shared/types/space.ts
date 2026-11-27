import type { Space } from './note'

export type SpaceListItem = Pick<Space, 'id' | 'name' | 'icon'> & { noteCount: number }
