export interface DateGroup<T> {
    label: string;
    items: T[];
}

/**
 * Groups items by how long ago they happened, newest first: today,
 * yesterday, previous 7 and 30 days, and then by month.
 * @param items Items to group.
 * @param time Timestamp of an item.
 * @param now Current time.
 */
export function groupByDate<T>(
    items: T[],
    time: (item: T) => number,
    now: Date,
): DateGroup<T>[] {
    const daysAgo = (days: number) =>
        new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() - days,
        ).getTime();
    const recent = [
        { label: 'Today', since: daysAgo(0) },
        { label: 'Yesterday', since: daysAgo(1) },
        { label: 'Previous 7 days', since: daysAgo(7) },
        { label: 'Previous 30 days', since: daysAgo(30) },
    ];

    const groups: DateGroup<T>[] = [];
    const sorted = [...items].sort((a, b) => time(b) - time(a));
    for (const item of sorted) {
        const date = new Date(time(item));
        const label =
            recent.find((group) => time(item) >= group.since)?.label ??
            date.toLocaleDateString(undefined, {
                month: 'long',
                year:
                    date.getFullYear() === now.getFullYear()
                        ? undefined
                        : 'numeric',
            });
        const last = groups.at(-1);
        if (last?.label === label) {
            last.items.push(item);
        } else {
            groups.push({ label, items: [item] });
        }
    }
    return groups;
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['minute', 60],
    ['hour', 60 * 60],
    ['day', 24 * 60 * 60],
];

/**
 * Formats how long ago something happened, e.g. "3 hours ago". Times over a
 * week ago are formatted as dates.
 * @param time Timestamp.
 * @param now Current time.
 */
export function formatTimeAgo(time: number, now: Date): string {
    const seconds = (now.getTime() - time) / 1000;
    if (seconds < 60) {
        return 'just now';
    }
    if (seconds < 7 * 24 * 60 * 60) {
        const [unit, size] =
            RELATIVE_UNITS.findLast(([, size]) => seconds >= size) ??
            (['minute', 60] as const);
        return new Intl.RelativeTimeFormat(undefined, {
            numeric: 'auto',
        }).format(-Math.floor(seconds / size), unit);
    }
    const date = new Date(time);
    return date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
}
