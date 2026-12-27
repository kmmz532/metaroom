import { runCommand } from './controls.js';

// コントローラーのボタンに割り当てる標準の操作。アプリや別のプラグインが登録済みなら、そちらを使う
export function registerStandardCommands(context) {
  const commands = context.registry('command');
  const standard = {
    action: () => runCommand(commands, 'interact'),
    back: () => {
      if (context.ui?.dialog?.isDialogOpen()) context.ui.dialog.closeDialog();
      else context.hooks.applyFilters('escape', false);
    },
    settings: () => context.settings.open()
  };
  for (const [id, run] of Object.entries(standard)) if (!commands.has(id)) context.register('command', id, run);
}
