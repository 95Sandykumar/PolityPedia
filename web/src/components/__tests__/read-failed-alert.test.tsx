/**
 * Issue 55-schema-guard-and-read-alerts: a read-failure alert shows on the
 * EXISTING /admin/alerts list with its own clear title, not as "an event we
 * can never accept". It is filed as `bad_event` (no migration), so the subject
 * prefix is what tells it apart. Clients are faked: no network, no key.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { AdminAlertsList } from '../admin-alerts-list';
import { t } from '@/lib/i18n';
import type { BrowserAlertsClient, ReconcileAlertRow } from '@/lib/ledger/types';

function row(values: Partial<ReconcileAlertRow>): ReconcileAlertRow {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    kind: 'bad_event',
    subject: 'pay_x',
    orderId: null,
    expectedPaise: null,
    actualPaise: null,
    createdAtIso: '2026-11-16T02:00:00.000Z',
    ...values,
  };
}

function client(rows: ReconcileAlertRow[]): BrowserAlertsClient {
  return { list: async () => rows, resolve: async () => true };
}

describe('read-failure alerts on /admin/alerts', () => {
  it('shows "A student page could not read the database", with the route and code', async () => {
    render(
      <AdminAlertsList
        client={client([row({ subject: 'read_failed:/rest/v1/papers:400:2900000' })])}
      />,
    );
    await waitFor(() =>
      expect(screen.getAllByText(t('alerts.kindReadFailed', 'en')).length).toBeGreaterThan(0),
    );
    expect(screen.getByText('read_failed:/rest/v1/papers:400:2900000')).toBeTruthy();
    expect(screen.queryByText(t('alerts.kindBadEvent', 'en'))).toBeNull();
  });

  it('a real bad_event keeps its own title', async () => {
    render(<AdminAlertsList client={client([row({ subject: 'evt_123' })])} />);
    await waitFor(() =>
      expect(screen.getAllByText(t('alerts.kindBadEvent', 'en')).length).toBeGreaterThan(0),
    );
    expect(screen.queryByText(t('alerts.kindReadFailed', 'en'))).toBeNull();
  });

  it('has Hindi words too', () => {
    expect(t('alerts.kindReadFailed', 'hi')).not.toBe(t('alerts.kindReadFailed', 'en'));
    expect(t('alerts.detailReadFailed', 'hi')).not.toBe(t('alerts.detailReadFailed', 'en'));
  });
});
