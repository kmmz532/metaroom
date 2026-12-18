import test from 'node:test';
import assert from 'node:assert/strict';
import {parseChatInput,matchingChatCommands} from '../src/plugins/chat/chat-commands.js';
test('slash commands remain local and double slash escapes',()=>{
  assert.deepEqual(parseChatInput('/VIEW'),{kind:'command',name:'view',args:''});
  assert.deepEqual(parseChatInput('/say hello world'),{kind:'command',name:'say',args:'hello world'});
  assert.deepEqual(parseChatInput('//hello'),{kind:'chat',text:'/hello'});
  assert.deepEqual(parseChatInput('hello /world'),{kind:'chat',text:'hello /world'});
  assert.deepEqual(matchingChatCommands('/v',[{id:'view'},{id:'photo'}]),[{id:'view'}]);
  assert.deepEqual(matchingChatCommands('//v',[{id:'view'}]),[]);
});
