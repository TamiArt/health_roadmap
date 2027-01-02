/** Stable, isolated storage namespace for each adult family member. */
export function adultHealthStoragePrefix(memberId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(memberId)) {
    throw new Error("Некорректный идентификатор взрослого профиля.");
  }
  return `adultHealth:${memberId}:`;
}
