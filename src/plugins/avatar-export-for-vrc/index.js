import { createElement as el } from '../../util.js';
import { createVrcInput } from './plan.js';
import { createZip } from './zip.js';
import exporterSource from './MetaroomVrcExporter.cs?raw';
import vccTemplateInstaller from './Install-MetaroomVccTemplate.ps1?raw';
import vccTemplateLauncher from './Install-MetaroomVccTemplate.bat?raw';

const packageManifest = `{
  "name": "com.metaroom.vrchat-exporter",
  "version": "0.2.1",
  "displayName": "Metaroom VRChat Exporter",
  "description": "Generates a VRChat-ready avatar directly in the current VCC Unity project and opens the SDK Builder.",
  "unity": "2022.3",
  "author": {
    "name": "Metaroom"
  },
  "documentationUrl": "https://github.com/kmmz532/metaroom/tree/main/src/plugins/avatar-export-for-vrc",
  "dependencies": {}
}`;

const packageReadme = `# Metaroom VRChat Exporter

## Recommended first-time setup

1. Extract this ZIP.
2. Run Install-MetaroomVccTemplate.ps1 with PowerShell. It copies the official VCC Avatar template, adds the Metaroom exporter and configures UniVRM 0.128.1 in the new project's manifest.
3. Restart VRChat Creator Companion and create a project using **Metaroom Avatar Project**.
4. Open the project in Unity 2022.3.22f1. VCC supplies the VRChat Avatars SDK; the project manifest installs UniVRM.

## Generate and upload

1. Choose **MetaRoom → Generate VRChat Avatar**.
2. Select the .metaroom-vrc.json file from the Unity setup ZIP.
3. The exporter creates the prefab and scene under Assets/Metaroom/Avatars/<AvatarName>, opens the scene, selects the avatar and opens the VRChat SDK Control Panel.
4. Sign in if needed, check the avatar, then use **Build & Publish**.

For an existing VCC Avatar project, run this script with -ProjectPath <UnityProjectFolder>. It adds the UniVRM 0.128.1 project dependencies and installs the exporter into Assets/Editor.

The exporter creates project assets directly. No intermediate FBX or unitypackage is needed for VRChat upload.
`;

export const lang = {
  ja_jp: {
    'avatarExportForVrc.title': 'VRChat向けに書き出す',
    'avatarExportForVrc.instructions': 'PC版またはQuest版のUnity導入ZIPを保存します。付属のPowerShellインストーラーでVCCにMetaroom Avatarテンプレートを追加できます。テンプレートから作成したプロジェクトでは、SDKとUniVRMの準備が済んだ状態でアバターを書き出せます。',
    'avatarExportForVrc.save': 'PC版 Unity導入ZIPを保存',
    'avatarExportForVrc.saveQuest': 'Quest版 Unity導入ZIPを保存（見た目固定）',
    'avatarExportForVrc.busy': 'ZIPを準備しています…',
    'avatarExportForVrc.saved': 'Unity導入ZIPを保存しました。',
    'avatarExportForVrc.failed': 'VRChat向けのZIPを書き出せませんでした。'
  },
  en_us: {
    'avatarExportForVrc.title': 'Export for VRChat',
    'avatarExportForVrc.instructions': 'Save a PC or Quest Unity setup ZIP. Double-click Install-MetaroomVccTemplate.bat once to add the Metaroom Avatar Project template to VCC, or pass -ProjectPath to install into an existing project. Generate the avatar scene and open the VRChat SDK Control Panel.',
    'avatarExportForVrc.save': 'Save PC Unity setup ZIP',
    'avatarExportForVrc.saveQuest': 'Save Quest Unity setup ZIP (fixed appearance)',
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
            const basename = safeName(name);
            const folder = `Metaroom_${basename}`;
            const vrmBinary = Uint8Array.from(atob(result.vrm), (character) => character.charCodeAt(0));
            const files = [
              { name: `${folder}/${basename}${quest ? '-quest' : ''}.metaroom-vrc.json`, data: JSON.stringify(result) },
              { name: `${folder}/Avatar.vrm`, data: vrmBinary },
              { name: `${folder}/UnityPackage/package.json`, data: packageManifest },
              { name: `${folder}/UnityPackage/README.md`, data: packageReadme },
              { name: `${folder}/Install-MetaroomVccTemplate.ps1`, data: vccTemplateInstaller },
              { name: `${folder}/Install-MetaroomVccTemplate.bat`, data: vccTemplateLauncher },
              { name: `${folder}/UnityPackage/Editor/MetaroomVrcExporter.cs`, data: exporterSource },
              { name: `${folder}/README.txt`, data: packageReadme }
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
        body.append(el('p', '', { textContent: text('instructions') }), save, saveQuest, status);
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
