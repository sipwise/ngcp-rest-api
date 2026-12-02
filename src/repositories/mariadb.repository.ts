import {HandleDbErrors} from '~/decorators/handle-db-errors.decorator'

// prototypes whose methods are wrapped already, shared by all instances of their class
const wrappedPrototypes = new WeakSet<object>()

export abstract class MariaDbRepository {
    /*  We need this as a constructor because the scope is limited to the calling class.
        It wraps the methods of the repository class and of its base classes up to MariaDbRepository in
        HandleDbErrors, each prototype once
    */
    constructor() {
        let prototype: object = Object.getPrototypeOf(this)
        while (prototype !== MariaDbRepository.prototype) {
            if (!wrappedPrototypes.has(prototype)) {
                wrappedPrototypes.add(prototype)
                wrapMethods(prototype)
            }
            prototype = Object.getPrototypeOf(prototype)
        }
    }
}

function wrapMethods(prototype: object): void {
    for (const methodName of Object.getOwnPropertyNames(prototype)) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, methodName)
        if (methodName === 'constructor' || typeof descriptor.value !== 'function')
            continue
        HandleDbErrors(prototype, methodName, descriptor)
        Object.defineProperty(prototype, methodName, descriptor)
    }
}
