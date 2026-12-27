// ピアノの標準プラグイン。造形（createGrandPiano）を部屋に置き、
// 操作（旋律演奏）・両手の動き・MIDI/PCキーボードでの直接演奏・
// 音高イベントの共有を context へ配線する。
//
// 既定プラグインセットには入れない（置く場所が部屋ごとに違うため任意登録）。
// MIDIプラグインが無くても旋律演奏とPCキーボードで成立し、
// audioプラグインが無くても鍵と手だけは動く（落ちない）。
// 自分が始めた演奏は、ピアノから離れる（部屋が変わる）と止まる:
// 旋律の音・鍵・両手・残した音とペダルを片付け、相手の画面でも止める。
// 相手が始めた旋律は自分の移動では止めない。
// 弾く両手の動きは、椅子に座って実際に弾いている間だけ出す。
// 立ったまま旋律やMIDIを鳴らしても手は弾く形にならず、立ったら手も止まる。
//
//   import pianoPlugin, { createGrandPiano } from 'metaroom/plugins/piano';
//   host.use(pianoPlugin({
//     position: [2, 0, -3], yaw: Math.PI / 2, parent: roomGroup,
//     activeWhen: (context) => context.plugin('portal').room() === 'room'
//   }));
//   const { piano } = host.plugins.get('piano');
//   colliders.push(...piano.colliders); seats.push(piano.seat);
//
// options:
//   id          プラグインidと登録名の接頭辞（既定 'piano'。複数置くときは変える）
//   piano       createGrandPiano の戻り値を渡す（position/yaw 等の代わり）
//   position / yaw / melody / bench / color   createGrandPiano へそのまま渡す
//   parent      group を追加する親（省略時は scene。piano に親があればそのまま）
//   activeWhen(context)  このピアノが有効な部屋か（省略時は常時有効）
//   audio       省略時は audio プラグインを任意依存で取る。null で無音、
//               関数なら (context) => audioAPI、オブジェクトならそのまま使う
//   name / verb 操作案内の文言（既定 'グランドピアノ' / '弾く'。関数なら表示のたびに呼ぶ）
//   reach       操作できる距離（既定 1.45）
//   midi        false で MIDI入力を使わない（既定 true。midi プラグインが無ければ無効）
//   keyboard    false で PCキーボード入力を使わない（既定 true。座っている間だけ有効）
//   share       false で音高イベントを参加者へ送らない（既定 true）
//   eventName   共有イベント名（既定 'piano:note'。データに piano: id を含める）
//   seatRoom    指定すると椅子を seat 登録先へ { seat: { ...seat, room } } で登録する
import * as THREE from 'three';
import { createGrandPiano } from './grand-piano.js';
import {
  createPianoVoices, pianoHandOffsets, pianoKeyboardNote, pianoMelodyHandOffsets
} from './keys.js';
import { pianoMelodyUrl, pianoNoteUrl, pianoVelocityVolume } from './sound.js';

export { createGrandPiano } from './grand-piano.js';
export {
  createLivePianoKeys, createPianoVoices, hasBlackKeyAfter, pianoBlackKeyDips,
  pianoHandOffsets, pianoKeyboardNote, pianoKeyDips, pianoKeyPositionForMidi,
  pianoMelodyHandOffsets, pianoWhiteKeyX, whiteKeyIndexForMidi,
  PIANO_KEYBOARD_MAP, PIANO_KEYBOARD_WIDTH, PIANO_LOWEST_WHITE_MIDI, PIANO_MELODY,
  PIANO_MELODY_SECONDS, PIANO_WHITE_KEYS, PIANO_WHITE_KEY_WIDTH
} from './keys.js';
export {
  createPianoMelodyUrl, createPianoNoteUrl, midiToHz, pianoDecaySeconds,
  pianoMelodyUrl, pianoNoteDurationSeconds, pianoNoteUrl, pianoVelocityVolume,
  PIANO_DURATION_SECONDS, PIANO_SAMPLE_RATE
} from './sound.js';

const OPTIONS = new Set([
  'id', 'piano', 'position', 'yaw', 'melody', 'bench', 'color', 'parent',
  'activeWhen', 'audio', 'name', 'verb', 'reach', 'midi', 'keyboard',
  'share', 'eventName', 'seatRoom'
]);

