import {StreamableFile} from '@nestjs/common'

import {DateTimeType, dateTimeFields} from '~/decorators/date-time-field.decorator'
import {EXPAND_SUFFIX} from '~/decorators/expand.decorator'
import {
    OWNER_TIMEZONE,
    RequestTimezone,
    formatDateTime,
    formatLocalDateTime,
    formatLocalTime,
} from '~/helpers/timezone.helper'
import {forEachYield} from '~/helpers/yield.helper'

const MAX_DEPTH = 16


interface DateTimeValue {
    target: Record<string, unknown>
    key: string
    type: DateTimeType
    ownerZone?: string
}

function isTraversable(value: object): boolean {
    return !(value instanceof Date
        || ArrayBuffer.isView(value)
        || value instanceof ArrayBuffer
        || value instanceof Map
        || value instanceof Set
        || value instanceof Promise
        || value instanceof RegExp
        || value instanceof Error
        || value instanceof StreamableFile
        || typeof (value as {pipe?: unknown}).pipe == 'function')
}

function collect(
    value: unknown,
    timezone: RequestTimezone,
    ownerZone: string | undefined,
    found: DateTimeValue[],
    seen: WeakSet<object>,
    depth: number,
): void {
    if (value == null || typeof value != 'object' || depth > MAX_DEPTH || seen.has(value) || !isTraversable(value))
        return
    seen.add(value)
    if (Array.isArray(value)) {
        value.forEach(item => collect(item, timezone, ownerZone, found, seen, depth + 1))
        return
    }
    const item = value as Record<string | symbol, unknown>
    const zone = timezone.isOwner && typeof item[OWNER_TIMEZONE] == 'string'
        ? item[OWNER_TIMEZONE] as string
        : ownerZone
    const fields = dateTimeFields(value)
    for (const key of Object.keys(item)) {
        const type = fields?.get(key)
        if (type)
            found.push({target: item, key, type, ownerZone: zone})
        else
            // expanded objects (`<field>_expand`) don't inherit the parent's owner zone
            collect(item[key], timezone, key.endsWith(EXPAND_SUFFIX) ? undefined : zone, found, seen, depth + 1)
    }
}

/**
 * Renders the date/time fields of response DTOs (@DateTimeField, @LocalDateTimeField) in place, after the
 * response validation: instants as RFC 3339 in the request's zone (for tz=owner the nearest owner zone of the
 * item or its parents, not across expand= objects), local values as stored; invalid and zero dates become null.
 * The user's zone is only looked up when an instant needs it.
 */
export async function renderDateTimes(data: unknown, timezone: RequestTimezone): Promise<void> {
    const found: DateTimeValue[] = []
    const seen = new WeakSet<object>()
    // the items of collections (`[items, count]`, arrays) one by one, so that large responses yield
    await forEachYield([data].flat(2), root => collect(root, timezone, undefined, found, seen, 0))
    const needsDefaultZone = found.some(({target, key, type, ownerZone}) =>
        type == DateTimeType.DateTime && !ownerZone && target[key] != null)
    const defaultZone = needsDefaultZone ? await timezone.defaultZone() : undefined
    await forEachYield(found, ({target, key, type, ownerZone}) => {
        const value = target[key]
        if (value == null)
            return
        switch (type) {
            case DateTimeType.DateTime:
                target[key] = formatDateTime(value, ownerZone ?? defaultZone)
                break
            case DateTimeType.LocalDateTime:
                target[key] = formatLocalDateTime(value)
                break
            case DateTimeType.LocalTime:
                target[key] = formatLocalTime(value)
                break
        }
    })
}
