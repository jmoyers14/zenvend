const DAYS_PER_PERIOD = 30;

/** "0.76": two places, so a slow seller doesn't read as zero. */
export const formatPerDay = (perDay: number): string => perDay.toFixed(2);

/** "23": whole units, which is how stock is bought. */
export const formatPer30Days = (perDay: number): string =>
  String(Math.round(perDay * DAYS_PER_PERIOD));

/** "2.3 boxes", "1.0 box". */
export const formatBoxes = (boxes: number): string => {
  const rounded = boxes.toFixed(1);
  return `${rounded} ${rounded === "1.0" ? "box" : "boxes"}`;
};

/** "54%", or "−5%" with a true minus sign for a loss. */
export const formatMargin = (fraction: number): string => {
  const percent = Math.round(fraction * 100);
  return percent < 0 ? `−${Math.abs(percent)}%` : `${percent}%`;
};
