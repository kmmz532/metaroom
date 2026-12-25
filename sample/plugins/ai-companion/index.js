// AIの仲間。プレイヤーについて歩き、チャットの指示に従い、ゲームにも参加する。
// 行動はルールで実行し、会話がオンなら端末内のモデルが登録済みツールを選ぶ。
//
// ゲームは登録先 ai-game に次を登録して対応する（night-hotel/companion-game.js が例）
//   active(): 今そのゲームの中か / paused(): 一時停止中か
//   update(body, order, dt, { auto, people }): 仲間の動き（body.js の intent）に { order, say } を加えて返す。auto は指示なしで次の部屋への扉を開けるか
//   world(): { boxes(), bounds }（避ける箱と歩ける範囲） / leave(id): 参加を取りやめる
//   calm(): 危険がなく、遠回しな頼み方にも応じてよいか（省略可）
//   situation(): 会話モデルに渡す状況。[言語ファイルのキー, 値] の配列
import { extractAvatarFiles } from '@metaroom/avatar/avatar-files.js';
import { AVATAR_FILE_ACCEPT } from 'metaroom/plugins/avatar-loader/loader.js';
import * as fflate from 'fflate';
import { createAvatarSession } from 'metaroom/avatar/avatar-session.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { createBody } from './body.js';
import { createFearFace } from '../surprised/scared-face.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createBrain } from './brain.js';
import { deleteModel, DEFAULT_MODEL, MODEL_PROFILES } from './model.js';
import { addressed, cleanCompanionName } from './net.js';
import { cleanReply, readOrder } from './orders.js';
import { availableTools, parseAgentOutput } from './agent-tools.js';
import { createTricks, EMOTES, readTrick } from './tricks.js';
import { createActionPlan } from './action-plan.js';
import { decisionMessages, interpretDecision } from './decision.js';
import { summarizeDecisionHistory } from './decision-trace.js';
import { DECISION_POLICIES, decisionBudget } from './decision-policy.js';
import { buildMessages, examples, TOOL_SPECS } from './tool-specs.js';
import { createBallPlay } from './ball-play.js';
import { CompanionProfile } from './profile.js';
import { createStyle, DEFAULT_STYLE, ROAM_RADIUS, STYLES } from './style.js';
import { openCustomizeDialog } from 'metaroom/plugins/avatar-customize/dialog.js';
import { chooseSeat, nearbySeats, readSeatOrder, sequenceRequest } from './seating.js';
import { answersChoice, buildConversationMessages, choiceOptions, wantsAction, worldQuestion } from './conversation.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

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

