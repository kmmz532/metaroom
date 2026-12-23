import { createElement as el } from '../../util.js';
import { createVrcInput } from './plan.js';
import { createZip } from './zip.js';
import exporterSource from './com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs?raw';
import vccTemplateInstaller from './Install-MetaroomVccTemplate.ps1?raw';
import vccTemplateLauncher from './Install-MetaroomVccTemplate.bat?raw';

const setupReadme = `Metaroom VRChat avatar setup

1. Run Install-MetaroomVccTemplate.bat once to add the Metaroom Avatar Project template to VCC.
2. Create or reuse a VCC Avatar project with Unity 2022.3.22f1.
3. Extract the PC + Quest ZIP and choose MetaRoom > Generate PC + Quest Avatars. Select the PC JSON once; Unity automatically generates both variants.
4. The PC and Quest prefabs share an avatarLinkId; the project stores their common VRChat Blueprint ID in Assets/Metaroom/AvatarLinks.
5. Sign in through the VRChat SDK Control Panel. Select the generated avatar and choose MetaRoom > Upload Selected Avatar (Current Platform). On the first upload, select a square thumbnail image.
6. Upload the PC prefab with the Windows target, switch Unity to Android (Android Build Support required), then upload the Quest prefab with the same command. Both update the same VRChat avatar.

For an existing VCC Avatar project, close Unity and run:
Install-MetaroomVccTemplate.bat -ProjectPath "C:/path/to/UnityProject"

The installer adds UniVRM 0.128.1 and the Metaroom exporter. Git for Windows must be available on PATH.
`;

export const lang = {
  ja_jp: {
    'avatarExportForVrc.title': 'VRChat向けに書き出す',
    'avatarExportForVrc.instructions': 'PC版・Quest版をまとめたZIPを保存できます。両方を同じUnityプロジェクトに生成するとBlueprint IDを共有し、VRChat SDK公開APIから現在のプラットフォーム向けにアップロードできます。',
    'avatarExportForVrc.save': 'PC版 Unity導入ZIPを保存',
    'avatarExportForVrc.saveQuest': 'Quest版 Unity導入ZIPを保存（見た目固定）',
    'avatarExportForVrc.savePair': 'PC + Quest版をまとめて保存',
    'avatarExportForVrc.busy': 'ZIPを準備しています…',
    'avatarExportForVrc.saved': 'Unity導入ZIPを保存しました。',
    'avatarExportForVrc.failed': 'VRChat向けのZIPを書き出せませんでした。'
  },
  en_us: {
    'avatarExportForVrc.title': 'Export for VRChat',
    'avatarExportForVrc.instructions': 'Save a combined PC + Quest ZIP. Generate both variants in the same Unity project to share one Blueprint ID, then upload the current platform through the VRChat SDK public API.',
    'avatarExportForVrc.save': 'Save PC Unity setup ZIP',
    'avatarExportForVrc.saveQuest': 'Save Quest Unity setup ZIP (fixed appearance)',
    'avatarExportForVrc.savePair': 'Save PC + Quest bundle',
    'avatarExportForVrc.busy': 'Preparing ZIP…',
    'avatarExportForVrc.saved': 'Unity setup ZIP saved.',
    'avatarExportForVrc.failed': 'Could not export the VRChat ZIP.'
  }
};

const sourceOf = (customization) => customization?.sourceFiles?.find(({ name }) => /\.vrm$/i.test(name))?.blob;
const supported = (avatar) => /^(kernel|shell|pixel|voxel)$/.test(avatar.modelId ?? '') && Boolean(sourceOf(avatar.customization));

function safeName(name) {
  return name.replace(/[\\\\/:*?"<>|]/g, '_').trim() || 'avatar';
}

export default function avatarExportForVrc({ player: { avatar } }) {
  return {
    id: 'avatar-export-for-vrc',
    requires: ['avatar-customize'],
    setup({ t, menu, ui: { dialog } }) {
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
        const savePair = el('button', 'btn', { type: 'button', textContent: text('savePair') });
        const avatarLinkId = crypto.randomUUID();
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
            result.avatarLinkId = avatarLinkId;
            const basename = safeName(name);
            const folder = `Metaroom_${basename}`;
            const files = [
              { name: `${folder}/${basename}${quest ? '-quest' : ''}.metaroom-vrc.json`, data: JSON.stringify(result) },
              { name: `${folder}/Install-MetaroomVccTemplate.ps1`, data: vccTemplateInstaller },
              { name: `${folder}/Install-MetaroomVccTemplate.bat`, data: vccTemplateLauncher },
              { name: `${folder}/MetaroomExporter/Editor/MetaroomVrcExporter.cs`, data: exporterSource },
              { name: `${folder}/README.txt`, data: setupReadme }
            ];
            const archive = await createZip(files);
            const link = el('a', '', {
              href: URL.createObjectURL(archive),
              download: `${folder}${quest ? '-Quest' : ''}.zip`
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
        const savePairData = async () => {
          if (avatar.customization?.definition !== definition) return;
          const { value } = customization;
          save.disabled = saveQuest.disabled = savePair.disabled = true;
          status.textContent = text('busy');
          try {
            const [pcResult, questResult] = await Promise.all([
              createVrcInput({ source, value, definition, label, quest: false, name }),
              createVrcInput({ source, value, definition, label, quest: true, name: `${name} Quest` })
            ]);
            pcResult.avatarLinkId = questResult.avatarLinkId = avatarLinkId;
            const basename = safeName(name);
            const folder = `Metaroom_${basename}`;
            const files = [
              { name: `${folder}/${basename}.metaroom-vrc.json`, data: JSON.stringify(pcResult) },
              { name: `${folder}/${basename}-quest.metaroom-vrc.json`, data: JSON.stringify(questResult) },
              { name: `${folder}/Install-MetaroomVccTemplate.ps1`, data: vccTemplateInstaller },
              { name: `${folder}/Install-MetaroomVccTemplate.bat`, data: vccTemplateLauncher },
              { name: `${folder}/MetaroomExporter/Editor/MetaroomVrcExporter.cs`, data: exporterSource },
              { name: `${folder}/README.txt`, data: setupReadme }
            ];
            const archive = await createZip(files);
            const link = el('a', '', {
              href: URL.createObjectURL(archive),
              download: `${folder}-PC-Quest.zip`
            });
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 2000);
            status.textContent = text('saved');
          } catch (error) {
            console.warn('VRChat paired avatar export failed', error);
            status.textContent = text('failed');
          } finally {
            save.disabled = saveQuest.disabled = savePair.disabled = false;
          }
        };
        savePair.addEventListener('click', savePairData);
        body.append(el('p', '', { textContent: text('instructions') }), save, saveQuest, savePair, status);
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
