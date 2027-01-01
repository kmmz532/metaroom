// 作った部屋を、参加者と同じように歩いて操作し、最後まで進めることを確かめる。画像も保存できる。
//   node play-world.mjs <index.html または URL> [--people 2 | --phone 4] [手順... | @手順のファイル]
// 使うのは play-world.mjs・chrome.mjs・local-broker.js の3つで、インストールは要らない。
// 手順は上から順に実行し、失敗した所で止まって終了コード1を返す。手順のファイルは1行に1つ書き、# から始まる行は読み飛ばす。
//   go:3,-5         その位置（x,z）へ歩く。壁や段差で進めなければ失敗する。「go:3,-5;3,-9」は順に通る
//   use:改札        「改札」を含む案内（動詞か名前）を、今の位置から操作する。離れていれば歩いて近づく
//   press:pad/1 7 4 8  id が pad の物の部品（button() の label か value）を、順に実際にクリックする。見えない・届かない部品は失敗する
//   refuse:pad/1    部品を押し、断られることを確かめる。断りの理由を結果に出す
//   expect:式       式が真になるまで10秒待つ。ならなければ失敗する
//   who:2           次の手順から2人目が行う（--people を指定したとき）。1人目が部屋の作成者
//   eval:式         ページの中で式を評価して結果を出す。await を使える。app と player を使える
//   shot:a.png      今の画面を保存する
//   around:a.png    今の位置から東西南北の4枚を撮り、1枚に並べて保存する
//   gaps:a.png      今の位置から6方向を見て、壁や床の隙間（何も描かれない所）を探す。あれば桃色で示した画像を保存する。屋内で使う
//   look:north:-20  1人称にして向く（north=-Z・south・east=+X・west、または角度）。2つ目は上下の角度（下がマイナス）
//   third           3人称に戻す
//   wait:1000       待つ（ミリ秒）
//   perf:4:名前     その場で4秒かけて視点を1周させ、重さを測る。フレームの間隔・CPU・GPU・描画回数と、重い処理の順を出す。名前は省略できる
//   save:a.json     物の状態と今の位置を保存する。load:a.json で、そこから始める（作る途中の確認用。通しの確認では使わない）
//   at:0,0,-3       位置を直接変える。通しの確認では使わない（使った回数を最後に示す）
// --phone 4 は、スマホの横向きの画面（画素比3）とタッチで開き、CPUを4倍遅くする。perf: と組み合わせて重さを調べる。起動にかかった時間も出す。
//   4は低価格帯、2は中位の端末の目安（調べるPCの速さで変わる）。GPU とメモリの弱さは再現しないため、描画回数・三角形・画素比も見て判断する
// ページでは、const app = …（createMetaroom）と const player = …（createPlayer）を、script の直下に書いておく。
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { wait, withChrome } from './chrome.mjs';

const args = process.argv.slice(2);
let people = 1;
const at = args.indexOf('--people');
if (at >= 0) people = Number(args.splice(at, 2)[1]);
let phone = 0;
const phoneAt = args.indexOf('--phone');
if (phoneAt >= 0) phone = Number(args.splice(phoneAt, 2)[1]);
if (phoneAt >= 0 && (!(phone >= 1) || people > 1)) throw new Error('--phone には1以上の倍率を指定し、--people とは分けて使ってください');
const [target, ...rest] = args;
if (!target || !Number.isInteger(people) || people < 1) throw new Error('使い方: node play-world.mjs <index.html または URL> [--people 2 | --phone 4] [手順...]');
const steps = (await Promise.all(rest.map(async (step) => (step.startsWith('@') ? (await readFile(step.slice(1), 'utf8')).split(/\r?\n/) : [step]))))
  .flat().map((step) => step.trim()).filter((step) => step && !step.startsWith('#'));