export default function aiCompanion({ avatars = [], seats=()=>[], balls=()=>[], prefPrefix = 'sample:ai-companion:' } = {}) {
  return {
    id: ID,
    requires: ['chat', 'multiplayer'],
    setup(context) {
      const { t, hooks, player, ui: { showToast } } = context;
      const appearance = () => hooks.applyFilters('avatar:appearance', null);
      const readCustomValue = (value) => appearance()?.readValue(value) ?? null;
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
      let decisionMode = loadPref(pref('decisionMode'), 'free');
      let decisionPolicy = loadPref(pref('decisionPolicy'), 'fast', value => DECISION_POLICIES.includes(value));
      let useReasoning = loadPref(pref('useReasoning'), false);
      let showThoughts = loadPref(pref('showThoughts'), false);
      let face = loadPref(pref('face'), true);
      let auto = loadPref(pref('auto'), true);
      let companionName=cleanCompanionName(loadPref(pref('name'),''));
      const displayName=()=>companionName||t('aiCompanion.name');
      let customValues=loadPref(pref('customization'),{},v=>v&&typeof v==='object'&&!Array.isArray(v));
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
      const ballPlay = createBallPlay();
      let room = null;
      let history = [];
      let requestVersion=0,queued=null,thinking=false;
      let activeDecision = null;
      let lastUserAt=-Infinity,lastFreeReplyAt=-Infinity;
      function cancelAgent(cancelPlan=true){requestVersion++;queued=null;brain.cancel();if(cancelPlan)plan.cancel();}
      function rememberTurn(text,reply){
        history.push({role:'user',content:text},{role:'assistant',content:reply});
        history=history.slice(-HISTORY);
      }
      let mood;
      let moodTime = 0;
      const models = [...avatars];
      let selectedModel=loadPref(pref('model'),DEFAULT_MODEL.id,id=>Object.hasOwn(MODEL_PROFILES,id));
      const brain = createBrain({
        modelId:selectedModel,
        onStatus(status) {
          if (status !== 'off') showToast(t(`aiCompanion.model.${status}`));
          if (status === 'ready') {
            const config = brain.configuration();
            if (config) showToast(`${brain.model().label}: ${config.dtype} · ${brain.model().sizes[config.dtype]} MB · FP16 ${config.fp16 ? '✓' : '×'}`);
          }
          if (status === 'unsupported' || status === 'failed') setTalk(false);
        }
      });

      // 仲間を動かすのは、1人のときは自分、ルームではホスト。ほかの参加者は、届いた姿（guest）を表示する
      const leads = () => !mp.isConnected() || mp.isHost();
      const crowded = () => mp.isConnected() && mp.members().some((id) => id !== mp.selfId());
      const show = (text, shown) => {
        chat.overlay.show({ name: shown===guest?.body?(guest.name||t('aiCompanion.name')):displayName(), text, kind: 'chat' });
        if (shown?.isVisible()) chat.bubbles.show(ID, text, shown.overhead);
      };
      const say = (text, nextMood) => {
        if (!text || !body) return;
        mood = nextMood;
        moodTime = MOOD_SECONDS;
        show(text, body);
        if (crowded()) hooks.emit('multiplayer:send', `${ID}:say`, { text });
      };

      // ---- アバター ----
      let avatarRequest = 0;
      let fileRequest = 0;
      async function customModel() {
        const saved = await session.load();
        return saved?.entries.length ? { entries: saved.entries } : null;
      }
      async function showAvatar() {
        if (!body) return;
        const target = body;
        const ticket = ++avatarRequest;
        const selected = choice;
        try {
          let model = selected === CUSTOM ? await customModel() : selected;
          if (ticket !== avatarRequest || body !== target || choice !== selected) return;
          if (choice === CUSTOM && !model) {
            choice = avatars[0]?.id ?? BOX;
            savePref(pref('avatar'), choice);
            model = choice;
          }
          await target.setAvatar(model === BOX ? null : model,customValues[choice]??null);
        } catch (error) {
          if (ticket !== avatarRequest || body !== target) return;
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
        context.ui.dialog.closeDialog();
        const valid=()=>avatar.customization===editor&&leads()&&target.isVisible();
        const focus=()=>valid()?target.viewTarget():null;
        const rotate=(dx,dy)=>hooks.emit('look:rotate',{dx,dy});
        if(openCustomizeDialog({dialog:context.ui.dialog,t,avatar,view:player.view,rotate,target:focus})){
          editingAvatar=valid;
          context.ui.dialog.onDialogClose(()=>{editingAvatar=null;context.settings.open();});
        }
      }
      function setAvatar(id) {
        ++fileRequest;
        choice = id;
        savePref(pref('avatar'), id);
        void showAvatar();
      }
      const picker = Object.assign(document.createElement('input'), { type: 'file', accept: AVATAR_FILE_ACCEPT, multiple: true });
      picker.addEventListener('change', async () => {
        const files = Array.from(picker.files);
        picker.value = '';
        if (!files.length) return;
        const ticket = ++fileRequest;
        try {
          const entries = await extractAvatarFiles(files, { fflate });
          if (!entries.some(entry => /\.(vrm|glb|gltf|fbx|pmx|pmd)$/i.test(entry.name))) throw new Error('No supported avatar model');
          if (ticket !== fileRequest) return;
          const target = body;
          if (!target) {
            // No active companion: defer model validation until it is enabled.
            await session.save(entries, []);
            if (ticket === fileRequest) setAvatar(CUSTOM);
            return;
          }
          const selection = ++avatarRequest;
          const current = () => ticket === fileRequest && selection === avatarRequest && body === target;
          const model = { entries };
          const committed = await target.setAvatar(model, null, async () => {
            if (!current()) return false;
            await session.save(entries, []);
            return current();
          });
          if (committed && current()) {
            choice = CUSTOM;
            customValues = { ...customValues, [CUSTOM]: null };
            savePref(pref('customization'), customValues);
            savePref(pref('avatar'), choice);
          }
        } catch (error) {
          if (ticket !== fileRequest) return;
          console.error('AI companion avatar could not be stored', error);
          showToast(t('aiCompanion.avatar.failed'));
        }
      });

      // ---- オンとオフ ----
      const makeBody = () => {
        const fearFace = createFearFace();
        const made = createBody({
          id: ID,
          hooks: context.hooks,
          registries: { of: (type) => context.registry(type) },
          scene: context.render.scene,
          camera: context.render.camera,
          player,
          renderer: context.render.renderer,
          models,
          appearance,
          // ゲームが、動作（action）に合う表情 { expression, face } を返す
          expressionFor: (action, targets, dt) => hooks.applyFilters('ai-companion:expression', {
            ...fearFace.update(targets, action.hotelFear ?? 0, dt, { reduced: reducedMotion.matches }),
            ...(action.expression ? { expression: action.expression } : {})
          }, action, { targets, dt }),
          onStep(run, side) {
            if (!made.isVisible()) return;
            const d = Math.hypot(made.record.position.x - player.group.position.x, made.record.position.z - player.group.position.z);
            hooks.emit('multiplayer:footstep', run, side, { gain: 0.6 / (1 + d * d * 0.15), pan: 0 }, hooks.applyFilters('floor:surface', null, made.record.position));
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

      async function removeModel(id = selectedModel) {
        if (id === selectedModel) setTalk(false);
        try {
          const count = await deleteModel(globalThis.caches,id);
          showToast(t(count ? 'aiCompanion.model.deleted' : 'aiCompanion.model.none'));
        } catch (error) {
          console.error('AI companion model could not be deleted', error);
          showToast(t('aiCompanion.model.deleteFailed'));
        }
      }

      // 近づくと、AIの仲間の設定を開ける（参加者の設定と同じ案内ボタン）
      context.register('interactable', 'ai-companion', {
        stage: 'fallback',
        action: () =>
          body?.isVisible() && (body.record.action.room ?? null) === (player.rooms.currentId() ?? null) &&
            !body.record.action.concealed
            ? {
                target: body.record.position,
                reach: 1.2, approach: false,
                verb: t('aiCompanion.settings.open'),
                name: displayName(),
                opensUi: true,
                run: () => {
                  context.settings.show('ai-companion');
                  context.settings.open();
                }
              }
            : null
      });
      let inferenceDisplay = loadPref(pref('inferenceDisplay'), false);
      const inferenceBadge = document.createElement('div');
      inferenceBadge.style.cssText = 'position:fixed;right:12px;top:70px;z-index:30;padding:8px 12px;background:rgba(20,20,20,.85);color:white;border-radius:6px;pointer-events:auto;font-size:12px;max-width:min(460px,85vw)';
      inferenceBadge.hidden = true;
      document.body.append(inferenceBadge);
      context.onDispose(() => inferenceBadge.remove());
      const inferenceSummary = document.createElement('div');
      const inferenceDetails = document.createElement('details');
      const inferenceLabel = document.createElement('summary');
      inferenceLabel.textContent = 'LLM decision trace';
      const inferenceTrace = document.createElement('pre');
      inferenceTrace.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:40vh;overflow:auto;margin:6px 0';
      const decisionHistory = [];
      const copyTrace = document.createElement('button');
      copyTrace.textContent = 'Copy summary';
      copyTrace.addEventListener('click', () => navigator.clipboard.writeText(summarizeDecisionHistory(decisionHistory)).catch(console.error));
      const copyFullTrace = document.createElement('button');
      copyFullTrace.textContent = 'Copy full JSON';
      const fullTraceText = () => JSON.stringify(decisionHistory, null, 2);
      copyFullTrace.addEventListener('click', () => navigator.clipboard.writeText(fullTraceText()).catch(console.error));
      const fullDetails = document.createElement('details');
      const fullLabel = document.createElement('summary');
      fullLabel.textContent = 'Full input / output';
      const fullTrace = document.createElement('pre');
      fullTrace.style.cssText = inferenceTrace.style.cssText;
      fullDetails.append(fullLabel, fullTrace);
      fullDetails.addEventListener('toggle', () => { fullTrace.textContent = fullDetails.open ? fullTraceText() : ''; });
      inferenceDetails.append(inferenceLabel, copyTrace, copyFullTrace, inferenceTrace, fullDetails);
      inferenceBadge.append(inferenceSummary, inferenceDetails);
      function traceDecision(entry) {
        inferenceTrace.textContent = summarizeDecisionHistory(decisionHistory);
        if (fullDetails.open) fullTrace.textContent = fullTraceText();
        return entry;
      }
      let inferenceStart = null;
      let decisionCount=0, acceptedCount=0, lastDecision='—';
      context.hooks.on('frame', () => {
        const active = brain.inferring();
        if (active && inferenceStart === null) inferenceStart = performance.now();
        if (!active) inferenceStart = null;
        inferenceBadge.hidden = !inferenceDisplay;
        if (!inferenceBadge.hidden) inferenceSummary.textContent = `${displayName()} · ${brain.model().label} · ${active ? `${t('aiCompanion.debug.inferring')} ${((performance.now()-inferenceStart)/1000).toFixed(1)} s` : brain.status()} · LLM ${acceptedCount}/${decisionCount} · ${lastDecision}`;
      }, { active: () => inferenceDisplay });
      hooks.filter('settings:debug', items => [...items, {type:'toggle',label:t('aiCompanion.debug.inferenceDisplay'),value:()=>inferenceDisplay,set:value=>savePref(pref('inferenceDisplay'),(inferenceDisplay=value))}]);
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
          {type:'button',label:t('aiCompanion.model.manage'),button:t('aiCompanion.model.manage'),run:()=>context.settings.show('ai-models')},
          { type: 'select', label: 'LLM decision format (experimental)', options: { free: 'Free text', choice: 'Numbered choice', json: 'JSON' }, value: () => decisionMode, set: value => savePref(pref('decisionMode'), (decisionMode = value)) },
          { type: 'select', label: t('aiCompanion.settings.decisionPolicy'), options: { fast: t('aiCompanion.settings.decisionFast'), bounded: t('aiCompanion.settings.decisionBounded'), deep: t('aiCompanion.settings.decisionDeep') }, value: () => decisionPolicy, set: value => savePref(pref('decisionPolicy'), (decisionPolicy = value)), disabled: () => !brain.model().thinkingTemplate },
          { type: 'toggle', label: t('aiCompanion.settings.reasoning'), value: () => useReasoning, set: value => savePref(pref('useReasoning'), (useReasoning = value)), disabled: () => !brain.model().thinkingTemplate },
          { type: 'toggle', label: t('aiCompanion.settings.thoughts'), note: t('aiCompanion.settings.thoughtsNote'), value: () => showThoughts, set: value => savePref(pref('showThoughts'), (showThoughts = value)), disabled: () => leads() && !brain.model().thinkingTemplate },
        ]
      });

      context.settings.addSection({
        id: 'ai-models',
        order: 91,
        icon: 'robot',
        label: t('aiCompanion.model.manage'),
        build: ({refreshers}) => {
          const root=document.createDocumentFragment();
          const selectItem={type:'select',label:t('aiCompanion.settings.model'),options:Object.fromEntries(Object.values(MODEL_PROFILES).map(profile=>[profile.id,`${profile.label??profile.id} (${Object.entries(profile.sizes).map(([dtype,size])=>`${dtype}: ${size} MB`).join(' / ')})`])),value:()=>selectedModel,set:id=>{if(!Object.hasOwn(MODEL_PROFILES,id)||id===selectedModel)return;cancelAgent();history=[];selectedModel=id;savePref(pref('model'),id);brain.selectModel(id);}};
          const row=document.createElement('label');
          const title=document.createElement('strong');
          title.textContent=selectItem.label;
          const select=document.createElement('select');
          for(const [id,label] of Object.entries(selectItem.options))select.add(new Option(label,id));
          select.addEventListener('change',()=>selectItem.set(select.value));
          row.append(title,select);root.append(row);
          const rows=Object.values(MODEL_PROFILES).map(profile=>{
            const row=document.createElement('label'), info=document.createElement('span'), name=document.createElement('strong'), status=document.createElement('small'), button=document.createElement('button');
            name.textContent=profile.label;status.style.display='block';
            status.textContent=t('aiCompanion.model.checking');
            button.className='btn';button.type='button';button.textContent=t('aiCompanion.settings.deleteButton');button.disabled=true;
            button.addEventListener('click',async()=>{button.disabled=true;await removeModel(profile.id);await refreshCache();});
            info.append(name,status);row.append(info,button);root.append(row);
            return {profile,status,button};
          });
          let checking=false,lastCheck=0;
          const knownSizes=new Map();
          async function refreshCache(){
            if(checking)return;
            checking=true;
            try{
              const storage=globalThis.caches;
              if(!storage)throw Error('Cache API unavailable');
              const cache=await storage.has('transformers-cache')?await storage.open('transformers-cache'):null;
              const files=cache?await cache.keys():[];
              for(const url of knownSizes.keys())if(!files.some(file=>file.url===url))knownSizes.delete(url);
              for(const {profile,status,button} of rows){
                const matches=files.filter(file=>file.url.includes('/'+profile.id+'/'));
                const weights=matches.filter(file=>/\\.onnx(?:_data(?:_\\d+)?)?(?:\\?|$)/.test(file.url));
                let bytes=0,unknown=0;
                for(const file of matches){
                  if(!knownSizes.has(file.url)){
                    const response=await cache.match(file);
                    const length=response?.headers.get('content-length');
                    knownSizes.set(file.url,length!==null&&length!==undefined&&Number.isFinite(Number(length))?Number(length):null);
                  }
                  const size=knownSizes.get(file.url);if(size===null)unknown++;else bytes+=size;
                }
                status.textContent=t(weights.length?'aiCompanion.model.cached':matches.length?'aiCompanion.model.partial':'aiCompanion.model.notCached')+' · '+Object.entries(profile.sizes).map(([dtype,size])=>dtype+': '+size+' MB').join(' / ');
                if(matches.length)status.textContent+=` · ${unknown?'≥ ':''}${(bytes/1048576).toFixed(1)} MiB (${matches.length} files)`;
                button.disabled=!matches.length;
              }
            }catch(error){for(const {status,button} of rows){status.textContent=t('aiCompanion.model.cacheUnknown');button.disabled=true;}console.error(error);}
            finally{checking=false;lastCheck=performance.now();}
          }
          refreshers.push(()=>{select.value=selectedModel;if(performance.now()-lastCheck>2000)void refreshCache();});
          void refreshCache();
          return root;
        }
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
        const here = player.rooms.currentId() ?? null;
        const self = { id: mp.selfId() ?? 'local', position: player.group.position, yaw: player.group.rotation.y, emote: player.emote.id, height: player.avatar.height };
        const others = mp.isConnected()
          ? mp.remoteStates().filter(({ action }) => (action?.room ?? null) === here)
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
        if(currentGame() && (next==='auto'||next==='follow')) savePref(pref('auto'), (auto=next==='auto'));
        if (STYLES.includes(next) && !currentGame()) {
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
        onFailure:ended=>{if(!ended?.self)say(t(ended?.seatRequest?'aiCompanion.say.noSeat':'aiCompanion.say.cannotAct'));},
        onComplete:ended=>{if(ended?.call&&!ended.self)followUp(ended,'done');else if(ended?.seatRequest)say(t('aiCompanion.say.seated'));}});
      function followUp({call,version,text},result){
        if(!talk||brain.status()!=='ready'||version!==requestVersion||queued)return;
        queued={followUp:{call,result,text},sender:null,version};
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
      const seatWorld=()=>({boxes:player.rooms.colliders(),bounds:player.rooms.bounds()});
      // Autonomy stays independent of dialogue. Never interrupt an explicit plan,
      // and do not fill the chat with idle narration while a person is speaking.
      function freeAction(dt){
        if(restClock){
          if((restClock-=dt)<=0){restClock=0;body.stand();}
          return;
        }
        if(plan.active()||body.seat||(freeClock-=dt)>0||!tricks.roaming())return;
        freeClock=8+Math.random()*7;
        if(talk&&brain.status()==='ready'&&!thinking&&!queued&&performance.now()-lastUserAt>45000&&performance.now()-lastFreeReplyAt>60000){
          lastFreeReplyAt=performance.now();
          queued={text:t('aiCompanion.prompt.free'),sender:null,version:requestVersion,self:true};
          void drainAgent();return;
        }
        if(Math.random()<.5&&ballPlay.invite(balls(),body.record.position,people()[0].position)){tricks.cancel();return;}
        const roll=Math.random();
        if(roll<.3){
          const at=body.record.position,chair=chooseSeat(chairCandidates(),at,at,seatWorld());
          if(chair&&body.sit(chair)){tricks.cancel();restClock=12+Math.random()*14;}
        }else if(roll<.55)tricks.play(['wave','cheer','clap'][Math.floor(Math.random()*3)]);
        else if(roll<.75){tricks.cancel();tricks.start({id:Math.random()<.5?'jump':'spin'});}
      }
      function startSit(sender,quiet=false,target='any'){
        if(currentGame()||!body?.isVisible())return false;
        const at=body.record.position,speaker=people().find(p=>p.id===sender)?.position;
        if(body.seatStatus()==='done'&&!occupied(body.seat)&& (target!=='bench'||body.seat.kind==='bench') &&
          (!speaker||Math.hypot(body.seat.x-speaker.x,body.seat.wz-speaker.z)<2)){
          if(sender){restClock=0;lobby='wait';style.reset();}
          return true;
        }
        const seat=chooseSeat(chairCandidates(),at,speaker,seatWorld(),{target});
        if(!seat)return false;
        let started=false;
        const begin=()=>{started=body.sit(seat);return started;};
        if(body.seat)body.stand();else if(!begin())return false;
        tricks.cancel();setLeader(sender);order='wait';restClock=0;
        if(sender){lobby='wait';style.reset();}
        else restClock=30+Math.random()*10;
        if(!quiet)say(t(seat.kind==='bench'?'aiCompanion.trick.bench':'aiCompanion.trick.sit'));
        return {poll:()=>{
          if(occupied(seat))return 'failed';
          if(!started){if(body?.seat)return 'running';if(!body||!begin())return 'failed';}
          return body?.seatStatus()??'failed';
        },cancel:()=>body?.stand()};
      }
      context.register('ai-action','sit',{...TOOL_SPECS.sit,available:()=>present()&&!currentGame()&&chairCandidates().length>0,execute:({target},{sender,quiet})=>startSit(sender,quiet,target)});
      context.register('ai-action','stand',{...TOOL_SPECS.stand,available:()=>present()&&!currentGame(),execute:()=>{restClock=0;body.stand();return {poll:()=>!body.seat?'done':'running'};}});
      hooks.filter('player:seat-occupied',(value,seat)=>{
        const actor=leads()?body:guest?.body;
        return value||Boolean(actor?.isVisible()&&actor.record.seated>.3&&Math.hypot(actor.record.position.x-seat.x,actor.record.position.z-seat.wz)<.45);
      });
      function seatCommand(text,sender){
        if(currentGame())return false;
        const call=readSeatOrder(text);
        if(!call)return false;
        const offered=availableTools(actions);
        if(!plan.start([call],offered,{sender,seatRequest:call.tool==='sit',valid:()=>present()&&!currentGame()&&people().some(p=>p.id===sender)}))
          say(t(call.tool==='sit'?'aiCompanion.say.noSeat':'aiCompanion.say.cannotAct'));
        return true;
      }
      function fallback(text,sender){
        const playing=currentGame(),calm=playing?.calm?.()??true;
        if(seatCommand(text,sender))return true;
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
            const playing=currentGame(),here=player.rooms.currentId();
            const situation=(playing?.situation()??[PLACES[here]?[PLACES[here]]:['aiCompanion.prompt.room',{room:here??'-'}]]).map(([key,values])=>t(key,values));
            if(!playing){
              const center=people().find(p=>p.id===sender)?.position??body.record.position;
              situation.push(t('aiCompanion.prompt.seats',nearbySeats(seats(),center,occupied)));
              if(body.seatStatus()==='done')situation.push(t('aiCompanion.prompt.seated'));
            }
            const actionRequest=!after&&(self||wantsAction(text,playing?.calm?.()??true));
            const offered=actionRequest?availableTools(actions).filter(tool=>!self||!['wander','follow','wait','stand'].includes(tool.name)):[];
            const userText=after?t('aiCompanion.prompt.actionResult',{request:after.text??'',tool:after.call.tool??after.call.steps?.map(s=>s.tool).join(', '),result:after.result}):text;
            const prompt=actionRequest
              ?buildMessages({shots:examples(t),system:t('aiCompanion.prompt.system'),now:t('aiCompanion.prompt.now'),name:displayName(),facts:situation,tools:offered,history:self?[]:history.slice(-4),text:userText,autonomous:self})
              :{messages:buildConversationMessages({system:t('aiCompanion.prompt.conversation'),name:displayName(),facts:worldQuestion(userText)||after?situation:[],history:after?[]:history,text:userText}),tools:[]};
            const valid=()=>version===requestVersion&&present()&&talk&&here===player.rooms.currentId()&&playing===currentGame()&&(!sender||people().some(p=>p.id===sender));
            let raw=await brain.reply(prompt.messages,{structured:actionRequest,tools:prompt.tools,reasoning:useReasoning&&!after,maxNewTokens:self&&useReasoning&&brain.model().thinkingTemplate?384:undefined,onThought: text => { if (valid() && showThoughts) chat.overlay.show({ name: `${displayName()} (${self?'Thinking · Autonomous':actionRequest?'Thinking · Tool':'Thinking'})`, text:actionRequest&&text.length>240?`${text.slice(0,240)}…`:text, kind: 'chat' }); }});
            if(!valid())continue;
            let call=parseAgentOutput(raw);
            const choices=!actionRequest&&!after?choiceOptions(text):null;
            if(!actionRequest&&!after&&call?.reply&&(!answersChoice(call.reply,choices)||repeats(cleanReply(call.reply)))){
              // Retry with only the current question, not the scene or older turns.
              raw=await brain.reply(buildConversationMessages({system:t('aiCompanion.prompt.conversation'),name:displayName(),text}),{temperature:.65});
              if(!valid())continue;
              call=parseAgentOutput(raw);
            }
            if(actionRequest&&(call?.tool||call?.steps)){
              const accepted=plan.start(call.steps??[call],offered,{sender,self,quiet:true,call,version,text,
                valid:()=>present()&&talk&&here===player.rooms.currentId()&&playing===currentGame()&&(!playing||!playing.progress?.(ID)?.danger)&&(!sender||people().some(p=>p.id===sender))});
              if(!accepted&&!self){
                // A malformed/unavailable tool must not eat an explicit command.
                if(sequenceRequest.test(text)||!fallback(text,sender))say(t('aiCompanion.say.cannotAct'));
              }
              continue;
            }
            if(!self&&!after&&actionRequest&&!sequenceRequest.test(text)&&fallback(text,sender))continue;
            if(!call?.reply&&brain.lastError()){
              if(!self)say(t('aiCompanion.say.modelError'));
              continue;
            }
            let reply=call?.reply?cleanReply(call.reply):'';
            if(choices&&!answersChoice(reply,choices))reply=t('aiCompanion.say.choice',{choice:choices[Math.floor(Math.random()*choices.length)]});
            if(!reply){if(!self)say(t('aiCompanion.say.unclear'));continue;}
            if(self){if(reply.includes(t('aiCompanion.prompt.free'))||/\[Autonomous turn|誰も話しかけていない|no player has spoken/i.test(reply))continue;if(!repeats(reply)){say(reply,moodOfReply(reply));remember(reply);}continue;}
            say(reply,moodOfReply(reply)??moodOfReply(text??''));remember(reply);
            rememberTurn(after?.text??text??'',reply);
          }
        }catch(error){console.error('AI companion inference failed',error);if(present())say(t('aiCompanion.say.modelError'));}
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
        lastUserAt=performance.now();
        const actionRequest=wantsAction(text,currentGame()?.calm?.()??true);
        cancelAgent(actionRequest);
        // Deterministic movement for clear seating requests, even when the model is busy.
        if(seatCommand(text,sender))return;
        // Emergency orders must not wait for a language model.
        const direct=readOrder(text);
        if((direct==='wait'||direct==='hide')&&currentGame()&&!currentGame()?.calm?.()||direct==='wait'&&/^(止まって|待って|まって|stop|wait)[。！!\s]*$/i.test(text)){
          if(allowedOrder(direct)){setLeader(sender);give(direct);}return;
        }
        if(talk&&brain.status()==='ready'){
          queued={text:text.slice(0,500),sender,version:requestVersion};
          void drainAgent();return;
        }
        if(!fallback(text,sender))say(t(['loading','recovering'].includes(brain.status())?'aiCompanion.say.loading':brain.lastError()?'aiCompanion.say.modelError':'aiCompanion.say.help'));
      }
      const icons = { auto: 'wand-magic-sparkles', follow: 'person-walking', wait: 'hand', wander: 'shoe-prints', search: 'magnifying-glass', open: 'door-open', hide: 'eye-slash' };
      context.menu.add('root', () => ({
        label: displayName(),
        icon: 'robot',
        order: 65,
        visible: present,
        children: () =>
          Object.entries(icons)
            .filter(([id]) => (currentGame() ? id !== 'wander' : STYLES.includes(id)))
            .map(([id, icon]) => ({ label: t(`aiCompanion.order.${id}`), icon, active: currentGame() ? (order==='follow' ? id===(auto?'auto':'follow') : order===id) : lobby === id, run: () => {
              cancelAgent();
              leader = null;
              give(id);
            } }))
      }));

      // ---- 毎フレーム ----
      const visible = () => Boolean(body?.isVisible() || guest?.body.isVisible());
      hooks.filter('render:rate', (rate) => (visible() ? Math.max(rate, 30) : rate));
      hooks.on('player:update', frame, { active: visible });
      // Hidden companions still advance on the independent simulation clock:
      // their state is needed when an room becomes visible again, but they
      // must not keep the renderer's Animation Loop alive.
      hooks.on('simulation:tick', (dt) => {
        if ((!visible() && (body || guest)) || (document.hidden && crowded()))
          frame(Math.min(dt, 0.25));
      });
      function cancellationReason(job) {
        if (job.cancelReason) return job.cancelReason;
        if (job.version !== requestVersion) return 'request-replaced';
        if (!present() || !talk || currentGame() !== job.playing) return 'game-ended';
        if (job.playing.paused?.()) return 'game-paused';
        if (performance.now() - job.started >= job.budget.timeoutMs) return 'decision-deadline';
        return job.playing.decisionInvalidReason?.(job.request) ?? null;
      }
      function cancelActiveDecision(job, reason) {
        if (activeDecision !== job || job.cancelReason) return;
        job.cancelReason = reason;
        brain.cancel();
      }
      function cancelObsoleteDecision() {
        if (!activeDecision) return;
        const reason = cancellationReason(activeDecision);
        if (reason) cancelActiveDecision(activeDecision, reason);
      }
      function startGameDecision(playing, request) {
        decisionCount++;lastDecision='pending';
        const mode = decisionMode;
        const budget = decisionBudget(decisionPolicy, mode, brain.model().thinkingTemplate, request.facts.danger);
        const messages = decisionMessages(request.facts, mode);
        const started = performance.now();
        const trace = { id: request.id, model: brain.model().id, mode, policy: decisionPolicy, budget, messages, attempts: [], status: 'pending' };
        decisionHistory.unshift(trace);
        if (decisionHistory.length > 8) decisionHistory.pop();
        traceDecision(trace);
        const job = activeDecision = { playing, request, budget, started, version: requestVersion, cancelReason: null };
        const deadline = setTimeout(() => cancelActiveDecision(job, 'decision-deadline'), budget.timeoutMs);
        thinking=true;
        async function attempt(reasoning, maxNewTokens, retry = false) {
          const attemptStarted = performance.now();
          const raw = await brain.reply(messages, {
            temperature: reasoning ? .6 : retry ? .2 : .3, maxNewTokens, reasoning,
            onThought: text => { if (showThoughts && !cancellationReason(job)) chat.overlay.show({ name: `${displayName()} (Thinking · Action)`, text: text.length > 240 ? `${text.slice(0,240)}…` : text, kind: 'chat' }); }
          });
          const cancelled = cancellationReason(job);
          const interpretation = interpretDecision(raw,request.facts,mode);
          trace.attempts.push({ raw, parsed: interpretation.action, interpretation, reasoning, maxNewTokens, durationMs: Math.round(performance.now()-attemptStarted), reason: cancelled ?? brain.lastReplyReason(), error: cancelled ? null : brain.lastError(), ...(retry && {retry:true}) });
          return {raw, interpretation};
        }
        void (async()=>{
          try {
            let {raw,interpretation} = await attempt(budget.reasoning,budget.maxNewTokens);
            if (!interpretation.action && budget.retry && !cancellationReason(job) && !queued && performance.now()-started < budget.timeoutMs-2000) {
              lastDecision=`${brain.lastReplyReason() ?? 'invalid-action'}; retrying without reasoning`;
              traceDecision(trace);
              ({raw,interpretation} = await attempt(false,24,true));
            }
            const cancelled = cancellationReason(job);
            const action=interpretation.action;
            const reportOutcome = event => {
              (trace.executionEvents ??= []).push({ elapsedMs: Math.round(performance.now()-started), ...event });
              traceDecision(trace);
            };
            if (cancelled) {
              trace.cancelReason=cancelled;
              lastDecision=`cancelled (${cancelled})`;
            } else if (action && playing.applyDecision?.(request,action,reportOutcome)) {
              acceptedCount++;trace.accepted=true;lastDecision=`LLM: ${action}`;
            } else {
              lastDecision=action?`rejected (${playing.decisionInvalidReason?.(request) ?? 'not-applicable'})`:`invalid (${brain.lastReplyReason() ?? brain.lastError() ?? interpretation.rejection}): ${String(raw).slice(0,60)||'(empty)'}`;
            }
          } catch(error) {
            lastDecision='error';console.error('Companion decision failed',error);
          } finally {
            clearTimeout(deadline);
            trace.status=lastDecision;trace.durationMs=Math.round(performance.now()-started);traceDecision(trace);
            playing.finishDecision?.(request);
            if (activeDecision===job) activeDecision=null;
            thinking=false;
            if (queued) void drainAgent();
          }
        })();
      }

      function frame(dt) {
        if(editingAvatar&&!editingAvatar())context.ui.dialog.closeDialog();
        updateGuest(dt);
        shareProfile(dt);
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
        if (!game || game.paused()) cancelObsoleteDecision();
        if (game?.paused()) return;
        const { rooms } = player;
        const here = rooms.currentId() ?? null;
        const moved = here !== room;
        room = here;
        if(moved){cancelAgent();body.stand();}
        else plan.tick(dt);
        if(body.seat&&occupied(body.seat))body.stand();
        if (moved) { activity.clear(); automaticLeader = leader = null; attention = null; attentionTime = 0; seenEmotes.clear(); }
        const near = people(dt);
        let intent;
        if (game) {
          intent = game.update(body.record, order, dt, { auto, people: near });
          order = intent.order;
          cancelObsoleteDecision();
          if (talk && brain.status()==='ready' && !thinking && !queued) {
            const request=game.takeDecisionRequest?.();
            if (request) startGameDecision(game,request);
          }
        } else {
          const friend = near[0].position;
          if (moved) style.reset();
          const want = style.decide(lobby, body.record.position);
          order = want === 'stay' ? 'wait' : 'follow';
          roamWait = Math.max(0, roamWait - dt);
          if (want !== 'roam' && tricks.roaming()) tricks.cancel();
          // おまかせの間は、プレイヤーが蹴るか投げたボールを追って蹴り返す
          const pass = ballPlay.update(dt, {
            balls: balls(), friend,
            self: { position: body.record.position, heading: body.record.heading, height: body.record.avatarHeight },
            enabled: lobby === 'auto' && !moved && !plan.active() && (!body.seat || restClock > 0) && (!tricks.active() || tricks.roaming())
          });
          if (pass) {
            if (tricks.roaming()) tricks.cancel();
            if (body.seat) { restClock = 0; body.stand(); }
          }
          if (want === 'roam' && lobby === 'auto' && !pass) freeAction(dt);
          if (want === 'roam' && !pass && !tricks.active() && !roamWait && !body.seat) {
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
            action: { room: here }
          };
          if (pass) {
            const { ballKick, ...motion } = pass;
            Object.assign(intent, motion);
            if (ballKick) intent.action = { ...intent.action, ballKick };
          }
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
        const world = game?.world() ?? { boxes: () => rooms.colliders(), bounds: rooms.bounds() };
        const { patch, say: done } = tricks.update(dt, body.record.position, (intent.friend ?? near[0]).position, world);
        const { emote, ...motion } = patch;
        if (!game) Object.assign(intent, motion);
        if (emote && !intent.action?.id && !intent.busy) {
          intent.action = { ...intent.action, id: emote };
          if (!moodTime) [mood, moodTime] = ['joy', 1];
        }
        if(done){trickFailed=done.endsWith('Blocked');if(selfTrick)selfTrick=false;else say(t(`aiCompanion.trick.${done}`),trickFailed?'sad':'joy');}
        moodTime = Math.max(0, moodTime - dt);
        intent.expressive = face;
        if (face) intent.action = { ...intent.action, expression: intent.action?.expression ?? (moodTime ? mood : undefined) };
        const friend = intent.friend ?? near[0];
        const reacting = attentionTime > 0 && (game?.calm?.() ?? true) && !intent.fixed && !intent.busy
          ? near.find(p => p.id === attention && Math.hypot(p.position.x - body.record.position.x, p.position.z - body.record.position.z) < 8) : null;
        const watched = reacting ?? friend;
        if (reacting) intent.face = watched.position;
        const look = watched.id === (mp.selfId() ?? 'local')
          ? player.avatar.overhead?.(head) ?? head.copy(player.group.position).setY(player.avatar.height)
          : head.set(watched.position.x, (watched.position.y ?? 0) + (watched.height ?? 1.6) * 0.9, watched.position.z);
        body.update(dt, intent, world, look);
        for (const key of intent.say ?? []) say(t(`aiCompanion.say.${key}`), moodOf(key));
      }

      // ---- ホストの仲間の表示 ----
      // 位置・姿勢・動作は参加者と同じ経路で届く。名前とアバターは共有状態で届く
      const character = mp.hostCharacter(ID, () => (body?.isVisible() ? { position: body.record.position, heading: body.record.heading, pose: body.pose(), action: body.record.action } : null));
      let guest = null; // { body, name, avatar }
      function dropGuest() {
        if (!guest) return;
        guest.body.dispose();
        guest = null;
        chat.bubbles.remove(ID);
        if (body) chat.bubbles.setName(ID, displayName(), body.overhead);
      }
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (leads() || id !== mp.hostId() || name !== `${ID}:say`) return;
        if (guest && typeof data?.text === 'string') show(cleanReply(data.text, 120), guest.body);
      });
      function dressGuest() {
        const received = profile.state.profile;
        if (!guest || leads() || !validProfile(received)) return;
        const { body: target } = guest;
        const { avatar, value, name } = received;
        if (guest.name !== name) {
          guest.name = name;
          chat.bubbles.setName(ID, name || t('aiCompanion.name'), target.overhead);
        }
        if (guest.avatar === avatar) return void target.customization?.set(value);
        guest.avatar = avatar;
        target.setAvatar(avatar === BOX ? null : avatar, value).then(() => {
          // 読み込んでいる間に届いた調整を反映する
          const now = profile.state.profile;
          if (guest?.body === target && guest.avatar === avatar && now?.avatar === avatar) target.customization?.set(now.value);
        }).catch((error) => {
          console.error('AI companion avatar failed', error);
          return target.setAvatar(null);
        });
      }
      // 読み込んだアバターはほかの参加者が持っていないため、標準のアバターで表示してもらう
      const sharedAvatar = () => (choice === CUSTOM ? avatars[0]?.id ?? BOX : choice);
      const validProfile = (v) => typeof v?.name === 'string' && cleanCompanionName(v.name) === v.name &&
        (v.avatar === BOX || avatars.some((a) => a.id === v.avatar)) && (v.value === null || Boolean(readCustomValue(v.value)));
      const profile = new CompanionProfile(validProfile);
      context.entities.place(`${ID}.profile`, profile, {
        onChange: dressGuest
      });
      // 動かしている間は、自分の設定を共有する。変わっていなければ何も送らない
      let profileWait = 0;
      function shareProfile(dt) {
        profileWait -= dt;
        if (profileWait > 0 || !leads()) return;
        profileWait = 0.5;
        const own = { name: companionName, avatar: sharedAvatar(), value: choice === CUSTOM ? null : readCustomValue(customValues[choice]) };
        const { leader, profile: shared } = profile.state;
        if (leader !== context.entities.selfId || JSON.stringify(shared) !== JSON.stringify(own)) context.entities.perform(profile, 'set', own);
      }
      hooks.on('multiplayer:leave', dropGuest);
      function updateGuest(dt) {
        const state = leads() ? null : character.received();
        if (!state) return dropGuest();
        if (!guest) {
          guest = { body: makeBody() };
          chat.bubbles.setName(ID, t('aiCompanion.name'), guest.body.overhead);
          dressGuest();
        }
        guest.body.follow(dt, state, (state.action?.room ?? null) === (player.rooms.currentId() ?? null));
      }
      const head = player.group.position.clone();
      const seenEmotes = new Map();

      context.onDispose(() => {
        if(editingAvatar)context.ui.dialog.closeDialog();
        dropGuest();
        character.dispose();
        stop();
      });
      if (enabled) start();
      return {
        id: ID,
        // ゲームが、ほかの参加者と同じ形で仲間を扱うための1件。いなければ null
        actor: () => (present() ? (body.isVisible() ? body.record : null) : guest?.body.isVisible() ? guest.body.record : null),
        participant: () => present() && body?.isVisible() ? { id: ID, name: displayName() } : guest?.body.isVisible() ? { id: ID, name: guest.name || t('aiCompanion.name') } : null,
        isEnabled: () => enabled,
        isAuto: () => lobby === 'auto',
        isFaceEnabled: () => face,
        setEnabled
      };
    }
  };
}
