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
  emote,
  emotes,
  playEmote,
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
        const list = availableExpressions().map(({ id, label: name }) => ({
          label: name,
          icon: EXPRESSION_ICONS[id] ?? 'face-smile',
          active: id === active,
          run: () => setExpression(id)
        }));
        if (active) list.push({ label: label('reset'), icon: 'rotate-left', run: () => setExpression(active) });
        return list;
      }
    },
    {
      label: label('emotes'),
      icon: 'hand',
      order: 20,
      visible: () => (emotes()?.entries().length ?? 0) > 0,
      children: () =>
        emotes()
          .entries()
          .map(([id, def]) => ({
            label: def.label,
            icon: def.icon,
            active: emote.id === id,
            run: () => playEmote(id, def)
          }))
    },
    {
      label: label('speed'),
      icon: 'person-running',
      order: 30,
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
      children: () => [
        {
          label: label('avatarSelect'),
          icon: 'user',
          children: () => [
            {
              label: label('avatarDefault'),
              icon: 'user',
              active: avatar.kind === 'default',
              run: () => avatar.kind !== 'default' && avatar.reset()
            },
            // 標準のモデルがないときは、デフォルトとレガシーが同じアバターになる
            ...(avatar.hasDefaultModel
              ? [
                  {
                    label: label('avatarLegacy'),
                    icon: 'cube',
                    active: avatar.kind === 'legacy',
                    run: () => avatar.kind !== 'legacy' && avatar.reset(true)
                  }
                ]
              : []),
            {
              label: label('avatarLoad'),
              icon: 'upload',
              active: avatar.kind === 'custom',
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
      ]
    },
    // プラグインは host.menu.add('tools', ...) で「ツール」に項目を加える
    { label: label('tools'), icon: 'toolbox', order: 60, menu: 'tools' }
  ]);
  // メニューからはその場の床に座る
  host.menu.add('tools', () => [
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
