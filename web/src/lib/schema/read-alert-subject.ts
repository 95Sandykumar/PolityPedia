/**
 * What marks a read-failure alert (issue 55-schema-guard-and-read-alerts).
 *
 * Its own tiny file with no imports, so the browser alerts page can use it
 * without pulling the server-side writer (and its Supabase code) into the
 * client bundle.
 */

/** Every read-failure subject starts with this. */
export const READ_ALERT_PREFIX = 'read_failed:';

/** The kind it is filed under. `reconcile_alerts_kind_check` has no kind of its own for it. */
export const READ_ALERT_KIND = 'bad_event' as const;

/** True for an alert row the read-failure writer made. */
export function isReadFailedAlert(kind: string, subject: string): boolean {
  return kind === READ_ALERT_KIND && subject.startsWith(READ_ALERT_PREFIX);
}
