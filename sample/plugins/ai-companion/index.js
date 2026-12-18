// AIの仲間。プレイヤーについて歩き、チャットの指示に従い、ゲームにも参加する。
// 行動はルールで実行し、会話がオンなら端末内のモデルが登録済みツールを選ぶ。
//
// ゲームは登録先 ai-game に次を登録して対応する（night-hotel/companion-game.js が例）
//   active(): 今そのゲームの中か / paused(): 一時停止中か
//   update(body, order, dt, { auto, people }): 仲間の動き（body.js の intent）に { order, say } を加えて返す。auto は指示なしで次の部屋への扉を開けるか
//   world(): { boxes(), bounds }（避ける箱と歩ける範囲） / leave(id): 参加を取りやめる
//   calm(): 危険がなく、遠回しな頼み方にも応じてよいか（省略可）
//   situation(): 会話モデルに渡す状況。[言語ファイルのキー, 値] の配列
import { createAvatarSession } from 'metaroom/avatar/avatar-session.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { createBody } from './body.js';
import { createBrain } from './brain.js';
import { deleteModel } from './model.js';
import { addressed, cleanCompanionName, packState, readState, SEND_SECONDS, STALE_SECONDS } from './net.js';
import { cleanReply, readOrder } from './orders.js';
import { availableTools, parseAgentOutput } from './agent-tools.js';
import { createTricks, EMOTES, readTrick } from './tricks.js';
import { createActionPlan } from './action-plan.js';
import { buildMessages, examples, TOOL_SPECS } from './tool-specs.js';
import { createStyle, DEFAULT_STYLE, ROAM_RADIUS, STYLES } from './style.js';
import { openCustomizeDialog } from 'metaroom/plugins/avatar-customize/dialog.js';
import { readCustomValue } from 'metaroom/avatar/avatar-customize.js';
import { findPath } from './path.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const ID = 'ai-companion';
const HISTORY = 6;
// 場所ごとの説明。ゲーム中はゲームの situation() を使う
const PLACES = { room: 'aiCompanion.prompt.lobby', garden: 'aiCompanion.prompt.garden' };
const MOOD_SECONDS = 4;
// 発言に合わせる表情
const MOODS = {
  joy: ['found', 'sideKey', 'safe', 'complete', 'back'],
  surprised: ['warning', 'rebound', 'chase'],
  sad: ['failed', 'down', 'notFound']
};
const moodOf = (key) => Object.keys(MOODS).find((mood) => MOODS[mood].includes(key));
const moodOfReply = (text) =>
  /ごめん|悲し|残念|怖|こわ|sorry|sad|scared/i.test(text) ? 'sad' : /ありがと|嬉し|うれし|楽し|よかった|やった|大丈夫|thank|glad|great|fun/i.test(text) ? 'joy' : undefined;
const BOX = 'legacy';
const CUSTOM = 'custom';

