import test from 'node:test';
import assert from 'node:assert/strict';
import {holdProgress,HOLD_REVEAL_MS,HOLD_COMPLETE_MS} from '../src/ui/radial-hold.js';
test('secret hold is hidden for 300ms and fully charged after one second',()=>{
  assert.equal(holdProgress(0),0);
  assert.equal(holdProgress(HOLD_REVEAL_MS),0);
  assert.equal(holdProgress(650),.5);
  assert.equal(holdProgress(HOLD_COMPLETE_MS),1);
  assert.equal(holdProgress(3000),1);
});
