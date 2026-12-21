import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorldHost, createWorldReplica } from '../src/world/world-sharing.js';
import { createBaselineRuntime, DOOR_ID } from '../experiments/v2-baseline/device-state.js';

const wire = value => JSON.parse(JSON.stringify(value));
const request = (runtime, requestId, actionType = 'toggle', payload = null, expectedVersion = 0) => ({
  kind: 'world-action-request', requestId,
  action: { worldId: runtime.id, objectId: DOOR_ID, actionType, expectedVersion, payload }
});

test('host authority: members act, events sequence, duplicates replay without re-applying', () => {
  const runtime = createBaselineRuntime();
  const events = [];
  const host = createWorldHost(runtime, {
    members: new Set(['host', 'guest']),
    broadcast: event => events.push(wire(event))
  });
  assert.equal(host.request('stranger', request(runtime, 'r0')).code, 'not-a-member');
  const first = host.request('guest', request(runtime, 'r1'));
  assert.deepEqual(first, { kind: 'world-action-response', requestId: 'r1', ok: true, changed: true, sequence: 1 });
  assert.equal(runtime.read(DOOR_ID).state.open, true);
  // Same request delivered twice (retry / duplicate transport delivery).
  assert.deepEqual(host.request('guest', request(runtime, 'r1')), first);
  assert.equal(runtime.read(DOOR_ID).version, 1);
  assert.equal(events.length, 1);
  // Stale expectedVersion is refused and does not consume a sequence number.
  const stale = host.request('guest', request(runtime, 'r2', 'toggle', null, 0));
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'version-conflict');
  assert.equal(host.sequence, 1);
});

test('late joiner restores from snapshot then follows sequenced events', () => {
  const hostRuntime = createBaselineRuntime();
  const events = [];
  const host = createWorldHost(hostRuntime, {
    members: new Set(['host', 'guest']),
    broadcast: event => events.push(wire(event))
  });
  host.request('host', request(hostRuntime, 'a', 'set-open', true, 0));

  const replicaRuntime = createBaselineRuntime();
  const replica = createWorldReplica(replicaRuntime);
  assert.equal(replica.applyEvent(events[0]).code, 'snapshot-required');
  assert.equal(replica.applySnapshot(wire(host.joinSnapshot())).ok, true);
  assert.equal(replicaRuntime.read(DOOR_ID).state.open, true);

  host.request('guest', request(hostRuntime, 'b', 'toggle', null, 1));
  assert.equal(replica.applyEvent(events[1]).ok, true);
  assert.deepEqual(replicaRuntime.read(DOOR_ID), hostRuntime.read(DOOR_ID));
  // Duplicate event delivery is harmless.
  assert.equal(replica.applyEvent(events[1]).duplicate, true);
});

test('a sequence gap is reported instead of silently diverging', () => {
  const hostRuntime = createBaselineRuntime();
  const events = [];
  const host = createWorldHost(hostRuntime, {
    members: new Set(['host']),
    broadcast: event => events.push(wire(event))
  });
  const replica = createWorldReplica(createBaselineRuntime());
  assert.equal(replica.applySnapshot(wire(host.joinSnapshot())).ok, true);
  host.request('host', request(hostRuntime, 'a', 'toggle', null, 0));
  host.request('host', request(hostRuntime, 'b', 'toggle', null, 1));
  const gap = replica.applyEvent(events[1]); // event 1 lost in transit
  assert.equal(gap.ok, false);
  assert.equal(gap.code, 'sequence-gap');
  assert.equal(gap.expected, 1);
  assert.equal(replica.applyEvent(events[0]).ok, true);
  assert.equal(replica.applyEvent(events[1]).ok, true);
});
