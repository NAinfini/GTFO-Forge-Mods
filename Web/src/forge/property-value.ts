import {formatNumber} from '../shared/i18n/format.ts';

/** Text at the native-data / UI boundary. Callers keep their schema's enum, unit and choice labels. */
interface PropertyValueFormat {
    number?: (value: number) => string;
    boolean?: (value: boolean) => string;
    string?: (value: string) => string;
}

/** Format every supplied member without selecting a context, filling missing axes or changing data. */
export function propertyValueText(value: unknown, format: PropertyValueFormat = {}): string {
    const ancestors = new Set<object>();
    let number = format.number;
    const visit = (item: unknown): string => {
        if (item == null) return '—';
        if (typeof item === 'number') return (number ??= value => formatNumber(value, {maximumFractionDigits: 4}))(item);
        if (typeof item === 'boolean') return format.boolean?.(item) ?? String(item);
        if (typeof item === 'string') return format.string?.(item) ?? item;
        if (typeof item !== 'object') return typeof item === 'function' ? '—' : String(item);
        if (ancestors.has(item)) return '↻';
        ancestors.add(item);
        try {
            if (Array.isArray(item))
                return item.length
                    ? item
                          .map(member => {
                              const text = visit(member);
                              return member !== null && typeof member === 'object' ? `(${text})` : text;
                          })
                          .join(' / ')
                    : '[]';
            const record = item as Readonly<Record<string, unknown>>,
                keys = Object.keys(record);
            // These native shapes have named axes/channels, regardless of serialization order.
            const order =
                [
                    ['x', 'y'],
                    ['x', 'y', 'z'],
                    ['x', 'y', 'z', 'w'],
                    ['r', 'g', 'b'],
                    ['r', 'g', 'b', 'a']
                ].find(shape => shape.length === keys.length && shape.every(key => Object.hasOwn(record, key))) ?? keys;
            return order.length
                ? order
                      .map(key => {
                          const member = record[key],
                              text = visit(member);
                          return `${key}: ${member !== null && typeof member === 'object' ? `(${text})` : text}`;
                      })
                      .join(' · ')
                : '{}';
        } finally {
            ancestors.delete(item);
        }
    };
    return visit(value);
}
