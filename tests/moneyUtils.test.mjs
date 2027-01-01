import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ceilMoney,
  parsePositiveInt,
  parseNonNegativeInt,
  parseInterestRateFromPercent,
  calculateProfit,
  calculateLoanTotal,
  normalizeArabicDigits,
} from '../utils/moneyUtils.ts';

test('ceilMoney rounds every positive decimal UP with float-noise protection', () => {
  assert.equal(ceilMoney(0), 0);
  assert.equal(ceilMoney(100), 100);
  assert.equal(ceilMoney(100.01), 101);
  assert.equal(ceilMoney(100.5), 101);
  assert.equal(ceilMoney(100.99), 101);
  assert.equal(ceilMoney(100 * 1.14), 114); // IEEE-754: 113.99999999999999 / 114.00000000000001
  assert.equal(ceilMoney(1000 * 1.125), 1125);
  assert.equal(ceilMoney(101 * 0.125), 13); // 12.625 -> 13
  assert.equal(ceilMoney(10 * 0.125), 2); // 1.25 -> 2
  assert.equal(ceilMoney(-10.2), -11);
});

test('parsePositiveInt / parseNonNegativeInt handle Arabic digits and reject invalid input', () => {
  assert.equal(normalizeArabicDigits('١٢٥٠'), '1250');
  assert.equal(parsePositiveInt('١٠٥.٢'), 106);
  assert.equal(parsePositiveInt('0'), null);
  assert.equal(parsePositiveInt('-5'), null);
  assert.equal(parsePositiveInt(''), null);
  assert.equal(parsePositiveInt('abc'), null);
  assert.equal(parseNonNegativeInt('0'), 0);
  assert.equal(parseNonNegativeInt('-1'), null);
});

test('calculateProfit and calculateLoanTotal match default rates 12.5% and 25%', () => {
  assert.equal(parseInterestRateFromPercent('12.5'), 0.125);
  assert.equal(parseInterestRateFromPercent('25'), 0.25);
  assert.equal(parseInterestRateFromPercent('١٢.٥'), 0.125);
  assert.equal(calculateProfit(1000, 0.125), 125);
  assert.equal(calculateLoanTotal(1000, 0.125), 1125);
  assert.equal(calculateProfit(1001, 0.125), 126); // 125.125 -> 126
  assert.equal(calculateLoanTotal(1001, 0.125), 1127);
  assert.equal(calculateLoanTotal(500, 0.25), 625);
  assert.equal(calculateLoanTotal(501, 0.25), 627); // 501 + ceil(125.25)=501+126
});
