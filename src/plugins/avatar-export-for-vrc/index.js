import { createElement as el } from '../../util.js';
import { createVrcInput, FEATURES, REQUIRED_PARTS } from './plan.js';
import { rankOf } from './performance.js';
import { createZip } from './zip.js';
import exporterSource from './com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs?raw';
import vccTemplateInstaller from './Install-MetaroomVccTemplate.ps1?raw';
import vccTemplateLauncher from './Install-MetaroomVccTemplate.bat?raw';
import './style.css';

const setupReadme = `Metaroom VRChat avatar setup

1. Run Install-MetaroomVccTemplate.bat once to add the Metaroom Avatar Project template to VCC.
2. Create or reuse a VCC Avatar project with Unity 2022.3.22f1.
3. Extract the PC + Quest ZIP and choose MetaRoom > Generate PC + Quest Avatars. Select the PC JSON once; Unity automatically generates both variants.
4. The PC and Quest prefabs share an avatarLinkId; the project stores their common VRChat Blueprint ID in Assets/Metaroom/AvatarLinks.
5. Drag the generated prefab from Assets/Metaroom/Avatars into a scene. Sign in through the VRChat SDK Control Panel, select the avatar in the scene and choose MetaRoom > Upload Selected Avatar (Current Platform). On the first upload, select a square thumbnail image.
6. Upload the PC prefab with the Windows target, switch Unity to Android (Android Build Support required), then upload the Quest prefab with the same command. Both update the same VRChat avatar.

For an existing VCC Avatar project, close Unity and run:
Install-MetaroomVccTemplate.bat -ProjectPath "C:/path/to/UnityProject"

The installer adds UniVRM 0.128.1 and the Metaroom exporter. Git for Windows must be available on PATH.
`;

