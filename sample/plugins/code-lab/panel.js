import * as THREE from 'three';
import { createHologram } from 'metaroom/plugins/hologram/index.js';
import { createCodeLabUIHost } from './ui-host.js';
import {
  getCodeLabCompletions, getCodeLabSignatureHelp,
  highlightCodeLabSyntax, applyCodeLabEditorKey
} from './editor.js';
import { createCodeLabRuntime } from './runtime.js';

export { getCodeLabCompletions, getCodeLabSignatureHelp, highlightCodeLabSyntax, applyCodeLabEditorKey };


export function getCodeLabErrorLine(error) {
  const stack = String(error?.stack || '');
  for (const pattern of [/metaroom-code-lab-user\.js:(\d+):\d+/, /<anonymous>:(\d+):\d+/]) {
    const match = stack.match(pattern);
    if (match) return Math.max(1, Number(match[1]) - 3);
  }
  return null;
}

export { createCodeLabRuntime } from './runtime.js';

export function installCodeLab({ x, z, group, hooks, host, localPlayer, camera, nameplate, invalidate = () => {}, examples = [], challenges = [], evaluateChallenge = () => ({ passed: false, message: '' }), storageKey = 'metaroom.code-lab', shareChannel = 'code-lab:share' }) {
  const CODE_LAB_EXAMPLES = examples.length ? examples : [{ title: 'はじめの一歩', code: "console.log('hello');" }];
  const CODE_LAB_CHALLENGES = challenges;
  const SAMPLE = CODE_LAB_EXAMPLES[0].code;
  const evaluateCodeLabChallenge = evaluateChallenge;
  const DRAFT_KEY = storageKey + '.draft';
  if (!localPlayer?.group) return null;
  const bx = x + 27, bz = z - 2.5;
  const hologram = createHologram({
    group, hooks, camera, width: 4.8, height: 3.1, reach: 5,
    includeTransparentOccluders: true,
    position: new THREE.Vector3(bx, 1.85, bz),
    rotationY: 0,
    accent: '#5de3c1',
    canClick: () => {
      const p = localPlayer.group.position;
      return (p.x - bx) ** 2 + (p.z - bz) ** 2 < 25;
    }
  });
  const docs = document.createElement('div');
  docs.className = 'code-lab-hologram-docs';
  Object.assign(docs.style, {
    boxSizing: 'border-box', width: '100%', height: '100%', overflowY: 'auto',
    padding: '12px', color: '#e8f4ff', background: 'rgba(7, 17, 34, 0.97)',
    font: '14px/1.6 sans-serif', pointerEvents: 'auto'
  });
  const docsTitle = document.createElement('h3');
  docsTitle.textContent = 'CODE LAB DOCS';
  Object.assign(docsTitle.style, { margin: '0 0 8px', color: '#9bcaff', fontSize: '18px' });
  docs.append(docsTitle);
  const addDoc = (heading, body) => {
    const section = document.createElement('section');
    Object.assign(section.style, {
      marginBottom: '8px', padding: '8px 10px', border: '1px solid #1d3d52',
      borderLeft: '3px solid #5de3c1', borderRadius: '6px', background: 'rgba(16, 43, 59, 0.55)'
    });
    const title = document.createElement('strong');
    title.textContent = heading;
    title.style.color = '#79e6cf';
    const description = document.createElement('p');
    description.textContent = body;
    description.style.margin = '3px 0 0';
    section.append(title, description);
    docs.append(section);
  };
  addDoc('1. アバター', 'avatar.walk(秒) / avatar.strafe(秒, left|right) / avatar.turn(度) / avatar.position()。移動は await で待てます。');
  addDoc('2. 3Dオブジェクト', 'objects.box / sphere / cylinder / cone / torus で作成。戻り値から move・rotate・scale・color・opacity・animate・physics・remove を呼べます。');
  addDoc('3. 入力と時間', "await input.isKeyDown('Space') でキー状態を取得。await wait(秒) で待機。console.log / warn / error でログを出します。");
  addDoc('4. ワールド内UI', "ui.panel({ title }) でパネルを作成。await panel.text(text) / await panel.button(label, callback) / await panel.remove()。");
  addDoc('5. Metaroom本体API', "本体プラグインも呼び出せます。例: const portal = metaroom.plugins.get('portal'); await portal.room();");
  addDoc('6. 本体APIの別の書き方', "metaroom.call('portal', 'room') でも同じです。対象プラグインが読み込まれ、メソッドが公開されている必要があります。");
  addDoc('7. 実行環境', '対応環境ではWorkerで実行。DOM・window・THREEの直接操作は不可。プラグインAPIへ渡せるのは受け渡し可能なデータです。');
  addDoc('8. JavaScript', '通常のJavaScript構文、配列、オブジェクト、関数、for / if、async / await、Mathを利用できます。詳しい一覧はリポジトリのCode Lab READMEを参照。');
  const addDocInsert = (label, code) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '＋ ' + label;
    Object.assign(button.style, {
      display: 'block', width: '100%', margin: '5px 0', padding: '7px',
      border: '1px solid #426174', borderRadius: '5px',
      color: '#d9f7ff', background: '#173448', textAlign: 'left',
      font: '13px ui-monospace, monospace', cursor: 'pointer'
    });
    button.addEventListener('pointerdown', event => event.preventDefault());
    button.addEventListener('click', event => {
      event.stopPropagation();
      const at = area.selectionStart ?? area.value.length;
      area.setRangeText(code, at, area.selectionEnd ?? at, 'end');
      syncDraft();
      refreshEditorDecorations();
      area.focus();
    });
    docs.append(button);
  };
  addDocInsert('箱を作る', "const box = objects.box({ x: 0, y: 0.5, z: -2 });\n");
  addDocInsert('球を作る', "objects.sphere({ x: 0, y: 1, z: -3 });\n");
  addDocInsert('アバターを歩かせる', 'await avatar.walk(1);\n');
  addDocInsert('繰り返し', 'for (let i = 0; i < 5; i++) {\n  objects.box({ x: i, y: 0.5, z: -3 });\n}\n');
  addDocInsert('Metaroom本体API', "const portal = metaroom.plugins.get('portal');\nconsole.log(await portal.room());\n");
  addDocInsert('本体APIを直接呼ぶ', "console.log(await metaroom.call('portal', 'room'));\n");
  const sandbox = new THREE.Group();
  sandbox.position.set(x + 27, 0, z - 2.5);
  group.add(sandbox);
  // 置いた物の座標が読めるよう、床に1m格子と原点の印を出す。
  const grid = new THREE.GridHelper(6, 6, 0x5de3c1, 0x2a5a66);
  grid.position.set(0, 0.02, -3);
  grid.material.transparent = true;
  grid.material.opacity = 0.4;
  sandbox.add(grid);
  const originMark = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.22, 24),
    new THREE.MeshBasicMaterial({ color: 0x5de3c1, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
  );
  originMark.rotation.x = -Math.PI / 2;
  originMark.position.set(0, 0.03, 0);
  sandbox.add(originMark);
  // 作業台として読めるよう、半透明の台座と縁取り、原点から伸びる軸を置く。
  const platform = new THREE.Mesh(
    new THREE.BoxGeometry(6.6, 0.08, 6.6),
    new THREE.MeshStandardMaterial({ color: 0x0d2b3a, transparent: true, opacity: 0.55, roughness: 0.85 })
  );
  platform.position.set(0, -0.04, -3);
  sandbox.add(platform);
  const platformEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(platform.geometry),
    new THREE.LineBasicMaterial({ color: 0x5de3c1, transparent: true, opacity: 0.65 })
  );
  platformEdge.position.copy(platform.position);
  sandbox.add(platformEdge);
  for (const [color, end] of [[0xff7a7a, [1.2, 0.03, 0]], [0x79b8ff, [0, 0.03, -1.2]]]) {
    const axis = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.03, 0), new THREE.Vector3(...end)]),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    sandbox.add(axis);
  }
  nameplate?.(29.45, 0.62, -2.15, 0);
  const uiHost = createCodeLabUIHost({ group, hooks, camera, localPlayer, bx, bz });
  const runtime = createCodeLabRuntime({ group: sandbox, player: localPlayer, hooks, host, uiHost, invalidate });
  let saved = null;
  try { saved = globalThis.localStorage?.getItem(DRAFT_KEY); } catch { /* 保存できない環境では初期例 */ }
  const draft = { code: saved || SAMPLE };
  let exampleIndex = Math.max(0, CODE_LAB_EXAMPLES.findIndex(e => e.code === draft.code));

  // エディター本体をDOMで作り、ホログラムのhtml領域へそのまま投影する。
  // ダイアログは使わず、パネル上で編集・実行・停止まで完結させる。
  const editor = document.createElement('div');
  editor.className = 'code-lab-hologram-editor';
  Object.assign(editor.style, {
    boxSizing: 'border-box', width: '100%', height: '100%', padding: '10px',
    display: 'flex', flexDirection: 'column', gap: '8px',
    color: '#e8fbff', background: 'rgba(5, 18, 29, 0.96)',
    font: '13px/1.4 sans-serif', pointerEvents: 'auto', minWidth: '0'
  });
  const panelStyle = document.createElement('style');
  panelStyle.textContent = [
    '.code-lab-hologram-editor button,.code-lab-hologram-docs button{transition:filter .12s ease,transform .12s ease}',
    '.code-lab-hologram-editor button:hover:not(:disabled),.code-lab-hologram-docs button:hover{filter:brightness(1.25)}',
    '.code-lab-hologram-editor button:active:not(:disabled){transform:translateY(1px)}',
    '.code-lab-hologram-editor button:focus-visible,.code-lab-hologram-docs button:focus-visible{outline:2px solid #5de3c1;outline-offset:1px}',
    '.code-lab-hologram-editor button:disabled{opacity:.45;cursor:default}',
    '.code-lab-hologram-editor ::-webkit-scrollbar,.code-lab-hologram-docs::-webkit-scrollbar{width:8px;height:8px}',
    '.code-lab-hologram-editor ::-webkit-scrollbar-thumb,.code-lab-hologram-docs::-webkit-scrollbar-thumb{background:#2a5a66;border-radius:4px}'
  ].join('');
  editor.append(panelStyle);
  const tabs = document.createElement('div');
  Object.assign(tabs.style, { display: 'flex', gap: '6px', flex: '0 0 auto' });
  const editorTab = document.createElement('button');
  const docsTab = document.createElement('button');
  for (const [button, label] of [[editorTab, 'エディター'], [docsTab, 'APIガイド']]) {
    button.type = 'button';
    button.textContent = label;
    Object.assign(button.style, { flex: '1', padding: '7px 10px', border: '1px solid #426174', borderRadius: '5px', color: '#b9d8e5', background: '#102b3b', font: 'bold 13px sans-serif', cursor: 'pointer' });
    button.addEventListener('pointerdown', event => event.stopPropagation());
    button.addEventListener('click', event => event.stopPropagation());
  }
  const workspace = document.createElement('div');
  Object.assign(workspace.style, { display: 'flex', flex: '1 1 0', minHeight: '0', flexDirection: 'column', gap: '8px' });
  Object.assign(docs.style, { display: 'none', flex: '1 1 0', minHeight: '0', width: '100%', overflowY: 'auto', padding: '12px 16px', font: '14px/1.6 sans-serif' });
  const showTab = (tab) => {
    const isDocs = tab === 'docs';
    workspace.style.display = isDocs ? 'none' : 'flex';
    docs.style.display = isDocs ? 'block' : 'none';
    editorTab.style.background = isDocs ? '#102b3b' : '#176b63';
    docsTab.style.background = isDocs ? '#176b63' : '#102b3b';
    editorTab.style.color = isDocs ? '#b9d8e5' : '#ffffff';
    docsTab.style.color = isDocs ? '#ffffff' : '#b9d8e5';
  };
  editorTab.addEventListener('click', () => showTab('editor'));
  docsTab.addEventListener('click', () => showTab('docs'));
  tabs.append(editorTab, docsTab);

  const header = document.createElement('div');
  Object.assign(header.style, { display: 'flex', alignItems: 'center', gap: '8px', flex: '0 0 auto' });
  const statusDot = document.createElement('span');
  Object.assign(statusDot.style, {
    width: '10px', height: '10px', borderRadius: '50%', flex: '0 0 auto',
    background: '#5de3c1', boxShadow: '0 0 8px #5de3c1'
  });
  const headerTitle = document.createElement('strong');
  headerTitle.textContent = 'CODE LAB';
  Object.assign(headerTitle.style, { color: '#a8f5df', fontSize: '15px', letterSpacing: '0.14em' });
  const headerSub = document.createElement('span');
  headerSub.textContent = 'JavaScriptで3Dを動かそう';
  Object.assign(headerSub.style, { color: '#9bbac7', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
  header.append(statusDot, headerTitle, headerSub);
  const setStatusDot = (color) => { statusDot.style.background = color; statusDot.style.boxShadow = '0 0 8px ' + color; };
  const area = document.createElement('textarea');
  area.value = draft.code;
  area.spellcheck = false;
  area.autocapitalize = 'off';
  area.setAttribute('aria-label', 'コード入力');
  area.setAttribute('autocomplete', 'off');
  area.setAttribute('autocorrect', 'off');
  area.setAttribute('autocapitalize', 'off');
  area.inputMode = 'text';
  area.enterKeyHint = 'enter';
  Object.assign(area.style, {
    boxSizing: 'border-box', width: '100%', minHeight: '0', flex: '1',
    resize: 'none', padding: '10px', color: '#d9f7ff',
    background: '#071521', border: '1px solid #39758a',
    borderRadius: '6px', outline: 'none',
    font: '16px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace',
    tabSize: '2', whiteSpace: 'pre', overflow: 'auto'
  });
  const codeSurface = document.createElement('div');
  Object.assign(codeSurface.style, { position: 'relative', flex: '1 1 0', minHeight: '0', overflow: 'hidden', borderRadius: '6px', background: '#071521' });
  const highlight = document.createElement('pre');
  highlight.setAttribute('aria-hidden', 'true');
  Object.assign(highlight.style, {
    position: 'absolute', inset: '0', boxSizing: 'border-box', margin: '0', padding: '10px',
    overflow: 'hidden', pointerEvents: 'none', whiteSpace: 'pre', tabSize: '2',
    font: '16px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace',
    color: '#d9f7ff', zIndex: '1'
  });
  const signatureHelp = document.createElement('div');
  Object.assign(signatureHelp.style, {
    display: 'none', flex: '0 0 auto', padding: '5px 8px', border: '1px solid #426174',
    borderRadius: '5px', background: '#102b3b', color: '#b9e7ff',
    font: '11px/1.4 ui-monospace, monospace'
  });
  area.style.position = 'absolute';
  area.style.inset = '0';
  area.style.zIndex = '2';
  area.style.height = '100%';
  area.style.background = 'transparent';
  area.style.color = 'transparent';
  area.style.caretColor = '#ffffff';
  area.style.webkitTextFillColor = 'transparent';
  area.style.overflow = 'auto';
  area.style.whiteSpace = 'pre';
  area.style.wordWrap = 'normal';
  area.style.pointerEvents = 'auto';
  area.style.touchAction = 'pan-y';
  area.style.userSelect = 'text';
  area.style.webkitUserSelect = 'text';
  const lineNumbers = document.createElement('pre');
  lineNumbers.setAttribute('aria-hidden', 'true');
  Object.assign(lineNumbers.style, {
    position: 'absolute', left: '0', top: '0', bottom: '0', width: '38px', boxSizing: 'border-box',
    margin: '0', padding: '10px 8px 10px 0', overflow: 'hidden', pointerEvents: 'none',
    textAlign: 'right', color: '#4d7186', background: '#05101a', borderRight: '1px solid #1d3d52',
    font: '16px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace', zIndex: '1', userSelect: 'none'
  });
  for (const layer of [highlight, area]) { layer.style.left = '38px'; layer.style.width = 'calc(100% - 38px)'; }
  codeSurface.append(lineNumbers, highlight, area);
  // input と keyup/click は同じ編集内容に対して連続発火する。
  // 行番号とシンタックスハイライトは本文が変わったときだけ再生成する。
  let decoratedCode = null;
  const refreshEditorDecorations = () => {
    const code = area.value;
    if (code !== decoratedCode) {
      decoratedCode = code;
      lineNumbers.textContent = code.split('\n').map((_, i) => i + 1).join('\n');
      highlight.innerHTML = highlightCodeLabSyntax(code) + (code.endsWith('\\n') ? ' ' : '');
    }
    lineNumbers.scrollTop = area.scrollTop;
    highlight.scrollTop = area.scrollTop;
    highlight.scrollLeft = area.scrollLeft;
    const signature = getCodeLabSignatureHelp(code, area.selectionStart ?? code.length);
    signatureHelp.textContent = signature || '';
    signatureHelp.style.display = signature ? 'block' : 'none';
  };
  const highlightTheme = document.createElement('style');
  highlightTheme.textContent = '.cl-keyword{color:#c792ea}.cl-string{color:#c3e88d}.cl-number{color:#f78c6c}.cl-comment{color:#78909c}.cl-api{color:#82aaff;font-weight:600}';
  codeSurface.append(highlightTheme);
  const completionList = document.createElement('div');
  Object.assign(completionList.style, {
    display: 'none', flex: '0 0 auto', maxHeight: '104px', overflowY: 'auto',
    padding: '4px', border: '1px solid #426174', borderRadius: '5px',
    background: '#0b2030', color: '#d9f7ff', font: '12px ui-monospace, monospace'
  });
  const showCompletions = (force = false) => {
    const items = getCodeLabCompletions(area.value, area.selectionStart ?? area.value.length);
    completionList.replaceChildren();
    if (!items.length || (!force && !/[.\\w$]$/.test(area.value.slice(0, area.selectionStart ?? area.value.length)))) {
      completionList.style.display = 'none';
      return;
    }
    for (const item of items) {
      const option = document.createElement('button');
      option.type = 'button';
      option.textContent = item.label;
      Object.assign(option.style, {
        margin: '2px', padding: '4px 7px', border: '1px solid #426174',
        borderRadius: '4px', color: '#d9f7ff', background: '#173448',
        font: '12px ui-monospace, monospace'
      });
      option.addEventListener('pointerdown', event => event.preventDefault());
      option.addEventListener('click', event => {
        event.stopPropagation();
        const start = area.selectionStart ?? area.value.length;
        const before = area.value.slice(0, start);
        const match = before.match(/[A-Za-z_$][\\w$]*$/);
        const from = match ? start - match[0].length : start;
        area.setRangeText(item.insertText, from, start, 'end');
        syncDraft();
        refreshEditorDecorations();
        completionList.style.display = 'none';
        area.focus();
      });
      completionList.append(option);
    }
    completionList.style.display = 'flex';
    completionList.style.flexWrap = 'wrap';
  };
  const toolbar = document.createElement('div');
  Object.assign(toolbar.style, { display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', gap: '6px', flex: '0 0 auto' });
  const controls = document.createElement('div');
  Object.assign(controls.style, { display: 'flex', flexWrap: 'wrap', gap: '6px', flex: '0 0 auto', minWidth: '0', width: '100%' });
  const makeButton = (label, background) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    Object.assign(button.style, {
      flex: '1', padding: '8px 12px', border: '1px solid #5de3c1',
      borderRadius: '5px', color: '#fff', background,
      font: 'bold 13px sans-serif', cursor: 'pointer'
    });
    return button;
  };
  const execute = makeButton('▶ 実行', '#176b63');
  execute.style.flex = '1 1 100%';
  execute.style.minHeight = '44px';
  execute.style.fontSize = '16px';
  execute.style.order = '-1';
  const challengeButton = makeButton('ミッション 0/3', 'transparent');
  const hintButton = makeButton('ヒント', 'transparent');
  hintButton.hidden = true;
  const shareButton = makeButton('共有する', 'transparent');
  const sharedButton = makeButton('みんなのコード', 'transparent');
  sharedButton.disabled = true;
  for (const b of [challengeButton, hintButton, shareButton, sharedButton]) {
    b.style.flex = '0 0 auto'; b.style.padding = '7px 9px';
    b.style.borderColor = '#426174'; b.style.color = '#b9d8e5'; b.style.fontWeight = 'normal';
  }
  let challengeIndex = -1;
  let challengeJudgeTimer = null;
  let sharedCode = null;
  const cleared = new Set();
  try { for (const id of JSON.parse(globalThis.localStorage?.getItem(storageKey + '.cleared') || '[]')) cleared.add(id); } catch { /* 任意 */ }
  challengeButton.textContent = 'ミッション ' + cleared.size + '/' + CODE_LAB_CHALLENGES.length;
  const judge = () => {
    if (challengeIndex < 0) return null;
    const challenge = CODE_LAB_CHALLENGES[challengeIndex];
    const result = evaluateCodeLabChallenge(challenge.id, runtime.snapshot());
    if (result.passed && !cleared.has(challenge.id)) {
      cleared.add(challenge.id);
      try { globalThis.localStorage?.setItem(storageKey + '.cleared', JSON.stringify([...cleared])); } catch { /* 任意 */ }
    }
    const message = (result.passed ? '★ ミッションクリア！ ' : 'ミッション「' + challenge.title + '」 ') + result.message;
    if (result.passed) {
      challengeButton.textContent = 'ミッション ' + cleared.size + '/' + CODE_LAB_CHALLENGES.length + ' ★';
      output.textContent += '\n\nクリア！ ' + challenge.concept + ' を使えたね。次のミッションにも挑戦しよう。';
    } else {
      output.textContent += '\n\nヒントが必要なら「ヒント」を押してみよう。';
    }
    statusLine.textContent = message;
    setStatusDot(result.passed ? '#ffd166' : '#5de3c1');
    status();
    return result;
  };
  challengeButton.addEventListener('click', (event) => {
    event.stopPropagation();
    runtime.stop();
    if (challengeJudgeTimer !== null) clearTimeout(challengeJudgeTimer);
    challengeJudgeTimer = null;
    challengeIndex = (challengeIndex + 1) % (CODE_LAB_CHALLENGES.length + 1);
    if (challengeIndex === CODE_LAB_CHALLENGES.length) {
      challengeIndex = -1;
      challengeButton.textContent = 'ミッション ' + cleared.size + '/' + CODE_LAB_CHALLENGES.length;
      hintButton.hidden = true;
      statusLine.textContent = 'ミッションを終了しました';
      status('ミッションを終了しました');
      return;
    }
    const challenge = CODE_LAB_CHALLENGES[challengeIndex];
    runtime.objects.clear();
    hintButton.hidden = false;
    challengeButton.textContent = 'ミッション ' + (challengeIndex + 1) + '/' + CODE_LAB_CHALLENGES.length + ' · ' + cleared.size + '★';
    area.value = challenge.starter;
    syncDraft();
    refreshEditorDecorations();
    showCompletions();
    const message = challenge.concept + ' · ' + challenge.title + ': ' + challenge.goal;
    output.textContent = message + '\nコードを少し変えて実行しよう。できたかどうかは自動でチェックするよ。';
    statusLine.textContent = message;
    status();
  });
  hintButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (challengeIndex < 0) return;
    const challenge = CODE_LAB_CHALLENGES[challengeIndex];
    output.textContent = challenge.concept + '\nヒント: ' + challenge.hint;
    statusLine.textContent = challenge.concept + ' のヒント';
    status(challenge.concept + ' のヒント');
  });
  shareButton.addEventListener('click', (event) => {
    event.stopPropagation();
    const code = area.value.slice(0, 8000);
    hooks?.emit?.('multiplayer:send', shareChannel, { code });
    const message = 'コードを共有しました（受け取った人は「みんなのコード」で読み込めます）';
    statusLine.textContent = message;
    status(message);
  });
  sharedButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!sharedCode) return;
    runtime.stop();
    area.value = sharedCode;
    syncDraft();
    refreshEditorDecorations();
    showCompletions();
    const message = '共有されたコードを読み込みました。内容を見てから実行してね';
    statusLine.textContent = message;
    status(message);
  });
  const offMultiplayer = hooks?.on?.('multiplayer:event', (name, data) => {
    if (name !== shareChannel || typeof data?.code !== 'string' || !data.code || data.code.length > 8000) return;
    sharedCode = data.code;
    sharedButton.disabled = false;
    sharedButton.style.color = '#a8f5df';
    statusLine.textContent = 'コードが共有されました。「みんなのコード」で読み込めます';
    status('コードが共有されました');
  });
  const nextExample = makeButton('次の例', 'transparent');
  const clearObjects = makeButton('物を消す', 'transparent');
  const reset = makeButton('コード例を読み込む', 'transparent');
  for (const b of [nextExample, clearObjects]) {
    b.style.flex = '0 0 auto'; b.style.padding = '7px 9px';
    b.style.borderColor = '#426174'; b.style.color = '#b9d8e5'; b.style.fontWeight = 'normal';
  }
  reset.style.flex = '0 0 auto';
  reset.style.padding = '7px 9px';
  reset.style.borderColor = '#426174';
  reset.style.color = '#b9d8e5';
  reset.style.fontWeight = 'normal';
  reset.hidden = true;
  reset.title = '現在のコードを最初のコード例に置き換えます';
  const shortcut = document.createElement('span');
  shortcut.textContent = 'Ctrl + Enter で実行';
  Object.assign(shortcut.style, { color: '#9bbac7', fontSize: '11px', whiteSpace: 'nowrap' });
  const output = document.createElement('pre');
  output.textContent = '実行結果はここに表示されます';
  Object.assign(output.style, {
    boxSizing: 'border-box', flex: '0 0 58px', minHeight: '58px',
    margin: '0', padding: '7px 9px', overflow: 'auto',
    color: '#b8d9e8', background: '#06111b',
    border: '1px solid #24485a', borderRadius: '5px',
    font: '11px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace',
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'
  });
  const statusLine = document.createElement('output');
  statusLine.textContent = 'JavaScriptを編集して実行できます';
  Object.assign(statusLine.style, {
    flex: '0 0 auto', minHeight: '16px', color: '#a8f5df',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
  });
  execute.setAttribute('aria-label', '実行');
  const moreActions = document.createElement('details');
  Object.assign(moreActions.style, { flex: '0 0 auto', border: '1px solid #24485a', borderRadius: '6px', background: 'rgba(6, 17, 27, 0.72)' });
  const moreSummary = document.createElement('summary');
  moreSummary.textContent = 'その他の操作';
  Object.assign(moreSummary.style, { padding: '6px 9px', color: '#9bbac7', fontSize: '12px', cursor: 'pointer' });
  const advancedControls = document.createElement('div');
  Object.assign(advancedControls.style, { display: 'flex', flexWrap: 'wrap', gap: '6px', padding: '6px' });
  advancedControls.append(clearObjects, hintButton, shareButton, sharedButton, reset);
  for (const type of ['pointerdown', 'click']) moreSummary.addEventListener(type, event => event.stopPropagation());
  moreActions.append(moreSummary, advancedControls);
  controls.append(execute, nextExample, challengeButton);
  toolbar.append(controls, moreActions);
  const syncDraft = () => {
    draft.code = area.value;
    reset.hidden = draft.code === CODE_LAB_EXAMPLES[exampleIndex].code;
    try { globalThis.localStorage?.setItem(DRAFT_KEY, draft.code); } catch { /* 保存は任意 */ }
  };
  area.addEventListener('input', () => { syncDraft(); refreshEditorDecorations(); showCompletions(); });
  area.addEventListener('scroll', () => { highlight.scrollTop = area.scrollTop; highlight.scrollLeft = area.scrollLeft; lineNumbers.scrollTop = area.scrollTop; });
  area.addEventListener('click', refreshEditorDecorations);
  area.addEventListener('keyup', refreshEditorDecorations);
  // キー入力をゲーム側へ流さない。エディター操作中の移動・ショートカット誤爆を防ぐ。
  for (const type of ['keydown', 'keyup', 'keypress']) area.addEventListener(type, event => event.stopPropagation());
  for (const control of [execute, reset, nextExample, clearObjects, challengeButton, hintButton, shareButton, sharedButton]) {
    control.addEventListener('pointerdown', event => event.stopPropagation());
    control.addEventListener('click', event => event.stopPropagation());
  }
  const loadExample = (index) => {
    runtime.stop();
    exampleIndex = ((index % CODE_LAB_EXAMPLES.length) + CODE_LAB_EXAMPLES.length) % CODE_LAB_EXAMPLES.length;
    const example = CODE_LAB_EXAMPLES[exampleIndex];
    area.value = example.code;
    syncDraft();
    refreshEditorDecorations();
    showCompletions();
    const message = '例「' + example.title + '」(' + (exampleIndex + 1) + '/' + CODE_LAB_EXAMPLES.length + ')';
    output.textContent = (example.lesson || message) + '\n\nコードを変えて、実行結果の違いを観察してみよう。';
    statusLine.textContent = message;
    status(message);
    area.focus();
  };
  reset.addEventListener('click', () => loadExample(exampleIndex));
  nextExample.addEventListener('click', () => loadExample(exampleIndex + 1));
  clearObjects.addEventListener('click', () => {
    runtime.objects.clear();
    statusLine.textContent = '置いた物を消しました';
    status('置いた物を消しました');
    invalidate();
  });
  // スマホで記号を打つのが大変なので、よく使う行をカーソル位置へ挿入できる。
  const snippets = document.createElement('div');
  Object.assign(snippets.style, { display: 'flex', gap: '6px', flexWrap: 'nowrap', overflowX: 'auto', overflowY: 'hidden', flex: '0 0 auto', maxWidth: '100%', paddingBottom: '3px', touchAction: 'pan-x' });
  for (const [label, text] of [
    ['歩く', 'await avatar.walk(1);\n'],
    ['回る', 'await avatar.turn(90);\n'],
    ['箱', "const box = objects.box({ x: 0, y: 0.5, z: -2 });\n"],
    ['球', "objects.sphere({ x: 0, y: 0.5, z: -2 });\n"],
    ['待つ', 'await wait(0.5);\n'],
    ['本体API', "const portal = metaroom.plugins.get('portal');\nconsole.log(await portal.room());\n"]
  ]) {
    const chip = makeButton(label, 'rgba(23, 107, 99, 0.35)');
    chip.style.flex = '0 0 auto';
    chip.style.padding = '5px 10px';
    chip.style.fontSize = '12px';
    chip.addEventListener('pointerdown', event => event.stopPropagation());
    chip.addEventListener('click', (event) => {
      event.stopPropagation();
      const at = area.selectionStart ?? area.value.length;
      area.setRangeText(text, at, area.selectionEnd ?? at, 'end');
      syncDraft();
      refreshEditorDecorations();
      area.focus();
    });
    snippets.append(chip);
  }
  workspace.append(toolbar, codeSurface, signatureHelp, completionList, statusLine, output);
  editor.append(header, tabs, workspace, docs);
  showTab('editor');
  // モバイルでは実行ボタンを常にコード欄の上に表示する。
  area.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.code === 'Space') {
      event.preventDefault();
      showCompletions(true);
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      execute.click();
      return;
    }
    if (event.key === 'ArrowDown' && completionList.style.display !== 'none') {
      event.preventDefault();
      completionList.querySelector('button')?.focus();
      return;
    }
    if (applyCodeLabEditorKey(area, event)) {
      syncDraft();
      refreshEditorDecorations();
      showCompletions();
    }
  });

  const status = () => hologram.setContent({ padding: 0.012, gap: 0, elements: [
    { type: 'html', element: editor, safety: false, interactive: true, height: 0.976 }
  ]});
  async function run() {
    if (challengeJudgeTimer !== null) clearTimeout(challengeJudgeTimer);
    challengeJudgeTimer = null;
    if (runtime.running) runtime.stop();
    draft.code = area.value;
    execute.disabled = false;
    execute.textContent = '■ 停止';
    execute.style.background = '#70452c';
    execute.setAttribute('aria-label', '実行を停止');
    output.textContent = '実行ログ\n';
    statusLine.textContent = '実行中…';
    setStatusDot('#ffd166');
    status();
    if (challengeIndex >= 0) runtime.objects.clear();
    const error = await runtime.run(draft.code, { onLog: ({ level, text }) => {
      const prefix = level === 'log' || level === 'info' ? '' : '[' + level.toUpperCase() + '] ';
      const lines = (output.textContent + prefix + text + '\n').split('\n');
      output.textContent = lines.slice(-31).join('\n');
      output.scrollTop = output.scrollHeight;
    }});
    const line = getCodeLabErrorLine(error);
    const message = error
      ? (error.message === 'Execution stopped' ? '停止しました'
        : 'エラー' + (line ? ' (' + line + '行目)' : '') + ': ' + String(error.message || error).slice(0, 80))
      : '実行完了' + (runtime.objectCount ? '（物 ' + runtime.objectCount + '個）' : '');
    execute.disabled = false;
    execute.textContent = '▶ 実行';
    execute.style.background = '#176b63';
    execute.setAttribute('aria-label', '実行');
    setStatusDot(error && error.message !== 'Execution stopped' ? '#ff7a7a' : '#5de3c1');
    statusLine.style.color = error && error.message !== 'Execution stopped' ? '#ffb3b3' : '#a8f5df';
    statusLine.textContent = message;
    if (error && error.message !== 'Execution stopped') {
      const detail = String(error.stack || error.message || error).split('\n').slice(0, 3).join('\n');
      output.textContent = (output.textContent + '\n' + detail).slice(-2400);
    }
    status(message);
    if (!error && challengeIndex >= 0) {
      statusLine.textContent = '物が落ち着くのを待って判定します…';
      const judgedChallenge = challengeIndex;
      challengeJudgeTimer = setTimeout(() => {
        challengeJudgeTimer = null;
        if (!runtime.running && challengeIndex === judgedChallenge) judge();
      }, 1600);
    }
    return error;
  }
  function stop() {
    runtime.stop();
    execute.disabled = false;
    execute.textContent = '▶ 実行';
    execute.style.background = '#176b63';
    execute.setAttribute('aria-label', '実行');
    setStatusDot('#5de3c1');
    statusLine.textContent = '停止しました';
    status();
  }
  execute.addEventListener('click', () => {
    if (runtime.running) stop();
    else run();
  });

  refreshEditorDecorations();
  status();
  return {
    hologram, runtime,
    dispose() {
      if (challengeJudgeTimer !== null) clearTimeout(challengeJudgeTimer);
      challengeJudgeTimer = null;
      offMultiplayer?.();
      runtime.dispose();
      hologram.dispose();
      group.remove(sandbox);
      sandbox.traverse(object => {
        object.geometry?.dispose?.();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material?.dispose?.();
      });
      editor.remove();
      docs.remove();
    }
  };
}