export default function aiCompanion({ avatars = [], seats=()=>[], prefPrefix = 'sample:ai-companion:' } = {}) {
  return {
    id: ID,
    requires: ['chat', 'multiplayer'],
    setup(context) {
      const { t, hooks, player, showToast } = context;
      const chat = context.plugin('chat');
      const mp = context.plugin('multiplayer');
      context.defineRegistry('ai-game');
      context.defineRegistry('ai-action');
      const actions=context.registry('ai-action');
      const games = context.registry('ai-game');
      const currentGame = () => games.values().find((game) => game.active()) ?? null;

      const pref = (name) => prefPrefix + name;
      let enabled = loadPref(pref('enabled'), false);
      let talk = loadPref(pref('talk'), false);
      let face = loadPref(pref('face'), true);
      let auto = loadPref(pref('auto'), false);
      let companionName=cleanCompanionName(loadPref(pref('name'),''));
      const displayName=()=>companionName||t('aiCompanion.name');
      let customValues=loadPref(pref('customization'),{},v=>v&&typeof v==='object'&&!Array.isArray(v));
      let receivedProfile=null;
      // 一覧にない値（外した標準アバターなど）は、最初のアバターにする
      const choices = { ...Object.fromEntries(avatars.map((a) => [a.id, a.name ?? a.id])), [BOX]: t('aiCompanion.avatar.box') };
      let choice = loadPref(pref('avatar'), avatars[0]?.id ?? BOX, (id) => id === CUSTOM || id in choices);
      const session = createAvatarSession({ dbName: 'metaroom-sample-ai-companion', cookieName: 'metaroom_sample_ai_companion' });

      let body = null;
      let game = null;
      let order = 'follow';
      // ゲームの外での動き方（style.js）
      let lobby = DEFAULT_STYLE, roamWait = 0, freeClock = 10, restClock = 0;
      const style = createStyle();
      let area = null;
      let history = [];
      let requestVersion=0,queued=null,thinking=false;
      function cancelAgent(){requestVersion++;queued=null;plan.cancel();}
      let mood;
      let moodTime = 0;
      const models = [...avatars];
      const brain = createBrain({
        onStatus(status) {
          if (status !== 'off') showToast(t(`aiCompanion.model.${status}`));
          if (status === 'unsupported' || status === 'failed') setTalk(false);
        }
      });

      // 仲間を動かすのは、1人のときは自分、ルームではホスト。ほかの参加者は、届いた姿（guest）を表示する
      const leads = () => !mp.isConnected() || mp.isHost();
      const crowded = () => mp.isConnected() && mp.members().some((id) => id !== mp.selfId());
      const send = (kind, data) => {
        if (crowded()) hooks.emit('multiplayer:send', `${ID}:${kind}`, data);
      };
      const show = (text, shown) => {
        chat.overlay.show({ name: shown===guest?.body?(guest.name||t('aiCompanion.name')):displayName(), text, kind: 'chat' });
        if (shown?.isVisible()) chat.bubbles.show(ID, text, shown.overhead);
      };
      const say = (text, nextMood) => {
        if (!text || !body) return;
        mood = nextMood;
        moodTime = MOOD_SECONDS;
        show(text, body);
        send('say', { text });
      };

      // ---- アバター ----
      let files = 0;
      const addFile = (blob) => {
        const id = `file-${++files}`;
        models.push({ id, url: URL.createObjectURL(blob) });
        return id;
      };
      async function customModel() {
        const saved = await session.load();
        const entry = saved?.entries[0];
        return entry ? addFile(entry.blob) : null;
      }
      async function showAvatar() {
        if (!body) return;
        const target = body;
        try {
          let model = choice === CUSTOM ? await customModel() : choice;
          if (choice === CUSTOM && !model) {
            choice = avatars[0]?.id ?? BOX;
            savePref(pref('avatar'), choice);
            model = choice;
          }
          await target.setAvatar(model === BOX ? null : model,customValues[choice]??null);
        } catch (error) {
          console.error('AI companion avatar failed', error);
          showToast(t('aiCompanion.avatar.failed'));
          if (body === target && !target.isVisible()) await target.setAvatar(null);
        }
      }
      function setName(value){
        companionName=cleanCompanionName(value);savePref(pref('name'),companionName);
        if(body&&leads())chat.bubbles.setName(ID,displayName(),body.overhead);
      }
      let editingAvatar=null;
      function customizeAvatar(){
        const target=body,original=target?.customization,id=choice;
        if(!original||!leads()||!target.isVisible())return;
        const avatar={name:displayName(),get customization(){return body===target&&choice===id&&target.customization===original?editor:null;}};
        const editor={definition:original.definition,get value(){return original.value;},set(value){
          if(avatar.customization!==editor)return;
          original.set(value);customValues={...customValues,[id]:original.value};savePref(pref('customization'),customValues);
        }};
        context.dialog.closeDialog();
        const valid=()=>avatar.customization===editor&&leads()&&target.isVisible();
        const focus=()=>valid()?target.viewTarget():null;
        const rotate=(dx,dy)=>hooks.emit('look:rotate',{dx,dy});
        if(openCustomizeDialog({dialog:context.dialog,t,avatar,view:player.view,rotate,target:focus})){
          editingAvatar=valid;
          context.dialog.onDialogClose(()=>{editingAvatar=null;context.app.settings.open();});
        }
      }
      function setAvatar(id) {
        choice = id;
        savePref(pref('avatar'), id);
        void showAvatar();
      }
      const picker = Object.assign(document.createElement('input'), { type: 'file', accept: '.vrm' });
      picker.addEventListener('change', async () => {
        const file = picker.files[0];
        picker.value = '';
        if (!file) return;
        try {
          await session.save([{ path: file.name, name: file.name, guid: '', blob: file }], []);
          setAvatar(CUSTOM);
        } catch (error) {
          console.error('AI companion avatar could not be stored', error);
          showToast(t('aiCompanion.avatar.failed'));
        }
      });

      // ---- オンとオフ ----
      const makeBody = () => {
        const made = createBody({
          id: ID,
          scene: context.scene,
          camera: context.camera,
          player,
          renderer: context.renderer,
          remoteContext: (pose, action) => hooks.applyFilters('player:remote-pose-context', pose, action),
          models,
          onStep(run, side) {
            if (!made.isVisible()) return;
            const d = Math.hypot(made.record.position.x - player.group.position.x, made.record.position.z - player.group.position.z);
            hooks.emit('multiplayer:footstep', run, side, { gain: 0.6 / (1 + d * d * 0.15), pan: 0 });
          }
        });
        return made;
      };
      function start() {
        if (body) return;
        order = 'follow';
        lobby = DEFAULT_STYLE;
        style.reset();
        history = [];
        body = makeBody();
        chat.bubbles.setName(ID, displayName(), body.overhead);
        void showAvatar();
        if (talk) brain.start();
      }
      function stop() {
        cancelAgent();
        if (!body) return;
        if (body.isVisible()) send('state', null);
        game?.leave(ID);
        game = null;
        chat.bubbles.remove(ID);
        body.dispose();
        body = null;
        brain.stop();
      }
      function setEnabled(value) {
        enabled = value;
        savePref(pref('enabled'), value);
        if (value) start();
        else stop();
      }
      function setTalk(value) {
        talk = value;
        savePref(pref('talk'), value);
        if (!value) {
          cancelAgent();
          if (brain.status() !== 'off') brain.stop();
        } else if (body) brain.start();
      }

      async function removeModel() {
        setTalk(false);
        try {
          const count = await deleteModel();
          showToast(t(count ? 'aiCompanion.model.deleted' : 'aiCompanion.model.none'));
        } catch (error) {
          console.error('AI companion model could not be deleted', error);
          showToast(t('aiCompanion.model.deleteFailed'));
        }
      }

      // 近づくと、AIの仲間の設定を開ける（参加者の設定と同じ案内ボタン）
      context.register('interactable', 'ai-companion', {
        action: () =>
          body?.isVisible()
            ? {
                target: body.record.position,
                reach: 1.2,
                verb: t('aiCompanion.settings.open'),
                name: displayName(),
                opensUi: true,
                run: () => {
                  context.app.settings.show('ai-companion');
                  context.app.settings.open();
                }
              }
            : null
      });
      context.settings.addSection({
        id: 'ai-companion',
        order: 90,
        icon: 'robot',
        label: t('aiCompanion.settings.section'),
        items: () => [
          { type: 'toggle', label: t('aiCompanion.settings.enabled'), note: t('aiCompanion.settings.enabledNote'), value: () => enabled, set: setEnabled },
          {type:'text',label:t('aiCompanion.settings.name'),value:()=>companionName,placeholder:t('aiCompanion.name'),maxLength:24,set:setName},
          {
            type: 'select',
            label: t('aiCompanion.settings.avatar'),
            options: { ...choices, ...(choice === CUSTOM && { [CUSTOM]: t('aiCompanion.avatar.custom') }) },
            value: () => choice,
            set: setAvatar
          },
          { type: 'button', label: t('aiCompanion.settings.file'), button: t('aiCompanion.settings.choose'), run: () => picker.click() },
          {type:'button',label:t('aiCompanion.settings.customize'),button:t('avatarCustomize.menu'),disabled:()=>!body?.customization||!body.isVisible()||!leads(),run:customizeAvatar},
          {
            type: 'toggle',
            label: t('aiCompanion.settings.auto'),
            note: t('aiCompanion.settings.autoNote'),
            value: () => auto,
            set: (value) => savePref(pref('auto'), (auto = value))
          },
          {
            type: 'toggle',
            label: t('aiCompanion.settings.face'),
            note: t('aiCompanion.settings.faceNote'),
            value: () => face,
            set: (value) => savePref(pref('face'), (face = value))
          },
          { type: 'toggle', label: t('aiCompanion.settings.talk'), note: t('aiCompanion.settings.talkNote'), value: () => talk, set: setTalk },
          {
            type: 'button',
            label: t('aiCompanion.settings.delete'),
            note: t('aiCompanion.settings.deleteNote'),
            button: t('aiCompanion.settings.deleteButton'),
            run: removeModel
          }
        ]
      });

      // ---- 指示と会話 ----
      const present = () => Boolean(body) && leads();
      // 明示的な相手がいなければ、活動中の参加者を選ぶ
      let leader = null;
      let automaticLeader = null;
      let leaderUntil = 0;
      function setLeader(id) {
        leader = id;
        leaderUntil = activityClock + 5;
        if (id) automaticLeader = id;
      }
      let attention = null;
      let attentionTime = 0;
      const activity = new Map();
      let activityClock = 0;
      function chooseLeader(list, dt) {
        activityClock += dt;
        for (const { id, position } of list) {
          const old = activity.get(id);
          if (!old || Math.hypot(position.x - old.x, position.z - old.z) > 0.35) {
            activity.set(id, { x: position.x, z: position.z, time: activityClock });
          }
        }
        for (const id of activity.keys()) if (!list.some(p => p.id === id)) activity.delete(id);
        const current = list.find(p => p.id === automaticLeader);
        if (current && activityClock - activity.get(current.id).time < 5) return;
        const active = list.filter(p => activityClock - activity.get(p.id).time < 3);
        active.sort((a, b) => Math.hypot(a.position.x - body.record.position.x, a.position.z - body.record.position.z) - Math.hypot(b.position.x - body.record.position.x, b.position.z - body.record.position.z));
        automaticLeader = active[0]?.id ?? current?.id ?? list[0]?.id;
      }
      function people(dt = 0) {
        const here = player.areas.currentId() ?? null;
        const self = { id: mp.selfId() ?? 'local', position: player.group.position, yaw: player.group.rotation.y, emote: player.emote.id, height: player.avatar.height };
        const others = mp.isConnected()
          ? mp.remoteStates().filter(({ action }) => (action?.area ?? null) === here)
            .map(({ id, position, heading, action, avatarHeight }) => ({ id, position, yaw: heading, emote: action?.id ?? null, height: avatarHeight }))
          : [];
        const list = [self, ...others];
        if (dt > 0) chooseLeader(list, dt);
        if (dt > 0 && leader && (!list.some(p => p.id === leader) || (order === 'follow' && !tricks.busy() && activityClock >= leaderUntil && activityClock - activity.get(leader).time >= 5 && automaticLeader !== leader && activityClock - (activity.get(automaticLeader)?.time ?? -Infinity) < 3))) leader = null;
        const preferred = list.some(p => p.id === leader) ? leader : automaticLeader;
        const at = list.findIndex(({ id }) => id === preferred);
        return at > 0 ? [list[at], ...list.slice(0, at), ...list.slice(at + 1)] : list;
      }
      const tricks = createTricks({ durationOf: (id) => player.resolveEmote(id)?.duration ?? 0 });
      function give(next) {
        tricks.cancel();
        if(next!=='wait')body?.stand();
        if (STYLES.includes(next)) {
          lobby = next;
          style.reset();
          roamWait = 0;
        }
        order = next === 'wait' ? 'wait' : STYLES.includes(next) ? 'follow' : next;
        say(t(`aiCompanion.order.${next}.reply`));
      }
      // Model tools are registered capabilities with runtime availability.
      let trickFailed=false;
      // 会話モデルが選んだ行動は、結果をモデルに返し、モデル自身の言葉で話させる
      const plan=createActionPlan({registry:actions,
        onFailure:ended=>{if(ended?.call)followUp(ended,'failed');else say(t('aiCompanion.say.cannotAct'));},
        onComplete:ended=>{if(ended?.call)followUp(ended,'done');}});
      function followUp({call,version},result){
        if(!talk||brain.status()!=='ready'||version!==requestVersion||queued)return;
        queued={followUp:{call,result},sender:null,version};
        void drainAgent();
      }
      const waitHandle=(seconds)=>({poll:dt=> (seconds-=dt)<=0?'done':'running'});
      const allowedOrder=id=>present()&&(id==='follow'||id==='wait'||(STYLES.includes(id)?!currentGame():Boolean(currentGame())));
      for(const id of ['follow','wait','search','open','hide'])context.register('ai-action',id,{
        ...TOOL_SPECS[id],available:()=>allowedOrder(id),
        execute:(args,{sender,hasNext})=>{
          const playing=currentGame(),before=playing?.progress?.(ID);
          setLeader(sender);give(id);
          if(id==='wait')return args.seconds!==undefined||hasNext?waitHandle(args.seconds??3):true;
          if(id==='follow')return hasNext?{poll:()=>Math.hypot(body.record.position.x-people()[0].position.x,body.record.position.z-people()[0].position.z)<1.85?'done':'running'}:true;
          return {poll:()=>{
            const now=playing?.progress?.(ID);
            if(!now||now.down)return 'failed';
            if(now.terminal)return id==='open'&&now.phase==='complete'?'done':'failed';
            if(id==='open')return now.room!==before?.room?'done':order!=='open'&&!now.busy&&now.phase!=='opening'?'failed':'running';
            if(id==='search')return now.ready&&!now.busy?'done':order!=='search'&&!now.busy?'failed':'running';
            if(id==='hide')return now.hidden?'done':'running';
            return 'failed';
          },cancel:()=>{if(order===id)order='follow';}};
        }
      });
      // self は AI が自分から始めた行動。頼まれたときの返事と終わりの発言を出さない
      let selfTrick=false;
      function doTrick(trick,sender,self=false){
        const playing=currentGame(),gesture=EMOTES.includes(trick.id);
        if(playing&&!(gesture&&playing.calm?.()))return false;
        tricks.cancel();trickFailed=false;body?.stand();
        if(!tricks.start(trick))return false;
        setLeader(sender);
        selfTrick=self;
        if(!self)say(t(`aiCompanion.trick.${gesture?'emote':trick.id}`),'joy');
        return true;
      }
      function startTrick(trick,sender,self=false){
        let started=false;
        const begin=()=>{started=doTrick(trick,sender,self);return started;};
        if(body.seat)body.stand();else if(!begin())return false;
        return {poll:()=>{
          if(!started){if(body.seat)return 'running';if(!begin())return 'failed';}
          return trickFailed?'failed':tricks.busy()?'running':'done';
        },cancel:()=>tricks.cancel()};
      }
      for(const id of ['circle','spin','jump','wander'])context.register('ai-action',id,{
        ...TOOL_SPECS[id],available:()=>present()&&!currentGame(),
        execute:(args,{sender,quiet})=>startTrick({id,...args},sender,quiet)
      });
      context.register('ai-action','emote',{
        ...TOOL_SPECS.emote,
        available:()=>present()&&(!currentGame()||currentGame()?.calm?.()),
        execute:({name},{sender,quiet})=>startTrick({id:name,count:1},sender,quiet)
      });
      function occupied(seat){
        const close=p=>Math.hypot(p.x-seat.x,p.z-seat.wz)<.45;
        return Boolean(player.sitState.active&&close(player.group.position)||mp.isSeatOccupied(seat));
      }
      const chairCandidates=()=>seats().filter(s=>!occupied(s));
      // おまかせで歩き回る間に、ときどき自分から何かをする
      function freeAction(dt){
        if(restClock){
          if((restClock-=dt)<=0){restClock=0;body.stand();}
          return;
        }
        if((freeClock-=dt)>0||!tricks.roaming())return;
        freeClock=8+Math.random()*7;
        // 会話モデルがあれば、話すか何をするかをモデル自身に決めさせる
        if(talk&&brain.status()==='ready'&&!thinking&&!queued){
          queued={text:t('aiCompanion.prompt.free'),sender:null,version:requestVersion,self:true};
          void drainAgent();return;
        }
        const roll=Math.random();
        if(roll<.3){
          const at=body.record.position,chair=chairCandidates().find(s=>Math.hypot(s.x-at.x,s.wz-at.z)<ROAM_RADIUS);
          if(chair&&body.sit(chair)){tricks.cancel();restClock=12+Math.random()*14;}
        }else if(roll<.55)tricks.play(['wave','cheer','clap'][Math.floor(Math.random()*3)]);
        else if(roll<.75){tricks.cancel();tricks.start({id:Math.random()<.5?'jump':'spin'});}
      }
      function startSit(sender,self=false){
        if(currentGame()||!body?.isVisible())return false;
        if(body.seatStatus()==='done'&&!occupied(body.seat))return true;
        const at=body.record.position,world={boxes:player.areas.colliders(),bounds:player.areas.bounds()};
        const candidates=chairCandidates().sort((a,b)=>Math.hypot(a.x-at.x,a.wz-at.z)-Math.hypot(b.x-at.x,b.wz-at.z));
        const seat=candidates.find(s=>{
          const yaw=s.approachYaw??s.faceYaw,front={x:s.x+Math.sin(yaw)*.42,z:s.wz+Math.cos(yaw)*.42};
          return findPath(at,front,{...world,done:p=>Math.hypot(p.x-front.x,p.z-front.z)<.18})!==null;
        });
        if(!seat||!body.sit(seat))return false;
        tricks.cancel();setLeader(sender);order='wait';if(!self)say(t('aiCompanion.trick.sit'));
        return {poll:()=>occupied(seat)?'failed':body?.seatStatus()??'failed',cancel:()=>body?.stand()};
      }
      context.register('ai-action','sit',{...TOOL_SPECS.sit,available:()=>present()&&!currentGame()&&chairCandidates().length>0,execute:(_args,{sender,quiet})=>startSit(sender,quiet)});
      context.register('ai-action','stand',{...TOOL_SPECS.stand,available:()=>present()&&!currentGame(),execute:()=>{body.stand();return {poll:()=>!body.seat?'done':'running'};}});
      hooks.filter('player:seat-occupied',(value,seat)=>{
        const actor=leads()?body:guest?.body;
        return value||Boolean(actor?.isVisible()&&actor.record.seated>.3&&Math.hypot(actor.record.position.x-seat.x,actor.record.position.z-seat.wz)<.45);
      });
      function fallback(text,sender){
        const playing=currentGame(),calm=playing?.calm?.()??true;
        if(!playing&&/(椅子|いす|イス|chair|seat).{0,12}(座|すわ|sit)|^(?:座|すわ)って(?:みて)?[。！!]*$|\bsit down\b/i.test(text)&&!/ないで|なくて|don't|do not/i.test(text)){
          const offered=availableTools(actions);if(!plan.start([{tool:'sit',args:{}}],offered,{sender,valid:()=>present()&&!currentGame()}))say(t('aiCompanion.say.cannotAct'));return true;
        }
        if(!playing&&/立って|立ち上がって|\bstand up\b/i.test(text)&&!/ないで|なくて|don't|do not/i.test(text)){body.stand();return true;}
        const trick=readTrick(text);
        if(trick){
          const call=EMOTES.includes(trick.id)?{tool:'emote',args:{name:trick.id}}:{tool:trick.id,args:trick.id==='wander'?{}:{count:trick.count}};
          if(!plan.start([call],availableTools(actions),{sender,valid:()=>present()&&currentGame()===playing&&(!playing||playing.calm?.())}))say(t('aiCompanion.trick.later'));
          return true;
        }
        const next=readOrder(text,{calm});
        if(next&&allowedOrder(next)){setLeader(sender);give(next);return true;}
        return false;
      }
      // 直近に話した文。同じことを繰り返さないために使う
      const spoken=[];
      const plainText=text=>text.replace(/[\s、。！？!?…〜ー,.]/g,'');
      function repeats(text){
        const plain=plainText(text);
        return Boolean(plain)&&spoken.some(line=>line===plain||line.startsWith(plain.slice(0,8))&&plain.length>=8);
      }
      function remember(text){
        spoken.push(plainText(text));
        if(spoken.length>8)spoken.shift();
      }
      async function drainAgent(){
        if(thinking)return;
        thinking=true;
        try{
          while(queued){
            const {text,sender,version,self,followUp:after}=queued;queued=null;
            if(!present()||!talk||brain.status()!=='ready')continue;
            const playing=currentGame(),here=player.areas.currentId();
            const facts=(playing?.situation()??[PLACES[here]?[PLACES[here]]:['aiCompanion.prompt.area',{area:here??'-'}]]).map(([key,values])=>t(key,values));
            // 自分から動くときは、今の歩き回りや追従と重なるツールを見せない
            const offered=availableTools(actions).filter(tool=>!(self||after)||!['wander','follow','wait','stand'].includes(tool.name));
            const prompt=buildMessages({shots:examples(t),system:t('aiCompanion.prompt.system'),now:t('aiCompanion.prompt.now'),name:displayName(),facts,tools:after?[]:offered,history:after?[...history.slice(-HISTORY),{role:'tool',content:JSON.stringify({tool:after.call.tool??after.call.steps?.map(s=>s.tool),result:after.result})}]:history.slice(-HISTORY),text:after?null:text});
            let raw=await brain.reply(prompt.messages,{structured:true,tools:prompt.tools});
            // 直近と同じ返事なら、揺らぎを大きくして1回だけ作り直す
            const first=parseAgentOutput(raw);
            if(first?.reply&&repeats(cleanReply(first.reply)))raw=await brain.reply(prompt.messages,{structured:true,tools:prompt.tools,temperature:.9});
            if(version!==requestVersion||!present()||!talk||here!==player.areas.currentId()||playing!==currentGame()||sender&&!people().some(p=>p.id===sender))continue;
            const call=parseAgentOutput(raw);
            if(after){if(call?.reply){const reply=cleanReply(call.reply);if(reply&&!repeats(reply)){say(reply,moodOfReply(reply));remember(reply);history.push({role:'assistant',content:JSON.stringify({reply})});}}continue;}
            if(call?.tool||call?.steps){
              const accepted=plan.start(call.steps??[call],offered,{sender,self,quiet:true,call,version,valid:()=>version===requestVersion&&present()&&talk&&here===player.areas.currentId()&&playing===currentGame()&&(!playing||!playing.progress?.(ID)?.danger)&&(!sender||people().some(p=>p.id===sender))});
              if(!accepted&&!self)say(t('aiCompanion.say.cannotAct'));
              if(self){if(accepted)history.push({role:'assistant',content:JSON.stringify(call)});}
              else history.push({role:'user',content:text},{role:'assistant',content:accepted?JSON.stringify(call):JSON.stringify({reply:t('aiCompanion.say.cannotAct')})});
            }else if(call?.reply){
              // Keep explicit offline commands working if the model only talks.
              if(!self&&!/してから|したら|その後|次に|\bthen\b|\bafter\b/i.test(text)&&fallback(text,sender))continue;
              const reply=cleanReply(call.reply);
              if(self){if(reply&&!repeats(reply)){say(reply,moodOfReply(reply));remember(reply);history.push({role:'assistant',content:JSON.stringify({reply})});}continue;}
              say(reply||t('aiCompanion.say.unclear'),moodOfReply(reply)??moodOfReply(text));if(reply)remember(reply);
              history.push({role:'user',content:text},{role:'assistant',content:JSON.stringify({reply})});
            }else if(!self&&!fallback(text,sender)){
              console.warn('AI companion: unrecognized model output',raw);
              say(t('aiCompanion.say.unclear'));
            }
            history=history.slice(-HISTORY);
          }
        }catch(error){console.warn('AI companion inference failed',error);}
        finally{thinking=false;}
      }
      hooks.on('chat:send', (text) => hear(text, mp.selfId() ?? 'local'));
      hooks.filter('chat:receive', (shown, sender) => {
        if (shown) hear(shown.text, sender);
        return shown;
      });
      function hear(said,sender){
        if(!present())return;
        const text=addressed(said,crowded(),companionName)?.trim();
        if(!text||!people().some(p=>p.id===sender))return;
        attention = sender;
        attentionTime = 4;
        cancelAgent();
        // Emergency orders must not wait for a language model.
        const direct=readOrder(text);
        if((direct==='wait'||direct==='hide')&&currentGame()&&!currentGame()?.calm?.()||direct==='wait'&&/^(止まって|待って|まって|stop|wait)[。！!\s]*$/i.test(text)){
          if(allowedOrder(direct)){setLeader(sender);give(direct);}return;
        }
        if(talk&&brain.status()==='ready'){
          queued={text:text.slice(0,500),sender,version:requestVersion};
          void drainAgent();return;
        }
        if(!fallback(text,sender))say(t(brain.status()==='loading'?'aiCompanion.say.loading':'aiCompanion.say.help'));
      }
      const icons = { follow: 'person-walking', wait: 'hand', wander: 'shoe-prints', auto: 'wand-magic-sparkles', search: 'magnifying-glass', open: 'door-open', hide: 'eye-slash' };
      context.menu.add('root', () => ({
        label: displayName(),
        icon: 'robot',
        order: 65,
        visible: present,
        children: () =>
          Object.entries(icons)
            .filter(([id]) => (currentGame() ? !['wander', 'auto'].includes(id) : STYLES.includes(id)))
            .map(([id, icon]) => ({ label: t(`aiCompanion.order.${id}`), icon, active: currentGame() ? order === id : lobby === id, run: () => {
              cancelAgent();
              leader = null;
              give(id);
            } }))
      }));

      // ---- 毎フレーム ----
      const visible = () => Boolean(body?.isVisible() || guest?.body.isVisible());
      hooks.filter('render:rate', (rate) => (visible() ? Math.max(rate, 30) : rate));
      hooks.on('player:update', frame);
      // 画面が裏にある間も、ホストの仲間はほかの参加者と一緒に動き続ける
      hooks.on('simulation:tick', (dt) => {
        if (document.hidden && crowded()) frame(Math.min(dt, 0.25));
      });
      function frame(dt) {
        if(editingAvatar&&!editingAvatar())context.dialog.closeDialog();
        updateGuest(dt);
        if (!body) return;
        if (!leads()) {
          if (body.isVisible()) {
            body.hide();
            showToast(t('aiCompanion.guest'));
          }
          cancelAgent();game = null;
          return;
        }
        game = currentGame();
        if (game?.paused()) return;
        const { areas } = player;
        const here = areas.currentId() ?? null;
        const moved = here !== area;
        area = here;
        if(moved){cancelAgent();body.stand();}
        else plan.tick(dt);
        if(body.seat&&occupied(body.seat))body.stand();
        if (moved) { activity.clear(); automaticLeader = leader = null; attention = null; attentionTime = 0; seenEmotes.clear(); }
        const near = people(dt);
        let intent;
        if (game) {
          intent = game.update(body.record, order, dt, { auto, people: near });
          order = intent.order;
        } else {
          const friend = near[0].position;
          if (moved) style.reset();
          const want = style.decide(lobby, dt, friend, body.record.position);
          order = want === 'stay' ? 'wait' : 'follow';
          roamWait = Math.max(0, roamWait - dt);
          if (want !== 'roam' && tricks.roaming()) tricks.cancel();
          if (lobby === 'auto' && want === 'follow' && restClock) {
            restClock = 0;
            body.stand();
          }
          if (want === 'roam' && lobby === 'auto') freeAction(dt);
          if (want === 'roam' && !tricks.active() && !roamWait && !body.seat) {
            const free = lobby === 'auto';
            tricks.start({ id: 'wander', seconds: 30, quiet: true, origin: style.anchor, radius: free ? ROAM_RADIUS : 2.8 });
            roamWait = 2;
          }
          const gap = Math.hypot(friend.x - body.record.position.x, friend.z - body.record.position.z);
          intent = {
            place: moved,
            friend: near[0],
            ...(want === 'follow' && { goal: friend, reach: 1.6, run: gap > 3.2, rescue: true }),
            face: friend,
            action: { area: here }
          };
        }
        attentionTime = Math.max(0, attentionTime - dt);
        if (moved || (game && (tricks.active() || !(game.calm?.() ?? true)))) tricks.cancel();
        for (const id of seenEmotes.keys()) if (!near.some(p => p.id === id)) seenEmotes.delete(id);
        for (const { id, position, emote: shown } of near) {
          if (seenEmotes.get(id) === shown) continue;
          seenEmotes.set(id, shown);
          const { x, z } = body.record.position;
          if (shown && Math.hypot(position.x - x, position.z - z) < 8 && (game?.calm?.() ?? true) && tricks.notice(shown)) {
            attention = id;
            attentionTime = 3;
          }
        }
        const world = game?.world() ?? { boxes: () => areas.colliders(), bounds: areas.bounds() };
        const { patch, say: done } = tricks.update(dt, body.record.position, (intent.friend ?? near[0]).position, world);
        const { emote, ...motion } = patch;
        if (!game) Object.assign(intent, motion);
        if (emote && !intent.action?.id && !intent.action?.hotelHidden) {
          intent.action = { ...intent.action, id: emote };
          if (!moodTime) [mood, moodTime] = ['joy', 1];
        }
        if(done){trickFailed=done.endsWith('Blocked');if(selfTrick)selfTrick=false;else say(t(`aiCompanion.trick.${done}`),trickFailed?'sad':'joy');}
        moodTime = Math.max(0, moodTime - dt);
        // 怖がる視線と震え（hotelFear・hotelGaze）も表情に含める
        intent.action = face
          ? { ...intent.action, expression: moodTime ? mood : undefined }
          : { ...intent.action, hotelFear: 0, hotelGaze: 0 };
        const friend = intent.friend ?? near[0];
        const reacting = attentionTime > 0 && (game?.calm?.() ?? true) && !intent.fixed && !intent.action?.hotelFear
          ? near.find(p => p.id === attention && Math.hypot(p.position.x - body.record.position.x, p.position.z - body.record.position.z) < 8) : null;
        const watched = reacting ?? friend;
        if (reacting && !intent.action?.id?.startsWith('hotel-')) intent.face = watched.position;
        const look = watched.id === (mp.selfId() ?? 'local')
          ? player.avatar.overhead?.(head) ?? head.copy(player.group.position).setY(player.avatar.height)
          : head.set(watched.position.x, (watched.position.y ?? 0) + (watched.height ?? 1.6) * 0.9, watched.position.z);
        body.update(dt, intent, world, look);
        for (const key of intent.say ?? []) say(t(`aiCompanion.say.${key}`), moodOf(key));
        sendClock += dt;
        if (sendClock >= SEND_SECONDS) {
          sendClock %= SEND_SECONDS;
          // 読み込んだ VRM はほかの参加者が持っていないため、標準のアバターで表示してもらう
          if (body.isVisible()) send('state', packState(body.record, { avatar: choice === CUSTOM ? '' : choice, name:companionName, ...body.motion() }));
          else if (sentVisible) send('state', null);
          sentVisible = body.isVisible();
        }
      }

      // ---- ホストの仲間の表示 ----
      let guest = null; // { body, net, action, age, avatar }
      function dropGuest() {
        if (!guest) return;
        guest.body.dispose();
        guest = null;
        chat.bubbles.remove(ID);
        if (body) chat.bubbles.setName(ID, displayName(), body.overhead);
      }
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (leads() || id !== mp.hostId() || !name.startsWith(`${ID}:`)) return;
        const kind = name.slice(ID.length + 1);
        if (kind === 'say') {
          if (guest && typeof data?.text === 'string') show(cleanReply(data.text, 120), guest.body);
          return;
        }
        if (kind !== 'state') return;
        const net = readState(data);
        if (!net) return dropGuest();
        if (!guest) {
          guest = { body: makeBody() };
          chat.bubbles.setName(ID, net.name||t('aiCompanion.name'), guest.body.overhead);
        }
        if(guest.name!==net.name){guest.name=net.name;chat.bubbles.setName(ID,net.name||t('aiCompanion.name'),guest.body.overhead);}
        Object.assign(guest, { net, age: 0, action: hooks.applyFilters('multiplayer:receive-action', net.action, net.raw, id) });
        const model = net.avatar === BOX ? null : (avatars.find((a) => a.id === net.avatar) ?? avatars[0])?.id ?? null;
        if (guest.avatar !== model) {
          guest.avatar = model;
          const { body: target } = guest;
          target.setAvatar(model,receivedProfile&&receivedProfile.avatar===model?receivedProfile.value:null).then(()=>{if(receivedProfile&&guest?.body===target&&guest.avatar===model&&receivedProfile.avatar===model)target.customization?.set(receivedProfile.value);}).catch((error) => {
            console.error('AI companion avatar failed', error);
            return target.setAvatar(null);
          });
        }
      });
      context.shared.define('ai-companion:appearance',{
        read:()=>leads()?{avatar:choice===CUSTOM||choice===BOX?null:choice,value:choice===CUSTOM?null:readCustomValue(customValues[choice])}:receivedProfile,
        validate:()=>false,
        accept:v=>v===null||Boolean(v&&typeof v==='object'&&(v.avatar===null||avatars.some(a=>a.id===v.avatar))&&(v.value===null||readCustomValue(v.value))),
        equal:(a,b)=>JSON.stringify(a)===JSON.stringify(b),
        apply:v=>{receivedProfile=v;if(v&&guest&&guest.avatar===v.avatar)guest.body.customization?.set(v.value);}
      });
      hooks.on('multiplayer:leave',()=>{dropGuest();receivedProfile=null;});
      function updateGuest(dt) {
        if (!guest) return;
        guest.age += dt;
        if (leads() || guest.age > STALE_SECONDS) return dropGuest();
        guest.body.follow(dt, guest.net, guest.action, (guest.net.action.area ?? null) === (player.areas.currentId() ?? null));
      }
      const head = player.group.position.clone();
      const seenEmotes = new Map();
      let sendClock = 0;
      let sentVisible = false;

      context.onDispose(() => {
        if(editingAvatar)context.dialog.closeDialog();
        dropGuest();
        stop();
      });
      if (enabled) start();
      return {
        id: ID,
        // ゲームが、ほかの参加者と同じ形で仲間を扱うための1件。いなければ null
        actor: () => (present() ? (body.isVisible() ? body.record : null) : guest?.body.isVisible() ? guest.body.record : null),
        participant: () => present() && body?.isVisible() ? { id: ID, name: displayName() } : guest?.body.isVisible() ? { id: ID, name: guest.name || t('aiCompanion.name') } : null,
        isEnabled: () => enabled,
        setEnabled
      };
    }
  };
}
