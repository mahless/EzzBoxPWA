import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUPLICATE_COLLECTION_WINDOW_MS,
  findRecentDuplicateCollection,
  formatDuplicateCollectionWarning,
  formatElapsedArabic,
  parseCairoTimestampMs,
} from '../utils/duplicateGuard.ts';

test('parseCairoTimestampMs parses Cairo-local winter & summer (DST) timestamps accurately regardless of host TZ', () => {
  // Winter in Africa/Cairo (UTC+2): 2027-01-01 12:00:00 === 2027-01-01T10:00:00Z
  const winterMs = parseCairoTimestampMs('2027-01-01 12:00:00');
  assert.equal(winterMs, Date.parse('2027-01-01T10:00:00Z'));

  // Summer DST in Africa/Cairo (UTC+3): 2027-07-01 15:00:00 === 2027-07-01T12:00:00Z
  const summerMs = parseCairoTimestampMs('2027-07-01 15:00:00');
  assert.equal(summerMs, Date.parse('2027-07-01T12:00:00Z'));

  const isoMs = parseCairoTimestampMs('2027-01-01T10:00:30.000Z');
  assert.equal(isoMs - winterMs, 30_000);
});

test('findRecentDuplicateCollection flags identical collections within 2 minutes only', () => {
  const nowMs = Date.parse('2027-01-01T10:02:00Z');
  const txs = [
    {
      id: 'T-2701-0001',
      type: 'collection',
      amount: 200,
      date: '2027-01-01 12:01:25', // 35s ago in Cairo (UTC+2)
      userId: '102',
      customerId: 'C-0001',
      description: 'Collection',
    },
    {
      id: 'T-2701-0002',
      type: 'collection',
      amount: 300,
      date: '2027-01-01 11:59:50', // 130s ago (> 2 minutes)
      userId: '102',
      customerId: 'C-0001',
      description: 'Collection',
    },
    {
      id: 'T-2701-0003',
      type: 'collection',
      amount: 98,
      date: '2027-01-01T10:01:00Z', // 60s ago, overpayment 98 + 2 = 100
      userId: '102',
      customerId: 'C-0002',
      description: 'Collection (Surplus: 2)',
    },
    {
      id: 'T-2701-0004',
      type: 'topup',
      amount: 200,
      date: '2027-01-01T10:01:55Z',
      userId: '101',
      customerId: 'C-0003',
      description: 'Top Up',
    },
  ];

  // Exact match within 2 minutes
  const hit = findRecentDuplicateCollection(txs, 'C-0001', 200, nowMs, DUPLICATE_COLLECTION_WINDOW_MS);
  assert.ok(hit);
  assert.equal(hit.tx.id, 'T-2701-0001');
  assert.equal(hit.secondsAgo, 35);

  // Older than 2 minutes -> null
  assert.equal(findRecentDuplicateCollection(txs, 'C-0001', 300, nowMs), null);

  // Different amount or customer -> null
  assert.equal(findRecentDuplicateCollection(txs, 'C-0001', 250, nowMs), null);
  assert.equal(findRecentDuplicateCollection(txs, 'C-9999', 200, nowMs), null);

  // Non-collection transaction ignored
  assert.equal(findRecentDuplicateCollection(txs, 'C-0003', 200, nowMs), null);

  // Overpayment matches total paid (98 + 2 = 100)
  const overHit = findRecentDuplicateCollection(txs, 'C-0002', 100, nowMs);
  assert.ok(overHit);
  assert.equal(overHit.tx.id, 'T-2701-0003');
  assert.equal(overHit.recordedAmount, 100);
});

test('Arabic elapsed and warning copy formats cleanly', () => {
  assert.equal(formatElapsedArabic(20), 'أقل من دقيقة (20 ثانية)');
  assert.equal(formatElapsedArabic(65), 'دقيقة تقريبًا');
  assert.equal(formatElapsedArabic(120), 'دقيقتين تقريبًا');
  const msg = formatDuplicateCollectionWarning('أحمد', '200 ج.م', 30);
  assert.ok(msg.includes('أحمد'));
  assert.ok(msg.includes('200 ج.م'));
  assert.ok(msg.includes('30 ثانية'));
});
