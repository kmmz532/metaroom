// 画面の端に開き、アバターを正面から見ながら操作する画面。背景のドラッグで視点を回せる
import { VIEW } from '../../player/view-camera.js';

export function openBesideAvatar({ dialog, title, body, view, rotate }) {
  const { mode } = view.state;
  const onDrag = (dx, dy) => rotate(dx * 0.008, dy * 0.005);
  if (!dialog.openDialog('avatar-customize', title, body, null, { onDrag })) return false;
  if (mode !== VIEW.SECOND) view.setMode(VIEW.SECOND);
  dialog.onDialogClose(() => {
    if (mode !== VIEW.SECOND && view.state.mode === VIEW.SECOND) view.setMode(mode);
  });
  return true;
}
