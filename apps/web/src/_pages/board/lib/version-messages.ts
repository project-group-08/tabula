import { peopleCount } from "./counts";
import { formatDay } from "./format-date";

// «от сегодня», «от 7 ноября»: день версии внутри фразы.
function versionDay(createdAt: Date, now: Date) {
  return formatDay(createdAt, now).toLowerCase();
}

// Уведомление о восстановлении: author null — восстановил сам пользователь.
export function versionRestoredMessage(
  createdAt: Date,
  author: string | null,
  now = new Date(),
) {
  return {
    title: `Восстановлена версия от ${versionDay(createdAt, now)}`,
    description:
      author === null
        ? "Прежнее состояние доски сохранено в истории"
        : `Автор: ${author}. Ваши последние правки сохранены в истории`,
  };
}

// Вопрос перед восстановлением: насколько оно заденет других участников.
export function restoreConfirmation(
  createdAt: Date,
  others: number,
  now = new Date(),
) {
  const audience =
    others > 0
      ? `Сейчас на доске работают ещё ${peopleCount(others)}: доска изменится и у них.`
      : "Доска изменится у всех, кто откроет её позже.";
  return {
    title: `Восстановить версию от ${versionDay(createdAt, now)}?`,
    description: `${audience} Текущее состояние сохранится в истории, к нему можно будет вернуться`,
  };
}
