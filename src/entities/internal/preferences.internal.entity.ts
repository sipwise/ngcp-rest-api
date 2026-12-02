import {LazyCounts, RuntimeLazyItem} from '~/interfaces/lazy-field-source.interface'

export type PreferenceValue = string | number | boolean

export class PreferenceBlob {
    contentType: string
    // bytes
    size: number
    // only read for the blob itself, not with the preferences of the owners
    data?: Buffer
}

/**
 * Preferences of one owner: single values and blobs by attribute, lists as runtime lazy fields (counts and loaded
 * entries by attribute)
 */
export class Preferences implements RuntimeLazyItem {
    // the owner's id
    id: number
    values: Record<string, PreferenceValue> = {}
    blobs: Record<string, PreferenceBlob> = {}
    lazyCounts?: LazyCounts
    lazyData?: Record<string, unknown[]>
}
