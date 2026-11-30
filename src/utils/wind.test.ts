import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWindDriftSupport,
  formatCompassDirectionAr,
  windFromToTowardDeg,
} from './wind';

test('windFromToTowardDeg converts meteorological FROM bearing into downwind TOWARD bearing accurately', () => {
  assert.equal(windFromToTowardDeg(0), 180);
  assert.equal(windFromToTowardDeg(340), 160);
  assert.equal(windFromToTowardDeg(180), 0);
  assert.equal(windFromToTowardDeg(315), 135);
  assert.ok(formatCompassDirectionAr(340).includes('NNW'));
  assert.ok(formatCompassDirectionAr(160).includes('SSE'));
});

test('computeWindDriftSupport distinguishes strong aligned sand transport, sub-threshold calm, and opposing wind', () => {
  // Strong NNW wind (from 340 -> toward 160) aligned with dune migrating SSE (161 deg)
  const strong = computeWindDriftSupport(7.8, 340, 161, 10.2);
  assert.equal(strong.windFromDeg, 340);
  assert.equal(strong.windTowardDeg, 160);
  assert.equal(strong.alignmentDeltaDeg, 1);
  assert.equal(strong.aboveSaltationThreshold, true);
  assert.equal(strong.supportLevel, 'strong');
  assert.ok(strong.driftSupportScore >= 70);
  assert.ok(strong.fromTextAr.includes('قادم من 340°'));
  assert.ok(strong.towardTextAr.includes('متجه إلى 160°'));

  // Weak aligned wind below saltation threshold (~4.5 m/s)
  const weak = computeWindDriftSupport(2.4, 340, 161, 3.0);
  assert.equal(weak.aboveSaltationThreshold, false);
  assert.equal(weak.supportLevel, 'weak');
  assert.equal(weak.driftSupportScore, 0);

  // Strong wind blowing in opposite direction (from 160 -> toward 340 vs dune 161)
  const opposing = computeWindDriftSupport(8.5, 160, 161, 11.0);
  assert.equal(opposing.windTowardDeg, 340);
  assert.equal(opposing.supportLevel, 'opposing');
  assert.equal(opposing.driftSupportScore, 0);
});
