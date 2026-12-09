import {Transform} from 'class-transformer'
import {ValidateBy, ValidationArguments} from 'class-validator'

import {errorMessage} from '~/helpers/errors.helper'
import {ianaTimezone} from '~/helpers/timezone.helper'

/**
 * IANA timezone name (stored as IANA spells it); null is left to @IsOptional/@CanBeNull. Platform aliases
 * like 'localtime' or 'SYSTEM' are rejected.
 */
export function IsTimezoneName(): PropertyDecorator {
    return (target: object, propertyKey: string | symbol): void => {
        Transform(({value}: {value: unknown}) => typeof value == 'string' ? ianaTimezone(value) ?? value : value, {toClassOnly: true})(target, propertyKey)
        ValidateBy({
            name: 'isTimezoneName',
            validator: {
                validate: (value: unknown): boolean => value == null || typeof value == 'string' && ianaTimezone(value) === value,
                defaultMessage: (args: ValidationArguments): string =>
                    `${args.property} ${errorMessage('INVALID_TIMEZONE_NAME').message}`,
            },
        })(target, String(propertyKey))
    }
}
