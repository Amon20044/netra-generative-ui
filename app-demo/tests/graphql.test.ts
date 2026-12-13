import test from 'node:test';
import assert from 'node:assert/strict';
import { executeStoreQuery, storeQueryFor, asksAboutStore, rangeFromText, salesReport } from '../app/lib/graphql-demo.ts';

const NOW = new Date('2026-11-18T15:30:00Z');

test('the store answers a dashboard query with exactly the fields asked for', () => {
  const r = executeStoreQuery(storeQueryFor('how much did we sell this month?'), {}, NOW);
  assert.equal(r.errors, undefined);
  const sales = r.data!.sales as Record<string, unknown>;
  assert.equal(sales.range, 'MONTH');
  assert.ok((sales.revenue as number) > 100_000 && (sales.orders as number) > 100);
  assert.equal((sales.series as unknown[]).length, 30);
  assert.deepEqual(Object.keys((r.data!.products as Record<string, unknown>[])[0]), ['name', 'category', 'units', 'revenue', 'stock', 'trend']);
  assert.equal((r.data!.orders as unknown[]).length, 6);
});

test('aliases, enums, variables and nested selections work; unknown fields are GraphQL errors, never throws', () => {
  const r = executeStoreQuery('query Q($n: Int) { today: sales(range: TODAY) { revenue series { label } } top: products(limit: $n, sort: UNITS) { name units } }', { n: 3 }, NOW);
  assert.equal((r.data!.top as unknown[]).length, 3);
  assert.equal(((r.data!.today as { series: unknown[] }).series).length, 16, 'one bucket per hour so far today');
  assert.match(executeStoreQuery('{ nope }').errors![0].message, /Unknown field "nope"/);
  assert.match(executeStoreQuery('{ sales }').errors![0].message, /needs a selection/);
  assert.match(executeStoreQuery('mutation { x }').errors![0].message, /Only queries/);
  assert.match(executeStoreQuery('{ sales { revenue ').errors![0].message, /Unclosed|Expected/);
  assert.match(executeStoreQuery('').errors![0].message, /Send a query/);
});

test('numbers are stable for a moment in time and grow through the day', () => {
  assert.deepEqual(salesReport('WEEK', NOW), salesReport('WEEK', NOW));
  const morning = salesReport('TODAY', new Date('2026-11-18T08:00:00Z')).revenue;
  const evening = salesReport('TODAY', new Date('2026-11-18T20:00:00Z')).revenue;
  assert.ok(evening > morning);
});

test('store questions are recognised, other questions are not, and the range follows the words', () => {
  for (const q of ['How much did we sell this month?', 'show revenue for this week', 'top products by orders', 'our GraphQL sales API']) assert.ok(asksAboutStore(q), q);
  for (const q of ['how a rocket works', 'explain the order of operations', 'quiz me on planets', 'Draw an ER diagram for an online bookstore: customers, orders, books, authors and reviews', 'how do restaurants handle orders']) assert.ok(!asksAboutStore(q), q);
  assert.equal(rangeFromText('sales so far today'), 'TODAY');
  assert.equal(rangeFromText('this week'), 'WEEK');
  assert.equal(rangeFromText('last quarter'), 'QUARTER');
  assert.equal(rangeFromText('this year'), 'YEAR');
  assert.equal(rangeFromText('how much sales this time'), 'MONTH');
});
