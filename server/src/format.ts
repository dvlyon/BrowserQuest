import log from './log.ts';
import { Messages } from '../../shared/src/gametypes.ts';
import type { ClientMessage } from '../../shared/src/protocol.ts';

/** Expected parameters of each fixed-length client message: 'n' for a number, 's' for a string. */
const formats: Record<number, ('n' | 's')[]> = {
    [Messages.HELLO]: ['s', 'n', 'n'],
    [Messages.MOVE]: ['n', 'n'],
    [Messages.LOOTMOVE]: ['n', 'n', 'n'],
    [Messages.AGGRO]: ['n'],
    [Messages.ATTACK]: ['n'],
    [Messages.HIT]: ['n'],
    [Messages.HURT]: ['n'],
    [Messages.CHAT]: ['s'],
    [Messages.LOOT]: ['n'],
    [Messages.TELEPORT]: ['n', 'n'],
    [Messages.ZONE]: [],
    [Messages.OPEN]: ['n'],
    [Messages.CHECK]: ['n']
};

const isNumber = (value: unknown): boolean => typeof value === 'number';
const isString = (value: unknown): boolean => typeof value === 'string';

/**
 * Tells whether an array received from a client is a well-formed message:
 * a known type followed by the right number of parameters of the right types.
 */
export function check(message: unknown[]): message is ClientMessage {
    const [type, ...params] = message;
    const format = typeof type === 'number' && Object.hasOwn(formats, type) ? formats[type] : undefined;

    if(format) {
        return params.length === format.length
            && params.every((param, i) => (format[i] === 'n' ? isNumber(param) : isString(param)));
    }
    if(type === Messages.WHO) {
        // WHO messages have a variable amount of params, all of which must be numbers.
        return params.length > 0 && params.every(isNumber);
    }
    log.error("Unknown message type: " + type);
    return false;
}