export default function pianoPlugin(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('pianoPlugin: オプションはオブジェクトで指定してください');
  const unknown = Object.keys(options).filter((key) => !OPTIONS.has(key));
  if (unknown.length)
    throw new Error(`pianoPlugin: 知らないオプション ${unknown.join('・')}（使えるのは ${[...OPTIONS].join('・')}）`);
  const {
    id = 'piano', parent, activeWhen, audio: audioOption,
    name = 'グランドピアノ', verb = '弾く', reach = 1.45,
    midi: useMidi = true, keyboard: useKeyboard = true,
    share = true, eventName = 'piano:note', seatRoom
  } = options;
  return {
    id,
    setup(context) {
      const createdHere = !options.piano;
      const piano = options.piano ?? createGrandPiano({
        position: options.position, yaw: options.yaw, melody: options.melody,
        bench: options.bench, color: options.color
      });
      const attachTo = parent ?? (piano.group.parent ? null : context.render?.scene);
      attachTo?.add(piano.group);
      const player = () => context.player ?? null;
      const audioApi = () => {
        if (audioOption === null) return null;
        if (typeof audioOption === 'function') return audioOption(context) ?? null;
        if (audioOption) return audioOption;
        try { return context.plugin('audio', { optional: true }) ?? null; }
        catch { return null; }
      };
      const soundAt = () => ({ x: piano.position.x, y: piano.position.y + 1, z: piano.position.z });
      const atPiano = () => {
        if (activeWhen && !activeWhen(context)) return false;
        const position = player()?.group?.position;
        if (!position) return false;
        return Math.hypot(position.x - piano.target.x, position.z - piano.target.z) <= reach &&
          Math.abs(position.y - piano.position.y) <= 1.0;
      };
      const seatedAtPiano = () => atPiano() && Boolean(player()?.sitState?.active);

      // 演奏中は両手が鍵盤の上を動く。相手の画面でも同じ動きになるよう
      // avatar-action として登録する。左手は低音側、右手は高音側を受け持ち、
      // pianoHandOffsets が左右の間隔を保証して交差しない。
      const handsActionId = `${id}-hands`;
      const handsDef = ({ live = false } = {}) => {
        const duration = live ? 12 : 5.4;
        let shown = null;
        let shownAt = 0;
        const face = piano.toWorld(0, 0, -0.48);
        return {
          duration,
          blendTime: 0.25,
          showHands: true,
          face: { x: face.x, z: face.z },
          aim(time) {
            const offsets = live
              ? pianoHandOffsets(piano.liveMidis(), time)
              : pianoMelodyHandOffsets(piano.melody, time);
            // 音が跳んでも手は滑らかに追う（再開時はその場へ）。
            if (!shown || time < shownAt) {
              shown = { ...offsets };
            } else {
              const k = 1 - Math.exp(-10 * Math.max(0, time - shownAt));
              shown.left += (offsets.left - shown.left) * k;
              shown.right += (offsets.right - shown.right) * k;
            }
            shownAt = time;
            const bob = Math.abs(Math.sin(time * 5.2)) * 0.018;
            const fade = Math.min(1, time / 0.35, Math.max(0, (duration - time) / 0.5));
            const left = piano.toWorld(shown.left, 0.78 + bob, -0.88);
            const right = piano.toWorld(
              shown.right, 0.78 + Math.abs(Math.cos(time * 4.6)) * 0.018, -0.88);
            return {
              leftTarget: new THREE.Vector3(left.x, left.y, left.z),
              rightTarget: new THREE.Vector3(right.x, right.y, right.z),
              leftPalm: [0, -1, 0],
              rightPalm: [0, -1, 0],
              weight: fade
            };
          },
          body: () => ({ lean: 6 })
        };
      };
      context.register('avatar-action', handsActionId, handsDef);
      const startHands = (live) => {
        const me = player();
        // 座る前から弾く手にならないよう、座位中だけ始める。
        if (!me?.playEmote || !seatedAtPiano()) return;
        // 直接演奏中は途中で始め直さない（blend が切れて手が落ちるため）。
        if (live && me.emote?.id === handsActionId && me.emote.t < 10.5) return;
        me.playEmote(handsActionId, handsDef({ live }), { live });
      };
      const handsActive = () => player()?.emote?.id === handsActionId;
      const stopHands = () => {
        const me = player();
        if (!me || me.emote?.id !== handsActionId) return;
        // emote 状態を空に戻す（共有される動作もこれで終わる）。
        if (me.emote && typeof me.emote === 'object')
          Object.assign(me.emote, { id: null, def: null, t: 0, blend: 0, params: null });
        else me.act?.(null);
        context.invalidate?.();
      };

      // 直接弾く音。自分の画面では位置つきで鳴らし、周囲へは小さい
      // イベント（音高とベロシティだけ）を送って相手側で合成する。
      // 音そのもの（data URL）を共有音で送ると長すぎて届かないため。
      const makeVoices = () => createPianoVoices({
        play: (note, velocity) => audioApi()?.playSfx(pianoNoteUrl(note, velocity), {
          volume: pianoVelocityVolume(velocity),
          at: soundAt(),
          shared: false
        }) ?? null
      });
      const localVoices = makeVoices();
      const remoteVoices = new Map(); // 参加者id -> voices
      const voicesFor = (remoteId) => {
        if (!remoteVoices.has(remoteId)) remoteVoices.set(remoteId, makeVoices());
        return remoteVoices.get(remoteId);
      };
      const sendEvent = (data) => {
        if (share) context.hooks.emit('multiplayer:send', eventName, { piano: id, ...data });
      };
      const localHeld = new Set();
      let localPedal = false;
      const noteOn = (note, velocity = 100) => {
        if (!atPiano()) return false;
        localHeld.add(note);
        piano.pressKey(note, velocity);
        context.invalidate?.();
        localVoices.noteOn(note, velocity);
        startHands(true);
        sendEvent({ type: 'noteOn', note, velocity });
        return true;
      };
      const noteOff = (note) => {
        localHeld.delete(note);
        piano.releaseKey(note);
        context.invalidate?.();
        localVoices.noteOff(note);
        sendEvent({ type: 'noteOff', note });
      };
      const setPedal = (down) => {
        localPedal = Boolean(down);
        piano.setPedal(localPedal);
        localVoices.setPedal(localPedal);
        sendEvent({ type: 'pedal', down: localPedal });
      };
      // 旋律の音は共有音で送らず、開始・停止のイベントで知らせて
      // 各画面が自分のハンドルで鳴らす（離れたら全員の画面で止められる）。
      // melodyOwner は始めた人（'local' か参加者id）。相手の旋律は
      // 自分の移動では止めない。
      let melodyOwner = null;
      let melodyHandle = null;
      const startMelodySound = (spatial) => {
        melodyHandle = audioApi()?.playSfx(pianoMelodyUrl(piano.melody), {
          volume: 0.5, at: soundAt(), shared: false,
          ...(spatial ? { spatial } : {})
        }) ?? null;
      };
      const clearMelody = () => {
        melodyOwner = null;
        melodyHandle = null;
      };
      const playMelody = () => {
        if (!piano.playMelody()) return false;
        melodyOwner = 'local';
        context.invalidate?.();
        startHands(false);
        startMelodySound();
        sendEvent({ type: 'melody' });
        return true;
      };
      // 自分が始めた旋律を止める（音・鍵・両手）。相手へも知らせる。
      const stopMelody = () => {
        if (melodyOwner !== 'local') return false;
        try { melodyHandle?.stop?.(); } catch { /* 鳴り終わっていたら何もしない */ }
        clearMelody();
        piano.stopMelody();
        stopHands();
        context.invalidate?.();
        sendEvent({ type: 'melodyStop' });
        return true;
      };
      context.hooks.on('multiplayer:event', (event, data, meta = {}) => {
        if (event !== eventName || !data || data.piano !== id) return;
        context.invalidate?.();
        if (data.type === 'melody') {
          if (piano.playMelody()) {
            melodyOwner = meta.id ?? 'remote';
            startMelodySound(meta.spatial?.(soundAt()));
          }
          return;
        }
        if (data.type === 'melodyStop') {
          if (melodyOwner !== null && melodyOwner === (meta.id ?? 'remote')) {
            try { melodyHandle?.stop?.(); } catch { /* 鳴り終わっていたら何もしない */ }
            clearMelody();
            piano.stopMelody();
            context.invalidate?.();
          }
          return;
        }
        const voices = voicesFor(meta.id ?? 'remote');
        if (data.type === 'noteOn' && Number.isFinite(data.note)) {
          piano.pressKey(data.note, data.velocity ?? 100);
          voices.noteOn(data.note, data.velocity ?? 100);
        } else if (data.type === 'noteOff' && Number.isFinite(data.note)) {
          piano.releaseKey(data.note);
          voices.noteOff(data.note);
        } else if (data.type === 'pedal') {
          piano.setPedal(Boolean(data.down));
          voices.setPedal(Boolean(data.down));
        }
      });

      // MIDI接続。ピアノを操作したとき（ユーザー操作の文脈）に一度だけ試みる。
      // midi プラグインが無い・使えない環境では旋律演奏とPCキーだけになる。
      let midiApi = null;
      let midiOff = null;
      const ensureMidi = () => {
        if (!useMidi) return;
        try { midiApi = context.plugin('midi', { optional: true }) ?? null; }
        catch { midiApi = null; }
        if (!midiApi) return;
        if (!midiOff) {
          midiOff = midiApi.onEvent((event) => {
            if (event.type === 'noteOn') noteOn(event.note, event.velocity);
            else if (event.type === 'noteOff') noteOff(event.note);
            else if (event.type === 'pedal' && atPiano()) setPedal(event.down);
          });
        }
        midiApi.ensureConnected();
      };

      // PCキーボード。座っている間だけ有効（移動キーと競合させない）。
      let keyboardOctave = 4;
      const keyboardHeld = new Map(); // code -> note
      let spaceHeld = false;
      const onKeyDown = (event) => {
        if (!seatedAtPiano() || event.repeat || event.metaKey || event.ctrlKey ||
            event.altKey) return;
        const target = event.target;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
            target.isContentEditable)) return;
        if (event.code === 'KeyZ' || event.code === 'KeyX') {
          keyboardOctave = Math.max(1, Math.min(7,
            keyboardOctave + (event.code === 'KeyX' ? 1 : -1)));
          return;
        }
        if (event.code === 'Space') {
          event.preventDefault();
          spaceHeld = true;
          setPedal(true);
          return;
        }
        const note = pianoKeyboardNote(event.code, keyboardOctave);
        if (note === null || keyboardHeld.has(event.code)) return;
        keyboardHeld.set(event.code, note);
        noteOn(note, 96);
      };
      const onKeyUp = (event) => {
        if (event.code === 'Space') {
          if (spaceHeld) {
            spaceHeld = false;
            setPedal(false);
          }
          return;
        }
        const note = keyboardHeld.get(event.code);
        if (note === undefined) return;
        keyboardHeld.delete(event.code);
        noteOff(note);
      };
      if (useKeyboard) {
        globalThis.addEventListener?.('keydown', onKeyDown);
        globalThis.addEventListener?.('keyup', onKeyUp);
      }
      // 鍵の沈みを進め、ピアノから離れたら（部屋が変わった場合も含む）
      // 自分が始めた旋律・残した音・ペダル・両手を止める
      // （相手が弾いている音・旋律には触らない）。
      context.hooks.on('frame', (dt) => {
        const playing = piano.isAnimating();
        piano.update(dt);
        // 旋律が最後まで鳴り終わったら所有を解く
        if (melodyOwner !== null && !piano.isPlayingMelody()) clearMelody();
        // 鍵が戻った姿は次のフレームに描かれる
        if (playing && !piano.isAnimating()) context.invalidate?.();
        if (!atPiano()) {
          if (melodyOwner === 'local') stopMelody();
          if (localHeld.size || localPedal) {
            for (const note of [...localHeld]) noteOff(note);
            keyboardHeld.clear();
            if (localPedal) setPedal(false);
          }
          stopHands();
        } else if (!seatedAtPiano()) {
          // 立ったら弾く手を止める（音と鍵は離れるまで従来どおり）。
          stopHands();
        } else if (!handsActive() &&
            (localHeld.size > 0 || (melodyOwner === 'local' && piano.isPlayingMelody()))) {
          // 立ったまま始めた演奏でも、座ればその時点から手が出る。
          startHands(localHeld.size > 0);
        }
      }, {
        active: () => piano.isAnimating() || localPedal || localHeld.size > 0 ||
          melodyOwner !== null || handsActive()
      });
      context.hooks.filter('render:rate', (rate) =>
        piano.isAnimating() ? Math.max(rate, 60) : rate);
      context.onDispose(() => {
        if (useKeyboard) {
          globalThis.removeEventListener?.('keydown', onKeyDown);
          globalThis.removeEventListener?.('keyup', onKeyUp);
        }
        midiOff?.();
        stopMelody();
        try { melodyHandle?.stop?.(); } catch { /* 鳴り終わっていたら何もしない */ }
        clearMelody();
        localVoices.stopAll();
        for (const voices of remoteVoices.values()) voices.stopAll();
        if (createdHere) piano.dispose();
      });

      if (seatRoom && piano.seat)
        context.register('seat', `${id}-bench`, { seat: { ...piano.seat, room: seatRoom } });

      // ピアノ椅子に座ったまま弾けるよう seatedOk を付ける（付けないと
      // 座位中は操作候補から外れ、座って弾けない）。
      context.register('interactable', id, {
        action() {
          // 距離は操作候補の reach が判定するので、ここでは部屋判定だけを見る。
          if (activeWhen && !activeWhen(context)) return null;
          const midiState = midiApi?.state();
          const midiLabel = midiState?.state === 'connected' && midiState.inputs.length
            ? '（MIDI接続中）'
            : '';
          return {
            target: piano.target,
            name: `${typeof name === 'function' ? name() : name}${midiLabel}`,
            verb: typeof verb === 'function' ? verb() : verb,
            reach,
            seatedOk: true,
            run() {
              if (!atPiano()) return;
              ensureMidi();
              playMelody();
            }
          };
        }
      });

      return {
        piano,
        playMelody,
        stopMelody,
        noteOn,
        noteOff,
        setPedal,
        atPiano,
        seatedAtPiano,
        midiState: () => midiApi?.state() ?? { state: 'unavailable', inputs: [] }
      };
    }
  };
}