const SIZE = phone ? [844, 390] : [1100, 700];
const SIDES = { north: 0, east: 90, south: 180, west: 270 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

// ページの中で動かす部分。歩くのは入力フック input:move、操作は案内と同じ選択を通すため、参加者にできないことはできない
function install() {
  const { hooks } = app.host;
  let goal = null;
  hooks.filter('input:move', (move) => {
    if (!goal) return move;
    const { x, z } = player.group.position, yaw = player.view.state.yaw;
    const [dx, dz] = [goal.x - x, goal.z - z], far = Math.hypot(dx, dz) || 1;
    return { forward: (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / far, right: (-dx * Math.cos(yaw) + dz * Math.sin(yaw)) / far };
  });
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const place = () => player.group.position.toArray().map((v) => +v.toFixed(2));
  const face = (x, z) => player.view.setYaw(Math.atan2(x - player.group.position.x, z - player.group.position.z));
  const label = ({ verb = '', name = '' }) => `${name}${name && verb ? '：' : ''}${verb}`;
  const play = globalThis.__play = { walked: 0, moved: 0 };
  // 画面に出た短い知らせ（操作を断られた理由など）
  let notices = [];
  const toast = document.getElementById('toast-box');
  if (toast) new MutationObserver(() => { if (toast.textContent) notices.push(toast.textContent); }).observe(toast, { childList: true, characterData: true, subtree: true });
  play.notice = () => [...new Set(notices)].join('、');
  const partsNamed = (text) => {
    const found = [];
    app.scene.traverse((node) => {
      if (node.buttons instanceof Map && node.object?.id) for (const { label: name } of node.buttons.values()) if (name && name.includes(text)) found.push(`press:${node.object.id}/${name}`);
    });
    return found;
  };
  play.go = async (x, z) => {
    if (player.sitState.active) throw new Error('座っています。先に key ではなく eval:player.sitting.standUp() で立ってください');
    face(x, z);
    goal = { x, z };
    // 描画が止まっている間は、歩けないのが正しい。描いた回数も数え、道がふさがっている場合と区別する
    let best = Infinity, still = performance.now(), frames = 0, last = player.group.position.clone();
    const uncount = hooks.on('frame', () => { frames += 1; });
    try {
      for (;;) {
        app.invalidate();
        await sleep(16);
        const now = player.group.position;
        const step = now.distanceTo(last);
        play.walked += step;
        last = now.clone();
        const left = Math.hypot(x - now.x, z - now.z);
        if (left < 0.12) return place();
        if (left < best - 0.02 || app.isPreparing()) { best = Math.min(best, left); still = performance.now(); frames = 0; }
        const waited = performance.now() - still;
        if ((waited > 2500 && frames > 40) || waited > 30000) {
          const near = player.colliders().filter((c) => c.mode !== 'soft' && now.x > c.minX - 0.5 && now.x < c.maxX + 0.5 && now.z > c.minZ - 0.5 && now.z < c.maxZ + 0.5 && (c.topY ?? c.height ?? Infinity) > now.y + 0.01)
            .map((c) => `x ${c.minX.toFixed(2)}〜${c.maxX.toFixed(2)}、z ${c.minZ.toFixed(2)}〜${c.maxZ.toFixed(2)}、上面 ${(c.topY ?? c.height)?.toFixed?.(2) ?? 'なし'}`);
          throw new Error(`[${place()}] で止まり、(${x}, ${z}) まで ${left.toFixed(2)} m 残りました。近くの当たり判定: ${near.slice(0, 5).join(' / ') || 'なし'}`);
        }
      }
    } finally { goal = null; uncount(); }
  };
  play.use = async (text) => {
    const { interaction } = player;
    const known = () => interaction.inspect().filter(({ action }) => action);
    const matches = known().filter(({ action }) => label(action).includes(text) || `${action.verb}${action.name}`.includes(text));
    const parts = matches.length ? [] : partsNamed(text);
    if (parts.length) throw new Error(`「${text}」は物の部品です。use: ではなく ${parts.join('、')} で押してください`);
    if (!matches.length) throw new Error(`「${text}」を含む操作がありません。今ある操作: ${[...new Set(known().filter(({ distance }) => distance < 4).map(({ action }) => label(action)))].join('、') || '4 m 以内になし'}`);
    const order = { ready: 0, approach: 1 };
    const [found] = matches.sort((a, b) => (order[a.state] ?? 2) - (order[b.state] ?? 2) || a.distance - b.distance);
    if (!(found.state in order)) throw new Error(`「${label(found.action)}」は操作できません（${found.state}、距離 ${found.distance.toFixed(2)} m）`);
    face(found.point.x, found.point.z);
    const eye = app.camera.getWorldPosition(player.group.position.clone());
    player.view.setPitch(-Math.atan2(found.point.y - eye.y, Math.hypot(found.point.x - eye.x, found.point.z - eye.z)));
    app.invalidate();
    const same = (action) => action && label(action) === label(found.action);
    let selection = null;
    for (let i = 0; i < 10 && !same(selection?.action); i++) { // 向きを変えてから案内が切り替わるまで、描画の数フレームかかる
      await sleep(300);
      selection = interaction.findSelection();
      const choice = selection?.choices.find(same);
      if (choice) { interaction.pick(choice); selection = interaction.findSelection(); }
    }
    if (!same(selection?.action)) throw new Error(`「${label(found.action)}」を向いても、案内は「${selection ? label(selection.action) : 'なし'}」です`);
    let failure = null;
    const off = hooks.on('action:approach-failed', ({ reason }) => { failure = reason; });
    notices = [];
    interaction.run();
    for (let i = 0; i < 600 && interaction.isApproaching(); i++) { app.invalidate(); await sleep(16); }
    await sleep(400);
    off();
    if (failure) throw new Error(`「${label(found.action)}」へ近づけませんでした（${failure}）`);
    return label(found.action) + (notices.length ? `（画面の知らせ: ${play.notice()}）` : '');
  };
  // 時刻の番号（tick）と、手に持った物の位置は、何も押さなくても変わるため、物の状態だけを比べる
  const saved = () => JSON.stringify(Object.entries(app.entities.save().objects).map(([id, object]) => [id, object.states]));
  const find = (id, name) => {
    let view = null;
    app.scene.traverse((node) => { if (node.buttons instanceof Map && node.object?.id === id) view = node; });
    if (!view) throw new Error(`id が「${id}」で、押せる部品のある物がありません`);
    const buttons = [...view.buttons.values()];
    const button = buttons.find((each) => each.label === name || String(each.value) === name) ?? buttons.find((each) => each.action === name);
    if (!button) throw new Error(`「${id}」に部品「${name}」がありません（あるのは ${buttons.map((each) => each.label || each.value || each.action).join('・')}）`);
    button.part.updateWorldMatrix(true, true);
    // 部品全体の中心には何もないことがあるため、いちばん大きいメッシュの中心を狙う
    let spot = null, largest = -1;
    button.part.traverse((mesh) => {
      if (!mesh.geometry) return;
      mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      const size = Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z);
      if (size > largest) [spot, largest] = [min.clone().add(max).multiplyScalar(0.5), size];
    });
    if (!spot) throw new Error(`「${id}」の部品「${name}」に形がありません`);
    return spot;
  };
  play.has = (id, name) => { try { return Boolean(find(id, name)); } catch { return false; } };
  // 次の count 回の描画が終わるまで待つ
  const drawn = async (count) => {
    let left = count;
    const off = hooks.on('player:render', () => { left--; });
    for (let i = 0; i < 300 && left > 0; i++) { app.invalidate(); await sleep(16); }
    await sleep(0);
    off();
  };
  // 部品を画面の中央に捉える。返すのは画面上の位置
  play.aim = async (id, name) => {
    player.view.setMode(1);
    const spot = find(id, name);
    // 描画の遅いときに、向き終わる前の画面で位置を決めないよう、2回描かれるのを待ってから、中央に来たかを調べる
    let seen;
    for (let i = 0; i < 10; i++) {
      const eye = app.camera.getWorldPosition(player.group.position.clone());
      player.view.setYaw(Math.atan2(spot.x - eye.x, spot.z - eye.z));
      player.view.setPitch(-Math.atan2(spot.y - eye.y, Math.hypot(spot.x - eye.x, spot.z - eye.z)));
      await drawn(2);
      seen = spot.clone().project(app.camera);
      if (i > 0 && Math.abs(seen.x) < 0.01 && Math.abs(seen.y) < 0.01) break;
    }
    if (Math.abs(seen.x) > 0.98 || Math.abs(seen.y) > 0.98 || seen.z > 1) throw new Error(`「${name}」が画面に入りません`);
    play.before = saved();
    notices = [];
    return [(seen.x + 1) / 2 * innerWidth, (1 - seen.y) / 2 * innerHeight];
  };
  play.changed = async () => {
    for (let i = 0; i < 25; i++) { if (saved() !== play.before) return true; app.invalidate(); await sleep(60); }
    return false;
  };
  play.save = () => JSON.stringify({ at: player.group.position.toArray(), entities: app.entities.save() });
  play.load = ({ at, entities }) => { app.entities.load(entities); play.at(...at); };
  play.at = (...to) => { play.moved++; player.group.position.set(...to); app.invalidate(); };
  // 何も描かれない所を桃色にする。空の半球は隠す。戻す関数は play.unmark
  play.mark = () => {
    const { scene } = app, before = scene.background, fog = scene.fog, hidden = [];
    scene.traverse((node) => { if (node.isMesh && node.visible && node.material?.side === 1 && node.geometry.type === 'SphereGeometry' && node.geometry.parameters.radius > 30) { node.visible = false; hidden.push(node); } });
    const pink = new Metaroom.THREE.Color(0xff00ff);
    const paint = () => { scene.background = pink; scene.fog = null; for (const node of hidden) node.visible = false; };
    const off = hooks.on('frame', paint);
    paint();
    app.invalidate();
    play.unmark = () => { off(); scene.background = before; scene.fog = fog; for (const node of hidden) node.visible = true; app.invalidate(); };
  };
  play.pinkShare = async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 200 && pixels[i + 1] < 60 && pixels[i + 2] > 200) count++;
    return count / (pixels.length / 4);
  };
  // 視点を1周させて重さを測る。測るのは本体の計測（app.performance）で、1周の前のシェーダーの準備は含めない
  play.perf = async (seconds) => {
    app.setDebugActive(true);
    player.view.setMode(1);
    player.view.setPitch(0);
    const from = player.view.state.yaw;
    const turn = async (time) => {
      const start = performance.now();
      for (let gone = 0; gone < time; gone = performance.now() - start) {
        player.view.setYaw(from + Math.PI * 2 * gone / time);
        app.invalidate();
        await new Promise(requestAnimationFrame);
      }
    };
    await turn(1500);
    app.performance.reset();
    const seen = app.hitches().at(-1)?.at ?? 0;
    await turn(seconds * 1000);
    const { places, plugins } = app.performance.data();
    app.setDebugActive(false);
    const [busiest] = Object.values(places).sort((a, b) => b.frames - a.frames);
    const cell = (value, unit = ' ms') => (value ? `${value.p50}/${value.p95}/${value.max}${unit}` : '計測不可');
    const hitches = app.hitches().filter(({ at }) => at > seen);
    return [
      `間隔 ${cell(busiest.interval)}`, `CPU ${cell(busiest.cpu)}`, `うち描画 ${cell(busiest.render)}`, `GPU ${cell(busiest.gpu)}`, `描画回数 ${cell(busiest.calls, '')}`,
      `三角形 ${Math.round(busiest.triangles.p50 / 1000)}/${Math.round(busiest.triangles.max / 1000)}千`, `画素比 ${app.renderer.getPixelRatio().toFixed(2)}`,
      `停止 ${hitches.length}回${hitches.length ? `（最長 ${Math.max(...hitches.map(({ gap, work }) => Math.max(gap, work)))} ms）` : ''}`,
      `処理 ${plugins.slice(0, 5).map(({ id, perFrame }) => `${id} ${perFrame}`).join('、')}`
    ].join(' | ');
  };
  play.look = (yaw, pitch) => { player.view.setMode(1); player.view.setYaw(yaw); player.view.setPitch(pitch); app.invalidate(); };
}

