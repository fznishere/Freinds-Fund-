export const WEEKLY_REMINDER_FIRST_ID = 48200;
export const MAX_REMINDERS_PER_MONDAY = 13;
export interface ReminderSlot { id: number; at: Date; weekIndex: number; hour: number }

export function buildNextMondayReminderSlots(
  intervalHours: 1 | 3 | 5,
  now = new Date(),
  weeks = 4,
  skipCurrentLocalWeek = false,
): ReminderSlot[] {
  const slots: ReminderSlot[] = [];
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  const daysUntilMonday = (8 - monday.getDay()) % 7;
  monday.setDate(monday.getDate() + daysUntilMonday);
  const firstAtNine = new Date(monday);
  firstAtNine.setHours(9, 0, 0, 0);
  if (daysUntilMonday === 0 && now >= firstAtNine) monday.setDate(monday.getDate() + 7);
  const currentMonday = new Date(now);
  currentMonday.setHours(0, 0, 0, 0);
  currentMonday.setDate(currentMonday.getDate() - ((currentMonday.getDay() + 6) % 7));
  for (let weekIndex = 0; weekIndex < weeks; weekIndex += 1) {
    const day = new Date(monday);
    day.setDate(day.getDate() + weekIndex * 7);
    const paidThisLocalWeek = skipCurrentLocalWeek && day.getTime() === currentMonday.getTime();
    if (paidThisLocalWeek) continue;
    for (let hour = 9, index = 0; hour <= 21; hour += intervalHours, index += 1) {
      const at = new Date(day);
      at.setHours(hour, 0, 0, 0);
      if (at <= now) continue;
      slots.push({ id: WEEKLY_REMINDER_FIRST_ID + weekIndex * MAX_REMINDERS_PER_MONDAY + index, at, weekIndex, hour });
    }
  }
  return slots;
}
