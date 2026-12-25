import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AvatarEntity } from 'metaroom/player/avatar-entity.js';
import { createBody } from '../plugins/ai-companion/body.js';
import { addressed, cleanCompanionName } from '../plugins/ai-companion/net.js';
import { cleanReachMotion } from '../plugins/night-hotel/interaction-motion.js';
import { receiveState, transmit } from './hosted-state.mjs';

const bodyOf = () => createBody({ id: 'ai', scene: new THREE.Scene(), player: { group: new THREE.Group() }, renderer: null, models: [], onStep() {} });
const world = { boxes: () => [], bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 } };
const reach = { position: [1.23456789, 1.1, -38.7654321], mode: 'unlock', prop: 'K', normal: [0.123456789, 0, 0.992361234] };
const hotel = { room: 'night-hotel', hotelHidden: false, hotelHeld: 'K', hotelLight: true, hotelLightDraw: 1, hotelBeam: false, hotelFear: 0.75, hotelGaze: 1 };

test('the companion body is an AvatarEntity with no participant', () => {
  const body = bodyOf();
  assert.ok(body.entity instanceof AvatarEntity);
  assert.equal(body.avatarEntity, body.entity);
  assert.equal(body.record.entity, body.entity);
  assert.equal(body.entity.participantId, null);
  assert.equal(body.entity.character.actor.position, body.record.position);
  body.dispose();
  assert.equal(body.entity.disposed, true);
});

test('the companion state survives the same wire format as a player', () => {
  const record = { position: { x: 12.3456789, y: 0, z: -345.678901 }, heading: 1.23456789, action: { ...hotel, id: 'hotel-reach', params: reach, expression: 'joy', look: [0.1, 0.2], blink: true, steps: 12345, t: 0.4567, blend: 1, tuck: 0, floor: false } };
  const net = transmit(record, {
    pose: [0, 1, 1, 0, 0.123, 0.456, 0.789, 12.345],
    send: (action, raw) => ({ ...action, hotelReach: cleanReachMotion(raw.params) }),
    extend: (action, raw) => ({ ...action, room: raw.room, params: { ...action.params, ...cleanReachMotion(raw.hotelReach) } })
  });
  assert.deepEqual([net.pose[1], net.action.steps, net.action.t, net.action.id, net.action.expression, net.action.room], [1, 12345, 0.4567, 'hotel-reach', 'joy', 'night-hotel']);
  assert.ok(Math.abs(net.p[2] + 345.679) < 1e-6);
  assert.deepEqual([net.action.params.position, net.action.params.mode, net.action.params.prop], [[1.235, 1.1, -38.765], 'unlock', 'K']);
  assert.ok(Math.abs(net.action.params.normal[2] - 0.992) < 0.001);
});

test('broken companion states from the network are rejected or stripped', () => {
  for (const raw of [{}, { p: [0, 0, 0] }, { p: [0, 0, 0, 'a'] }, { p: [0, 0, 99999, 0] }]) assert.equal(receiveState(raw), null);
  const net = receiveState({ p: [0, 0, 0, 0], pose: [9], action: { id: 'unknown', expression: 5, steps: 1.5, params: { position: ['a', 0, 0] } } });
  assert.deepEqual([net.pose, net.action.id, net.action.expression, net.action.steps, net.action.params.position, net.action.look], [null, null, null, undefined, undefined, [0, 0]]);
  assert.deepEqual([cleanCompanionName(5), cleanCompanionName(' ミ\u0000ナ ')], ['', 'ミナ']);
});

test('a guest shows the companion where the host moved it', async () => {
  const host = bodyOf();
  const guest = bodyOf();
  await Promise.all([host.setAvatar(null), guest.setAvatar(null)]);
  const friend = { position: new THREE.Vector3(6, 0, 3), yaw: 0 };
  host.update(0, { place: true, friend: { position: new THREE.Vector3(), yaw: 0 } }, world);
  let net;
  for (let i = 0; i < 240; i++) {
    host.update(1 / 60, { friend, goal: friend.position, reach: 1.6, action: { room: 'room' } }, world);
    if (i % 6 === 0) net = transmit(host.record, { pose: host.pose(), time: (i * 1000) / 60 });
    guest.follow(1 / 60, net, true);
  }
  assert.ok(host.record.position.distanceTo(friend.position) < 1.8);
  assert.ok(guest.record.position.distanceTo(host.record.position) < 0.1);
  assert.ok(guest.isVisible());
});

test('in a room with other people only messages that call the AI are heard', () => {
  assert.equal(addressed('ついてきて', false), 'ついてきて');
  for (const text of ['待って', 'mainを見て', 'AIRの話', 'said hello']) assert.equal(addressed(text, true), null, text);
  assert.equal(addressed('AI、ついてきて', true), 'ついてきて');
  assert.equal(addressed('AIくん 待って', true), '待って');
  assert.equal(addressed('ねえAI、鍵を探して', true), 'ねえ、鍵を探して');
});

test('a chair request approaches, sits, synchronizes posture and releases the seat after rising',async()=>{
 const host=bodyOf(),guest=bodyOf();
 await Promise.all([host.setAvatar(null),guest.setAvatar(null)]);
 const friend={position:new THREE.Vector3(0,0,0),yaw:0};
 const intent={friend,action:{room:'room'}};
 host.update(0,{...intent,place:true},world);
 const seat={x:2,wz:1,seatY:.45,faceYaw:0};
 assert.equal(host.sit(seat),true);
 for(let i=0;i<600&&host.seatStatus()!=='done';i++)host.update(1/60,intent,world);
 assert.equal(host.seatStatus(),'done');
 assert.equal(host.record.seated,1);
 const net=transmit(host.record,{pose:host.pose()});
 assert.equal(net.pose[0],1);
 guest.follow(1/60,net,true);
 assert.equal(guest.record.seated,1);
 host.stand();
 for(let i=0;i<120;i++)host.update(1/60,intent,world);
 assert.equal(host.record.seated,0);assert.equal(host.seat,null);
 assert.equal(host.sit(seat),true);
});
test('custom names can address the companion without matching unrelated prefixes',()=>{
 assert.equal(addressed('ミナちゃん、椅子に座って',true,'ミナ'),'椅子に座って');
 assert.equal(addressed('Mina, sit down',true,'Mina'),'sit down');
 assert.equal(addressed('Minato, hello',true,'Mina'),null);
 assert.equal(addressed('AI、ついてきて',true,'ミナ'),'ついてきて');
});


test('host and guest companions use the same remote pose context for fear tremor', async () => {
  const seen = [];
  const make = () => createBody({
    id: 'ai', scene: new THREE.Scene(), renderer: null, models: [], onStep() {},
    player: { group: new THREE.Group(), applyPose: (_phase, _walk, _run, _sprint, _sit, _dt, pose) => seen.push(pose.tremor),
      remotePoseContext: (pose, action) => ({ ...pose, tremor: action.hotelFear ?? 0 }) }
  });
  const host = make(), guest = make();
  await Promise.all([host.setAvatar(null), guest.setAvatar(null)]);
  host.update(1 / 60, { place: true, action: hotel }, world);
  const net = transmit(host.record, { pose: host.pose(), extend: (action, raw) => ({ ...action, hotelFear: raw.hotelFear }) });
  guest.follow(1 / 60, net, true);
  assert.deepEqual(seen, [hotel.hotelFear, hotel.hotelFear]);
  host.update(1 / 60, { action: { room: 'night-hotel' } }, world);
  assert.equal(seen.at(-1), 0);
  host.dispose();
  guest.dispose();
});