// 複数人の確認では、同じページを1つのChromeに並べる。file:// ではできないため、フォルダーを配信する
async function serve(file) {
  const root = dirname(resolve(file));
  const server = createServer(async (request, response) => {
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`);
    if (path === join(root, '__blank')) return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html>');
    const known = path.startsWith(root + sep) && await stat(path).then((info) => info.isFile(), () => false);
    if (!known) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(response);
  });
  await new Promise((done) => server.listen(0, 'localhost', done));
  return { url: `http://localhost:${server.address().port}/${encodeURIComponent(basename(file))}`, close: () => server.close() };
}

const local = existsSync(target);
const server = local && people > 1 ? await serve(target) : null;
const url = server?.url ?? (local ? pathToFileURL(resolve(target)).href : target);
let failed = false;
try {
  await withChrome({ url: phone ? 'about:blank' : people > 1 ? new URL('/__blank', url).href : url, timeout: 60000, size: [SIZE[0], SIZE[1] * people] }, async ({ send, evaluate, until, errors }) => {
    await send('Emulation.setDeviceMetricsOverride', { width: SIZE[0], height: SIZE[1] * people, deviceScaleFactor: phone ? 3 : 1, mobile: phone > 0 });
    if (phone) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await send('Emulation.setCPUThrottlingRate', { rate: phone });
      await send('Page.navigate', { url });
    }
    let who = 0;
    const run = async (code, index = who) => {
      const expression = people > 1 ? `frames[${index}].eval(${JSON.stringify(code)})` : code;
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error((exceptionDetails.exception?.description ?? exceptionDetails.text).replace(/^Error: /, '').split('\n    at ')[0]);
      return result.value;
    };
    const everyone = async (label, code, limit = 150000) => {
      for (let i = 0; i < people; i++) {
        const end = Date.now() + limit;
        while (!(await run(code, i).catch(() => false))) {
          if (Date.now() > end) throw new Error(`${i + 1}人目: ${label} が終わりません\n${errors.join('\n')}`);
          await wait(200);
        }
      }
    };
    if (people > 1) {
      await send('Page.addScriptToEvaluateOnNewDocument', { source: await readFile(new URL('./local-broker.js', import.meta.url), 'utf8') });
      await send('Page.navigate', { url: new URL('/__blank', url).href });
      await until('準備', () => document.readyState === 'complete');
      await evaluate((src, count, [width, height]) => {
        document.documentElement.innerHTML = `<body style="margin:0">${`<iframe src="${src}" style="display:block;border:0;width:${width}px;height:${height}px"></iframe>`.repeat(count)}</body>`;
      }, url, people, SIZE);
      errors.length = 0; // 並べる前の空のページの分
    }
    const READY = "typeof app !== 'undefined' && typeof player !== 'undefined' && !app.isPreparing()";
    await everyone('起動', READY);
    if (phone) console.log(`起動 ${await run('(performance.now() / 1000).toFixed(1)')} 秒（CPU ${phone}倍減速）`);
    await wait(1500);
    // 初回のアバター選択の画面（avatar-picker）を閉じる
    for (let i = 0; i < people; i++) await run("app.host.plugins.get('avatar-picker')?.skip()", i);
    for (let i = 0; i < people; i++) await run(`(${install})()`, i);
    if (people > 1) {
      const CODE = "document.querySelector('.multiplayer-row input')";
      await run("document.querySelector('[data-host]').click()", 0);
      let code;
      for (let i = 0; i < 150 && !(code = await run(`${CODE}.value`, 0)); i++) await wait(200);
      for (let i = 1; i < people; i++) await run(`${CODE}.value = ${JSON.stringify(code)}; document.querySelector('[data-join]').click()`, i);
      for (let i = 1; i < people; i++) await until(`${i + 1}人目の参加`, (n) => { const { host } = frames[n].eval('app'); return host.plugins.get('multiplayer').isConnected(); }, i);
      await wait(1000);
      console.log(`${people}人がつながりました`);
    }
    const shoot = async () => {
      await run('app.invalidate()');
      await wait(300);
      await everyone('描画', READY);
      await wait(250);
      const clip = { x: 0, y: SIZE[1] * who, width: SIZE[0], height: SIZE[1], scale: 1 };
      return (await send('Page.captureScreenshot', { format: 'png', ...people > 1 ? { clip } : {} })).data;
    };
    const save = async (file, data) => {
      const path = resolve(file.endsWith('.png') ? file : `${file}.png`);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, Buffer.from(data, 'base64'));
      return path;
    };
    const look = (side, pitch = 0) => run(`__play.look(${(180 - (SIDES[side] ?? Number(side))) * Math.PI / 180}, ${-pitch * Math.PI / 180})`);
    const click = async (id, name) => {
      const [x, y] = await run(`__play.aim(${JSON.stringify(id)}, ${JSON.stringify(name)})`);
      const spot = { x, y: y + SIZE[1] * who * (people > 1), button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x, y: spot.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...spot });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...spot });
      return { changed: await run('__play.changed()'), notice: await run('__play.notice()') };
    };
    const partsOf = async (kind, text) => {
      const cut = text.indexOf('/');
      if (cut < 0) throw new Error(`${kind}:id/部品 の形で指定してください`);
      const [id, all] = [text.slice(0, cut), text.slice(cut + 1).trim()];
      // 名前に空白を含む部品は、全体を1つの名前とみなす
      return [id, await run(`__play.has(${JSON.stringify(id)}, ${JSON.stringify(all)})`) ? [all] : all.split(/\s+/).filter(Boolean)];
    };
    const kinds = {
      go: async (text) => {
        let end;
        for (const point of text.split(';')) {
          const [x, z] = point.split(',').map(Number);
          if (![x, z].every(Number.isFinite)) throw new Error('go:x,z の形で指定してください');
          end = await run(`__play.go(${x}, ${z})`);
        }
        return `[${end}]`;
      },
      use: async (text) => {
        // 前に押した部品の上にポインターが残っていると、その部品が案内に出る
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: SIZE[1] * who * (people > 1) + 2 });
        return run(`__play.use(${JSON.stringify(text)})`);
      },
      press: async (text) => {
        const [id, names] = await partsOf('press', text);
        for (const name of names) {
          const { changed, notice } = await click(id, name);
          if (!changed) throw new Error(`「${name}」を押しても、どの物の状態も変わりませんでした（${notice ? `画面の知らせ: ${notice}` : '離れすぎているか、手前に物があります'}）`);
        }
      },
      refuse: async (text) => {
        const [id, names] = await partsOf('refuse', text);
        const reasons = [];
        for (const name of names) {
          const { changed, notice } = await click(id, name);
          if (changed) throw new Error(`「${name}」は断られず、状態が変わりました`);
          if (!notice) throw new Error(`「${name}」を押しても、断りの理由が画面に出ませんでした（離れすぎているか、手前に物があります）`);
          reasons.push(notice);
        }
        return reasons.join(' / ');
      },
      expect: async (code) => {
        for (let i = 0; i < 100; i++) { if (await run(`(async () => Boolean(${code}))()`)) return '真'; await run('app.invalidate()'); await wait(100); }
        throw new Error('10秒待っても真になりませんでした');
      },
      who: (text) => { const next = Number(text) - 1; if (!(next >= 0 && next < people)) throw new Error(`1〜${people} で指定してください`); who = next; },
      eval: async (code) => JSON.stringify(await run(`(async () => (${code}))()`)),
      save: async (file) => { await writeFile(file, await run('__play.save()')); return file; },
      load: async (file) => run(`__play.load(${JSON.stringify(JSON.parse(await readFile(file, 'utf8')))})`),
      shot: async (file) => save(file, await shoot()),
      gaps: async (file) => {
        await run('__play.mark()');
        const found = [];
        try {
          for (const [name, side, pitch] of [...Object.keys(SIDES).map((side) => [side, side, 0]), ['up', 'north', 70], ['down', 'north', -65]]) {
            await look(side, pitch);
            const data = await shoot();
            const share = await run(`__play.pinkShare(${JSON.stringify(data)})`);
            if (share < 0.0001) continue;
            await save(file.replace(/(\.png)?$/, `-${name}.png`), data);
            found.push(`${name} ${(share * 100).toFixed(2)}%`);
          }
        } finally { await run('__play.unmark(); player.view.setMode(3); app.invalidate()'); }
        return found.length ? `隙間: ${found.join('、')}` : '隙間なし';
      },
      around: async (file) => {
        const views = [];
        for (const side of Object.keys(SIDES)) { await look(side); views.push([side, await shoot()]); }
        await run('player.view.setMode(3); app.invalidate()');
        return withChrome({ url: 'about:blank', size: [1400, 960] }, async (page) => {
          const html = `<body style="margin:0;background:#fff;color:#000;display:grid;grid-template-columns:1fr 1fr;font:16px sans-serif">${views.map(([side, data]) => `<div><b>${side}</b><img style="width:100%;display:block" src="data:image/png;base64,${data}"></div>`).join('')}`;
          await page.send('Runtime.evaluate', { expression: `document.write(${JSON.stringify(html)})` });
          await wait(500);
          return save(file, (await page.send('Page.captureScreenshot', { format: 'png' })).data);
        });
      },
      look: (text) => { const [side, pitch] = text.split(':'); return look(side, Number(pitch ?? 0)); },
      perf: (text) => run(`__play.perf(${Number(text.split(':')[0]) || 4})`),
      third: () => run('player.view.setMode(3); player.view.setPitch(0.15); app.invalidate(); undefined'),
      wait: (ms) => wait(Number(ms)),
      at: (text) => run(`__play.at(${text.split(',').map(Number)})`)
    };
    const began = Date.now();
    for (const [index, step] of steps.entries()) {
      const cut = step.indexOf(':'), kind = cut < 0 ? step : step.slice(0, cut);
      const label = `${index + 1}. ${people > 1 ? `${who + 1}人目 ` : ''}${step}`;
      try {
        if (!Object.hasOwn(kinds, kind)) throw new Error(`知らない手順です（使えるのは ${Object.keys(kinds).join('・')}）`);
        const result = await kinds[kind](cut < 0 ? '' : step.slice(cut + 1));
        console.log(label, '→', result ?? 'OK');
      } catch (error) {
        failed = true;
        console.log(label, '→ 失敗:', error.message);
        console.log('画像:', await save('play-failed.png', await shoot()).catch((problem) => problem.message));
        break;
      }
    }
    const totals = [];
    for (let i = 0; i < people; i++) totals.push(await run('({ walked: __play.walked, moved: __play.moved })', i));
    console.log(`${failed ? '途中で止まりました' : '全手順が終わりました'}（${((Date.now() - began) / 1000).toFixed(0)} 秒、歩いた距離 ${totals.map(({ walked }) => `${walked.toFixed(0)} m`).join('・')}、位置を直接変えた回数 ${totals.reduce((sum, { moved }) => sum + moved, 0)}）`);
    console.log('エラー:', errors.length ? [...new Set(errors)].join('\n') : 'なし');
    if (errors.length) failed = true;
  });
} finally {
  server?.close();
}
process.exit(failed ? 1 : 0);
