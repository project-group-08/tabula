import { formatDay, isSameDay } from "./format-date";

export type DayGroup<T> = { key: string; heading: string; items: T[] };

// Список уже отсортирован сервером от новых к старым: соседние записи одного дня
// попадают в одну группу, порядок сохраняется.
export function groupByDay<T>(
  items: readonly T[],
  dateOf: (item: T) => Date,
  now = new Date(),
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  let day: Date | null = null;
  for (const item of items) {
    const date = dateOf(item);
    const last = groups.at(-1);
    if (last && day && isSameDay(day, date)) {
      last.items.push(item);
      continue;
    }
    day = date;
    groups.push({
      key: date.toDateString(),
      heading: formatDay(date, now),
      items: [item],
    });
  }
  return groups;
}
