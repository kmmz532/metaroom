// AIの仲間。プレイヤーについて歩き、チャットの指示に従い、ゲームにも参加する。
// 行動はルールで決め、会話だけを端末内の言語モデル（brain-worker.js）で作る。
//
// ゲームは登録先 ai-game に次を登録して対応する（night-hotel/companion-game.js が例）
//   active(): 今そのゲームの中か / paused(): 一時停止中か
//   update(body, order, dt, { auto }): 仲間の動き（body.js の intent）に { order, say } を加えて返す。auto は指示なしで次の部屋への扉を開けるか
//   world(): { boxes(), bounds }（避ける箱と歩ける範囲） / leave(id): 参加を取りやめる
//   calm(): 危険がなく、遠回しな頼み方にも応じてよいか（省略可）
//   situation(): 会話モデルに渡す状況。[言語ファイルのキー, 値] の配列
import { createAvatarSession } from 'metaroom/avatar/avatar-session.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { createBody } from './body.js';
import { createBrain } from './brain.js';
import { deleteModel } from './model.js';
import { cleanReply, readOrder } from './orders.js';
import { createTricks, EMOTES, readTrick } from './tricks.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const ID = 'ai-companion';
const HISTORY = 6;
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

export default function aiCompanion({ avatars = [], prefPrefix = 'sample:ai-companion:' } = {}) {
  return {
    id: ID,
    requires: ['chat', 'multiplayer'],
    setup(context) {
      const { t, hooks, player, showToast } = context;
      const chat = context.plugin('chat');
      const mp = context.plugin('multiplayer');
      context.defineRegistry('ai-game');
      const games = context.registry('ai-game');
      const currentGame = () => games.values().find((game) => game.active()) ?? null;

      const pref = (name) => prefPrefix + name;
      let enabled = loadPref(pref('enabled'), false);
      let talk = loadPref(pref('talk'), false);
      let face = loadPref(pref('face'), true);
      let auto = loadPref(pref('auto'), false);
      // 一覧にない値（外した標準アバターなど）は、最初のアバターにする
      const choices = { ...Object.fromEntries(avatars.map((a) => [a.id, a.name ?? a.id])), [BOX]: t('aiCompanion.avatar.box') };
      let choice = loadPref(pref('avatar'), avatars[0]?.id ?? BOX, (id) => id === CUSTOM || id in choices);
      const session = createAvatarSession({ dbName: 'metaroom-sample-ai-companion', cookieName: 'metaroom_sample_ai_companion' });

      let body = null;
      let game = null;
      let order = 'follow';
      let area = null;
      let history = [];
      let mood;
      let moodTime = 0;
      const models = [...avatars];
      const brain = createBrain({
        onStatus(status) {
          if (status !== 'off') showToast(t(`aiCompanion.model.${status}`));
          if (status === 'unsupported' || status === 'failed') setTalk(false);
        }
      });

      const say = (text, nextMood) => {
        if (!text || !body) return;
        mood = nextMood;
        moodTime = MOOD_SECONDS;
        chat.overlay.show({ name: t('aiCompanion.name'), text, kind: 'chat' });
        if (body.isVisible()) chat.bubbles.show(ID, text, body.overhead);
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
          await target.setAvatar(model === BOX ? null : model);
        } catch (error) {
          console.error('AI companion avatar failed', error);
          showToast(t('aiCompanion.avatar.failed'));
          if (body === target && !target.isVisible()) await target.setAvatar(null);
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
      function start() {
        if (body) return;
        order = 'follow';
        history = [];
        body = createBody({
          id: ID,
          scene: context.scene,
          camera: context.camera,
          player,
          renderer: context.renderer,
          models,
          onStep(run, side) {
            if (!body) return;
            const d = Math.hypot(body.record.position.x - player.group.position.x, body.record.position.z - player.group.position.z);
            hooks.emit('multiplayer:footstep', run, side, { gain: 0.6 / (1 + d * d * 0.15), pan: 0 });
          }
        });
        chat.bubbles.setName(ID, t('aiCompanion.name'), body.overhead);
        void showAvatar();
        if (talk) brain.start();
      }
      function stop() {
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

      context.settings.addSection({
        id: 'experimental',
        order: 90,
        icon: 'flask',
        label: t('aiCompanion.settings.section'),
        items: () => [
          { type: 'toggle', label: t('aiCompanion.settings.enabled'), note: t('aiCompanion.settings.enabledNote'), value: () => enabled, set: setEnabled },
          {
            type: 'select',
            label: t('aiCompanion.settings.avatar'),
            options: { ...choices, ...(choice === CUSTOM && { [CUSTOM]: t('aiCompanion.avatar.custom') }) },
            value: () => choice,
            set: setAvatar
          },
          { type: 'button', label: t('aiCompanion.settings.file'), button: t('aiCompanion.settings.choose'), run: () => picker.click() },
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
      const alone = () => Boolean(body) && !mp.isConnected();
      const tricks = createTricks({ durationOf: (id) => player.resolveEmote(id)?.duration ?? 0 });
      function give(next) {
        tricks.cancel();
        order = next;
        say(t(`aiCompanion.order.${next}.reply`));
      }
      async function answer(text) {
        if (brain.status() !== 'ready') {
          say(t(brain.status() === 'loading' ? 'aiCompanion.say.loading' : 'aiCompanion.say.help'));
          return;
        }
        const facts = (currentGame()?.situation() ?? [['aiCompanion.prompt.lobby']]).map(([key, values]) => t(key, values));
        history.push({ role: 'user', content: text });
        history = history.slice(-HISTORY);
        const asked = history;
        const reply = cleanReply(
          await brain.reply([
            { role: 'system', content: `${t('aiCompanion.prompt.system')}\n${t('aiCompanion.prompt.now')}${facts.join('')}` },
            { role: 'user', content: t('aiCompanion.prompt.example') },
            { role: 'assistant', content: t('aiCompanion.prompt.exampleReply') },
            ...asked
          ])
        );
        if (!alone()) return;
        if (reply) history.push({ role: 'assistant', content: reply });
        say(reply || t('aiCompanion.say.help'), moodOfReply(reply) ?? moodOfReply(text));
      }
      hooks.on('chat:send', (text) => {
        if (!alone() || !text.trim()) return;
        const playing = currentGame();
        const calm = playing?.calm?.() ?? true;
        const trick = readTrick(text);
        if (trick) {
          const gesture = EMOTES.includes(trick.id);
          // ゲーム中は持ち場を離れず、危険のないときのエモートだけに応じる
          if (playing && !(gesture && calm)) return say(t('aiCompanion.trick.later'));
          if (tricks.start(trick)) return say(t(`aiCompanion.trick.${gesture ? 'emote' : trick.id}`), 'joy');
        }
        const next = readOrder(text, { calm });
        if (next) give(next);
        else void answer(text);
      });
      const icons = { follow: 'person-walking', wait: 'hand', search: 'magnifying-glass', open: 'door-open', hide: 'eye-slash' };
      context.menu.add('root', () => ({
        label: t('aiCompanion.name'),
        icon: 'robot',
        order: 65,
        visible: alone,
        children: () =>
          Object.entries(icons)
            .filter(([id]) => currentGame() || id === 'follow' || id === 'wait')
            .map(([id, icon]) => ({ label: t(`aiCompanion.order.${id}`), icon, active: order === id, run: () => give(id) }))
      }));

      // ---- 毎フレーム ----
      const visible = () => Boolean(body?.isVisible());
      hooks.filter('render:rate', (rate) => (visible() ? Math.max(rate, 30) : rate));
      hooks.on('player:update', (dt) => {
        if (!body) return;
        if (!alone()) {
          if (visible()) {
            body.hide();
            showToast(t('aiCompanion.solo'));
          }
          game = null;
          return;
        }
        game = currentGame();
        if (game?.paused()) return;
        const { areas } = player;
        const here = areas.currentId() ?? null;
        const moved = here !== area;
        area = here;
        let intent;
        if (game) {
          intent = game.update(body.record, order, dt, { auto });
          order = intent.order;
        } else {
          if (order !== 'wait') order = 'follow';
          if (moved) order = 'follow';
          const friend = player.group.position;
          const gap = Math.hypot(friend.x - body.record.position.x, friend.z - body.record.position.z);
          intent = {
            place: moved,
            ...(order === 'follow' && { goal: friend, reach: 1.6, run: gap > 3.2, rescue: true }),
            face: friend,
            action: { area: here }
          };
        }
        const emoteId = player.emote.id;
        if (emoteId !== seenEmote) {
          seenEmote = emoteId;
          const near = player.group.position.distanceTo(body.record.position) < 8;
          if (emoteId && near && (game?.calm?.() ?? true)) tricks.notice(emoteId);
        }
        if (moved || (game && tricks.active())) tricks.cancel();
        const { patch, say: done } = tricks.update(dt, body.record.position, player.group.position);
        const { emote, ...motion } = patch;
        if (!game) Object.assign(intent, motion);
        if (emote && !intent.action?.id && !intent.action?.hotelHidden) {
          intent.action = { ...intent.action, id: emote };
          if (!moodTime) [mood, moodTime] = ['joy', 1];
        }
        if (done) say(t(`aiCompanion.trick.${done}`), done === 'circled' ? 'joy' : 'sad');
        moodTime = Math.max(0, moodTime - dt);
        // 怖がる視線と震え（hotelFear・hotelGaze）も表情に含める
        intent.action = face
          ? { ...intent.action, expression: moodTime ? mood : undefined }
          : { ...intent.action, hotelFear: 0, hotelGaze: 0 };
        const world = game?.world() ?? { boxes: () => areas.colliders(), bounds: areas.bounds() };
        body.update(dt, intent, world, player.avatar.overhead?.(head) ?? head.copy(player.group.position).setY(player.avatar.height));
        for (const key of intent.say ?? []) say(t(`aiCompanion.say.${key}`), moodOf(key));
      });
      const head = player.group.position.clone();
      let seenEmote = null;

      context.onDispose(stop);
      if (enabled) start();
      return {
        id: ID,
        // ゲームが、ほかの参加者と同じ形で仲間を扱うための1件。いなければ null
        actor: () => (visible() && alone() ? body.record : null),
        isEnabled: () => enabled,
        setEnabled
      };
    }
  };
}
