const time = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
});

const dayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
});

export function isSameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

export function formatTime(date: Date) {
  return time.format(date);
}

export function formatDay(date: Date, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(date, now)) return "Сегодня";
  if (isSameDay(date, yesterday)) return "Вчера";
  const day = dayMonth.format(date);
  return date.getFullYear() === now.getFullYear()
    ? day
    : `${day} ${date.getFullYear()}`;
}

export function formatDayTime(date: Date, now = new Date()) {
  return `${formatDay(date, now)}, ${formatTime(date)}`;
}

export function formatTimestamp(date: Date, now = new Date()) {
  return isSameDay(date, now) ? formatTime(date) : formatDayTime(date, now);
}
