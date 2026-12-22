import { createElement as el } from '../../util.js';
import { createVrcInput } from './plan.js';

export const lang = {
  ja_jp: {
    'avatarExportForVrc.title': 'VRChat向けに書き出す',
    'avatarExportForVrc.instructions': '① VRChat Creator CompanionでAvatarプロジェクトを作成し、UniVRM 0.xを導入。② 下の2つのファイルを保存し、MetaroomVrcExporter.csをAssets/Editorへ配置。③ UnityでMetaRoom → Generate VRChat Avatar Packageを選び、生成用JSONと保存先を指定。④ 出力されたunitypackageをAvatarプロジェクトへ取り込み、Avatar.unityを開いてSDKのBuild & Testを実行します。',
    'avatarExportForVrc.save': '生成用データを保存',
    'avatarExportForVrc.saveQuest': 'Quest向け生成用データを保存（見た目固定）',
    'avatarExportForVrc.tool': 'Unity Editorツールを保存',
    'avatarExportForVrc.busy': '生成用データを準備しています…',
    'avatarExportForVrc.saved': '生成用データを保存しました。',
    'avatarExportForVrc.failed': 'VRChat向けのデータを書き出せませんでした。'
  },
  en_us: {
    'avatarExportForVrc.title': 'Export for VRChat',
    'avatarExportForVrc.instructions': '1. Create a VRChat Avatar project in VRChat Creator Companion and install UniVRM 0.x. 2. Save both files below and place MetaroomVrcExporter.cs in Assets/Editor. 3. In Unity, choose MetaRoom → Generate VRChat Avatar Package, then select the generation JSON and output path. 4. Import the generated unitypackage into the Avatar project, open Avatar.unity, and run the SDK Build & Test.',
    'avatarExportForVrc.save': 'Save generation data',
    'avatarExportForVrc.saveQuest': 'Save Quest generation data (fixed appearance)',
    'avatarExportForVrc.tool': 'Save Unity Editor tool',
    'avatarExportForVrc.busy': 'Preparing generation data…',
    'avatarExportForVrc.saved': 'Generation data saved.',
    'avatarExportForVrc.failed': 'Could not export VRChat avatar data.'
  }
};

const editorScript = new URL('./MetaroomVrcExporter.cs', import.meta.url).href;
const sourceOf = (customization) => customization?.sourceFiles?.find(({ name }) => /\.vrm$/i.test(name))?.blob;
const supported = (avatar) => /^(kernel|shell|pixel|voxel)$/.test(avatar.modelId ?? '') && Boolean(sourceOf(avatar.customization));

export default function avatarExportForVrc({ player: { avatar } }) {
  return {
    id: 'avatar-export-for-vrc',
    requires: ['avatar-customize'],
    setup({ t, menu, dialog }) {
      const text = (key) => t(`avatarExportForVrc.${key}`);
      function open() {
        if (!supported(avatar)) return false;
        const customization = avatar.customization;
        const source = sourceOf(customization);
        const name = avatar.name;
        const body = el('div');
        const status = el('p');
        status.setAttribute('role', 'status');
        const save = el('button', 'btn', { type: 'button', textContent: text('save') });
        const saveQuest = el('button', 'btn', { type: 'button', textContent: text('saveQuest') });
        const tool = el('a', 'btn', { href: editorScript, download: 'MetaroomVrcExporter.cs', textContent: text('tool') });
        const label = (kind, item) => item.label ?? (kind === 'toggle'
          ? t(`metaroom.avatar.part.${item.id}`)
          : t(`avatarCustomize.${kind}.${item.id}`));
        const { definition } = customization;
        const saveData = (quest) => async () => {
          if (avatar.customization?.definition !== definition) return;
          const { value } = customization;
          save.disabled = saveQuest.disabled = true;
          status.textContent = text('busy');
          try {
            const result = await createVrcInput({
              source, value, definition, label, quest,
              name: quest ? `${name} Quest` : name
            });
            const file = new Blob([JSON.stringify(result)], { type: 'application/json' });
            const basename = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'avatar';
            const link = el('a', '', {
              href: URL.createObjectURL(file),
              download: `${basename}${quest ? '-quest' : ''}.metaroom-vrc.json`
            });
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 2000);
            status.textContent = text('saved');
          } catch (error) {
            console.warn('VRChat avatar export failed', error);
            status.textContent = text('failed');
          } finally {
            save.disabled = saveQuest.disabled = false;
          }
        };
        save.addEventListener('click', saveData(false));
        saveQuest.addEventListener('click', saveData(true));
        body.append(el('p', '', { textContent: text('instructions') }), save, saveQuest, tool, status);
        return dialog.openDialog('avatar-export-for-vrc', text('title'), body);
      }
      menu.add('avatar', () => ({
        label: text('title'), icon: 'download', order: 31,
        visible: () => supported(avatar), dialog: true, run: open
      }));
      return { open };
    }
  };
}