export const lang = {
  ja_jp: {
    'avatarExportForVrc.title': 'VRChat向けに書き出す',
    'avatarExportForVrc.platform': '出力する版',
    'avatarExportForVrc.platform.both': 'PC版とQuest版',
    'avatarExportForVrc.platform.pc': 'PC版のみ',
    'avatarExportForVrc.platform.quest': 'Quest版のみ',
    'avatarExportForVrc.wardrobe': '書き出すパーツ',
    'avatarExportForVrc.wardrobe.worn': '着ているものだけ',
    'avatarExportForVrc.wardrobe.all': 'すべて',
    'avatarExportForVrc.wardrobe.parts': '部位',
    'avatarExportForVrc.wardrobe.note': '選んだパーツはVRChat内で切り替えられます。着ている衣装と、表情に使う顔・瞳は外せません。Quest版は、含める数が多いほど形が粗くなります。色の変更はPC版のみ対応します。',
    'avatarExportForVrc.features': 'VRChat内の操作',
    'avatarExportForVrc.features.expressionMenu': '表情のメニュー',
    'avatarExportForVrc.features.expressionParts': '目・眉・口の個別調節（色の変更と併用すると、調節できる表情が減ります）',
    'avatarExportForVrc.features.gestures': 'ハンドジェスチャーの表情',
    'avatarExportForVrc.features.colors': '色の変更（PC版のみ、陰影が簡略化されます）',
    'avatarExportForVrc.features.vrcEmotes': 'VRChat標準のエモート',
    'avatarExportForVrc.emotes': 'MetaRoomのエモート',
    'avatarExportForVrc.rank': 'パフォーマンスランクの見込み',
    'avatarExportForVrc.rank.note': '三角形が上限を超える場合は、自動で減らします。正式なランクはUnityでの生成後に確認できます。',
    'avatarExportForVrc.rank.item': '項目',
    'avatarExportForVrc.rank.overall': '総合',
    'avatarExportForVrc.rank.triangles': '三角形',
    'avatarExportForVrc.rank.skinnedMeshes': 'スキンメッシュ',
    'avatarExportForVrc.rank.materials': 'マテリアル',
    'avatarExportForVrc.rank.bones': 'ボーン',
    'avatarExportForVrc.rank.textureMegabytes': 'テクスチャ（MB）',
    'avatarExportForVrc.rank.physBones': 'PhysBone',
    'avatarExportForVrc.rank.physBoneTransforms': 'PhysBoneの影響を受けるボーン',
    'avatarExportForVrc.rank.physBoneColliders': 'PhysBoneのコライダー',
    'avatarExportForVrc.rank.physBoneChecks': 'PhysBoneの衝突判定',
    'avatarExportForVrc.save': 'ZIPを保存',
    'avatarExportForVrc.measuring': 'ランクを計算しています…',
    'avatarExportForVrc.measureFailed': 'ランクを計算できませんでした。',
    'avatarExportForVrc.busy': 'ZIPを準備しています…',
    'avatarExportForVrc.saved': 'ZIPを保存しました。',
    'avatarExportForVrc.failed': 'VRChat向けのZIPを書き出せませんでした。'
  },
  en_us: {
    'avatarExportForVrc.title': 'Export for VRChat',
    'avatarExportForVrc.platform': 'Versions',
    'avatarExportForVrc.platform.both': 'PC and Quest',
    'avatarExportForVrc.platform.pc': 'PC only',
    'avatarExportForVrc.platform.quest': 'Quest only',
    'avatarExportForVrc.wardrobe': 'Parts to export',
    'avatarExportForVrc.wardrobe.worn': 'Worn only',
    'avatarExportForVrc.wardrobe.all': 'All',
    'avatarExportForVrc.wardrobe.parts': 'Body parts',
    'avatarExportForVrc.wardrobe.note': 'Selected parts can be switched in VRChat. The worn outfit, and the face and eyes used for expressions, are always included. The Quest version loses detail as more items are included. Colours can be changed on PC only.',
    'avatarExportForVrc.features': 'Controls in VRChat',
    'avatarExportForVrc.features.expressionMenu': 'Expression menu',
    'avatarExportForVrc.features.expressionParts': 'Separate eye, brow and mouth controls (fewer with colour changes)',
    'avatarExportForVrc.features.gestures': 'Hand gesture expressions',
    'avatarExportForVrc.features.colors': 'Colour changes (PC only, simplified shading)',
    'avatarExportForVrc.features.vrcEmotes': 'Standard VRChat emotes',
    'avatarExportForVrc.emotes': 'MetaRoom emotes',
    'avatarExportForVrc.rank': 'Estimated performance rank',
    'avatarExportForVrc.rank.note': 'Triangles over the limit are reduced automatically. The official rank is available after generation in Unity.',
    'avatarExportForVrc.rank.item': 'Item',
    'avatarExportForVrc.rank.overall': 'Overall',
    'avatarExportForVrc.rank.triangles': 'Triangles',
    'avatarExportForVrc.rank.skinnedMeshes': 'Skinned meshes',
    'avatarExportForVrc.rank.materials': 'Material slots',
    'avatarExportForVrc.rank.bones': 'Bones',
    'avatarExportForVrc.rank.textureMegabytes': 'Textures (MB)',
    'avatarExportForVrc.rank.physBones': 'PhysBones',
    'avatarExportForVrc.rank.physBoneTransforms': 'PhysBone transforms',
    'avatarExportForVrc.rank.physBoneColliders': 'PhysBone colliders',
    'avatarExportForVrc.rank.physBoneChecks': 'PhysBone collision checks',
    'avatarExportForVrc.save': 'Save ZIP',
    'avatarExportForVrc.measuring': 'Calculating the rank…',
    'avatarExportForVrc.measureFailed': 'Could not calculate the rank.',
    'avatarExportForVrc.busy': 'Preparing ZIP…',
    'avatarExportForVrc.saved': 'ZIP saved.',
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
    setup({ t, menu, plugin, registry, ui: { dialog } }) {
      const text = (key) => t(`avatarExportForVrc.${key}`);
      function open() {
        if (!supported(avatar)) return false;
        const customization = avatar.customization;
        const source = sourceOf(customization);
        const name = avatar.name;
        const { definition } = customization;
        const avatarLinkId = crypto.randomUUID();
        const label = (kind, item) => item.label ?? (kind === 'toggle'
          ? t(`metaroom.avatar.part.${item.id}`)
          : t(`avatarCustomize.${kind}.${item.id}`));
        const body = el('div', 'vrc-export');
        const select = (key, values) => {
          const field = el('label', 'vrc-export-row');
          const input = el('select');
          for (const value of values) input.append(el('option', '', { value, textContent: text(`${key}.${value}`) }));
          field.append(el('span', '', { textContent: text(key) }), input);
          return { field, input };
        };
        const platform = select('platform', ['both', 'pc', 'quest']);

        // 書き出すパーツの一覧。着ている衣装と、表情に使う部位は外せない
        const wardrobe = el('div', 'vrc-export-row');
        const presets = el('div', 'vrc-export-presets');
        wardrobe.append(el('span', '', { textContent: text('wardrobe') }), presets);
        const items = el('div', 'vrc-export-items');
        const checks = [];
        const parts = [];
        const hidden = new Set(customization.value.hidden ?? []);
        for (const choice of definition.choices) {
          if (!choice.options.some(({ nodes }) => nodes?.length)) continue;
          const group = el('fieldset');
          group.append(el('legend', '', { textContent: label('choice', choice) }));
          for (const option of choice.options) {
            const worn = (customization.value.choices[choice.id] ?? choice.value) === option.id;
            const input = el('input', '', { type: 'checkbox', checked: worn, disabled: worn });
            const row = el('label', 'vrc-export-row');
            row.append(el('span', '', { textContent: label('option', option) }), input);
            group.append(row);
            checks.push({ choice: choice.id, option: option.id, input });
          }
          items.append(group);
        }
        const partGroup = el('fieldset');
        partGroup.append(el('legend', '', { textContent: text('wardrobe.parts') }));
        for (const toggle of definition.toggles) {
          if (!toggle.nodes.length) continue;
          const input = el('input', '', { type: 'checkbox', checked: true, disabled: REQUIRED_PARTS.includes(toggle.id) });
          const row = el('label', 'vrc-export-row');
          row.append(el('span', '', { textContent: label('toggle', toggle) }), input);
          partGroup.append(row);
          parts.push({ id: toggle.id, input });
        }
        if (parts.length) items.append(partGroup);
        const presetButtons = ['worn', 'all'].map((preset) => {
          const button = el('button', 'btn', { type: 'button', textContent: text(`wardrobe.${preset}`) });
          button.addEventListener('click', () => {
            // 外せない項目は、いつも選んだままにする
            for (const { input } of checks) if (!input.disabled) input.checked = preset === 'all';
            for (const { id, input } of parts) if (!input.disabled) input.checked = preset === 'all' || !hidden.has(id);
            measure();
          });
          return button;
        });
        presets.append(...presetButtons);

        // VRChat 内で使う操作と、書き出すエモート
        const extras = el('div', 'vrc-export-items');
        const switches = (title, list) => {
          if (!list.length) return [];
          const group = el('fieldset');
          group.append(el('legend', '', { textContent: title }));
          for (const { label: name, input } of list) {
            const row = el('label', 'vrc-export-row');
            row.append(el('span', '', { textContent: name }), input);
            group.append(row);
          }
          extras.append(group);
          return list;
        };
        const checkbox = (checked) => el('input', '', { type: 'checkbox', checked });
        const features = switches(text('features'), Object.entries(FEATURES).map(([id, on]) => (
          { id, label: text(`features.${id}`), input: checkbox(on) })));
        const emotes = switches(text('emotes'), [
          ...registry('emote').values().map((def) => ({ label: def.label, def })),
          ...plugin('emote-customize', { optional: true })?.presets() ?? []
        ].map((emote) => ({ ...emote, input: checkbox(true) })));
        const controls = [...features, ...emotes].map(({ input }) => input);

        const rank = el('table', 'vrc-export-rank');
        const status = el('p');
        status.setAttribute('role', 'status');
        const save = el('button', 'btn btn-blue', { type: 'button', textContent: text('save') });

        const targets = () => ({ both: ['pc', 'quest'], pc: ['pc'], quest: ['quest'] })[platform.input.value];
        const include = () => {
          const chosen = {};
          for (const { choice, option, input } of checks) if (input.checked) (chosen[choice] ??= []).push(option);
          return chosen;
        };
        const build = (target, options) => createVrcInput({
          source, value: customization.value, definition, label, include: include(),
          parts: parts.filter(({ input }) => input.checked).map(({ id }) => id), quest: target === 'quest',
          features: Object.fromEntries(features.map(({ id, input }) => [id, input.checked])),
          emotes: emotes.filter(({ input }) => input.checked).map(({ label: emote, def }) => ({ label: emote, def })),
          name: target === 'quest' ? `${name} Quest` : name, ...options
        });
        const isCurrent = () => avatar.customization?.definition === definition;

        const showRank = (results) => {
          const cell = (tag, content, rated) => {
            const element = el(tag, '', { textContent: content });
            if (rated) element.dataset.rank = rated;
            return element;
          };
          const row = (...cells) => { const line = el('tr'); line.append(...cells); return line; };
          const rankName = (id) => id.replace('VeryPoor', 'Very Poor');
          const number = (value) => value.toLocaleString(undefined, { maximumFractionDigits: 0 });
          rank.replaceChildren(
            el('caption', '', { textContent: text('rank') }),
            row(cell('th', text('rank.item')), ...results.map(({ target }) => cell('th', target === 'pc' ? 'PC' : 'Quest'))),
            row(cell('th', text('rank.overall')), ...results.map((result) => cell('td', rankName(result.rank), result.rank))),
            ...results[0].items.map(({ key }, i) => row(cell('th', text(`rank.${key}`)),
              ...results.map(({ items: list }) => cell('td', `${number(list[i].value)} · ${rankName(list[i].rank)}`, list[i].rank))))
          );
        };
        // 設定を続けて変えたときは、最後の設定の結果だけを表示する
        let request = 0;
        async function measure() {
          const current = ++request;
          status.textContent = text('measuring');
          rank.setAttribute('aria-busy', 'true');
          try {
            const results = [];
            for (const target of targets()) {
              const { stats } = await build(target, { dryRun: true });
              if (current !== request) return;
              results.push({ target, ...rankOf(stats, target) });
            }
            showRank(results);
            status.textContent = '';
          } catch (error) {
            if (current !== request) return;
            console.warn('VRChat performance estimate failed', error);
            rank.replaceChildren();
            status.textContent = text('measureFailed');
          } finally {
            if (current === request) rank.removeAttribute('aria-busy');
          }
        }

        async function saveZip() {
          if (!isCurrent()) return;
          request++; // 計算中の見込みは破棄する
          const inputs = [platform.input, ...presetButtons, save, ...controls, ...[...checks, ...parts].map(({ input }) => input)].filter(({ disabled }) => !disabled);
          for (const input of inputs) input.disabled = true;
          status.textContent = text('busy');
          try {
            const basename = safeName(name);
            const folder = `Metaroom_${basename}`;
            const list = targets();
            const files = [];
            for (const target of list) {
              const data = JSON.stringify({ ...await build(target), avatarLinkId });
              files.push({ name: `${folder}/${basename}${target === 'quest' ? '-quest' : ''}.metaroom-vrc.json`, data });
            }
            files.push(
              { name: `${folder}/Install-MetaroomVccTemplate.ps1`, data: vccTemplateInstaller },
              { name: `${folder}/Install-MetaroomVccTemplate.bat`, data: vccTemplateLauncher },
              { name: `${folder}/MetaroomExporter/Editor/MetaroomVrcExporter.cs`, data: exporterSource },
              { name: `${folder}/README.txt`, data: setupReadme }
            );
            const link = el('a', '', {
              href: URL.createObjectURL(await createZip(files)),
              download: `${folder}-${list.map((target) => target === 'pc' ? 'PC' : 'Quest').join('-')}.zip`
            });
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 2000);
            status.textContent = text('saved');
          } catch (error) {
            console.warn('VRChat avatar export failed', error);
            status.textContent = text('failed');
          } finally {
            for (const input of inputs) input.disabled = false;
          }
        }
        for (const input of [platform.input, ...[...checks, ...parts].map(({ input }) => input)])
          input.addEventListener('change', measure);
        save.addEventListener('click', saveZip);
        body.append(platform.field, wardrobe, items, el('p', '', { textContent: text('wardrobe.note') }), extras,
          rank, el('p', '', { textContent: text('rank.note') }), status);
        if (dialog.openDialog('avatar-export-for-vrc', text('title'), body, save) === false) return false;
        measure();
        return true;
      }
      menu.add('avatar', () => ({
        label: text('title'), icon: 'download', order: 31,
        visible: () => supported(avatar), dialog: true, run: open
      }));
      return { open };
    }
  };
}
