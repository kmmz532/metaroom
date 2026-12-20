// アクションメニューの標準の項目（表情・エモート・速度・視点・アバター・ツール）
import { availableExpressions, getActiveExpression, setExpression } from '@metaroom/avatar/avatar-expression-state.js';
import { VIEW } from './view-camera.js';

// アクションメニューのアイコン（Font Awesome の名前から fa- を除いたもの）
const EXPRESSION_ICONS = {
  joy: 'face-laugh-beam',
  angry: 'face-angry',
  sad: 'face-sad-tear',
  surprised: 'face-surprise',
  wink: 'face-grin-wink',
  blink: 'face-tired',
  jito: 'face-rolling-eyes'
};
const SPEED_ICONS = [
  'person-walking',
  'person-walking',
  'person-walking-arrow-right',
  'person-running',
  'person-running'
];
const VIEW_ICONS = { [VIEW.FIRST]: 'eye', [VIEW.SECOND]: 'user', [VIEW.THIRD]: 'street-view' };

export function registerPlayerMenu({
  host,
  t,
  avatar,
  movement,
  view,
  photo,
  facePreview,
  emote,
  emotes,
  playEmote,
  armControl,
  sitState,
  sitting,
  keyboardLock,
  toggleFullscreen
}) {
  const label = (key) => t(`metaroom.player.menu.${key}`);
  host.menu.add('root', () => [
    {
      label: label('expression'),
      icon: 'face-smile',
      order: 10,
      // 表情（ブレンドシェイプ）を持つアバターのときだけ出す
      visible: () => availableExpressions().length > 0,
      children: () => {
        const active = getActiveExpression();
        return host.hooks.applyFilters('player:expression-items', availableExpressions().map(({ id, label: name }) => ({
          id,
          label: name,
          icon: EXPRESSION_ICONS[id] ?? 'face-smile',
          active: id === active,
          run: () => setExpression(id) // 同じ表情をもう一度選ぶと元に戻す
        })));
      },
      // プラグインは host.menu.add('expression', ...) で項目を加える
      menu: 'expression'
    },
    {
      label: label('emotes'),
      icon: 'hand',
      order: 20,
      visible: () => Boolean(armControl) || (emotes()?.entries().length ?? 0) > 0 || host.menu.list('emotes').length > 0,
      children: () => [
        ...(armControl ? [{
          label: label('armControl'),
          icon: 'hand',
          active: armControl.active(),
          disabled: !armControl.available(),
          run: armControl.toggle
        }] : []),
        ...(emotes()?.entries() ?? []).map(([id, def]) => ({
          label: def.label,
          icon: def.icon,
          active: emote.id === id,
          run: () => playEmote(id, def)
        }))
      ],
      // プラグインは host.menu.add('emotes', ...) で項目を加える
      menu: 'emotes'
    },
    {
      label: label('speed'),
      icon: 'person-running',
      order: 30,
      disabled: !host.hooks.applyFilters('player:speed-selection-enabled', true),
      children: () =>
        movement.SPEED_LEVELS.map((level, i) => ({
          label: level.label,
          icon: SPEED_ICONS[i],
          active: movement.state.speedLevel === i,
          run: () => movement.setSpeedLevel(i)
        }))
    },
    {
      label: label('view'),
      icon: 'video',
      order: 40,
      children: () => [
        ...[VIEW.FIRST, VIEW.SECOND, VIEW.THIRD].map((mode) => ({
          label: t(`metaroom.player.view.${mode}`),
          icon: VIEW_ICONS[mode],
          active: view.state.mode === mode,
          run: () => view.setMode(mode)
        })),
        { label: label('photo'), icon: 'camera', run: () => photo.toggle() }
      ]
    },
    {
      label: label('avatar'),
      icon: 'user-gear',
      order: 50,
      menu: 'avatar'
    },
    // プラグインは host.menu.add('avatar', ...)・host.menu.add('tools', ...) で「アバター」「ツール」に項目を加える
    { label: label('tools'), icon: 'toolbox', order: 60, menu: 'tools' }
  ]);
  host.menu.add('avatar', () => [
    {
      label: `${label('height')} (${Math.round(avatar.height * 100)}cm)`,
      icon: 'ruler-vertical',
      order: 5,
      children: () => [
        {
          label: label('heightDecrease'),
          icon: 'minus',
          disabled: avatar.heightScale - 0.05 / avatar.baseHeight < 0.6 - 0.0005,
          run: () => avatar.setHeightScale(avatar.heightScale - 0.05 / avatar.baseHeight)
        },
        {
          label: label('heightReset'),
          icon: 'rotate-left',
          active: Math.abs(avatar.heightScale - 1) < 0.001,
          run: () => avatar.setHeightScale(1)
        },
        {
          label: label('heightIncrease'),
          icon: 'plus',
          disabled: avatar.heightScale + 0.05 / avatar.baseHeight > 1.5 + 0.0005,
          run: () => avatar.setHeightScale(avatar.heightScale + 0.05 / avatar.baseHeight)
        }
      ]
    },
    {
      label: label('avatarSelect'),
      icon: 'user',
      order: 10,
      children: () => [
        // 標準のモデルがないときは、箱を組み合わせたアバターだけを出す
        ...(avatar.defaultIds.length > 0 ? [...avatar.defaultIds, 'legacy'] : ['legacy']).map((id) => ({
          label: id === 'legacy' && avatar.defaultIds.length > 0 ? label('avatarLegacy') : avatar.defaultName(id),
          icon: id === 'legacy' ? 'cube' : 'user',
          active: avatar.choice === id,
          run: () => avatar.choice !== id && avatar.reset(id)
        })),
        {
          label: label('avatarLoad'),
          icon: 'upload',
          active: avatar.choice === 'custom',
          dialog: true,
          run: () => avatar.pickFiles()
        }
      ]
    },
    ...(avatar.availableParts().length > 0
      ? [
          {
            label: label('parts'),
            icon: 'hat-cowboy',
            order: 20,
            children: () =>
              avatar.availableParts().map((part) => ({
                label: part.label,
                icon: part.visible ? 'eye' : 'eye-slash',
                active: part.visible,
                run: () => avatar.togglePart(part.index)
              }))
          }
        ]
      : [])
  ]);
  // メニューからはその場の床に座る
  host.menu.add('tools', () => [
    {
      label: label('facePreview'),
      icon: 'face-smile',
      order: 20,
      active: facePreview.state.enabled,
      run: () => facePreview.toggle()
    },
    {
      label: label(sitState.active ? 'stand' : 'sit'),
      icon: 'chair',
      order: 10,
      run: () => (sitState.active ? sitting.standUp() : sitting.sitOnFloor())
    },
    {
      label: label(keyboardLock.state.locked ? 'fullscreenExit' : 'fullscreen'),
      icon: keyboardLock.state.locked ? 'compress' : 'expand',
      order: 80,
      dialog: true,
      run: toggleFullscreen
    }
  ]);
}
