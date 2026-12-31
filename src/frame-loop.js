// 毎フレームの処理。描画の間引きと停止・再開、時計、更新処理の呼び出し、画面復帰を扱う。
//   listen: 破棄時に解除されるイベント登録 / debugging・isDisposed: 現在の状態を返す関数
//   held: 部屋を組み立てている途中か。true の間は更新も描画も行わず、「読み込み中」だけを出す
import { Timer } from 'three/addons/misc/Timer.js';
import { createCanvasTextureRecovery } from './canvas-texture.js';
import { releaseStaleContexts } from './context-release.js';
import { createRenderLoop } from './render-loop.js';
import { createRenderPacer, RATES } from './render-pacing.js';
import { createRenderScheduler } from './render-scheduler.js';
import { createSimulationClock } from './simulation-clock.js';

export function createFrameLoop({
  renderer, scene, camera, hooks, quality, graphics, modal, monitor, hitchLog, readiness, waitingNotice,
  showToast, listen, maxDelta, debugging, isDisposed, held = () => false
}) {
  const timer = new Timer();
  const pacer = createRenderPacer();
  let renderLoop = null;
  const renderScheduler = createRenderScheduler({
    onInvalidate: () => {
      pacer.touch(performance.now());
      renderLoop?.wake();
    }
  });
  const invalidate = () => renderScheduler.invalidate();
  const keepRendering = (reason) => renderScheduler.keepRendering(reason);
  const scheduleAt = (time, reason) => renderScheduler.scheduleAt(time, reason);
  const scheduleIn = (delay, reason) => renderScheduler.scheduleIn(delay, reason);
  const emitSimulationTick = monitor.measure('core', (dt, info) => hooks.emit('simulation:tick', dt, info), 'simulation:tick');
  const simulation = createSimulationClock((dt, info) => {
    if (held()) return;
    if (debugging()) emitSimulationTick(dt, info);
    else hooks.emit('simulation:tick', dt, info);
  });
  const textureRecovery = createCanvasTextureRecovery(scene);
  let contextLost = false;
  function resumePresentation() {
    if (isDisposed()) return;
    simulation.wake();
    renderScheduler.invalidate();
    timer.reset();
    quality.update(null);
    pacer.touch(performance.now());
    hitchLog.skip();
    monitor?.skip();
    textureRecovery.request();
  }
  listen(document, 'visibilitychange', () => {
    if (!document.hidden) resumePresentation();
    else {
      simulation.wake();
      // VRの間は、ページが隠れていてもヘッドセットへ描き続ける
      if (!renderer.xr.isPresenting) renderLoop?.sleep();
    }
  });
  listen(globalThis, 'pageshow', event => { if (event.persisted) resumePresentation(); });
  listen(renderer.domElement, 'webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    renderLoop?.sleep();
    releaseStaleContexts(scene);
  });
  listen(renderer.domElement, 'webglcontextrestored', () => {
    contextLost = false;
    readiness.invalidate();
    monitor?.restart();
    resumePresentation();
  });
  for (const event of [
    'pointerdown', 'pointermove', 'pointerup', 'mousemove', 'wheel',
    'keydown', 'keyup', 'touchstart', 'touchmove', 'touchend', 'touchcancel',
    'resize', 'gamepadconnected', 'gamepaddisconnected'
  ])
    listen(globalThis, event, invalidate, { capture: true, passive: true });
  listen(globalThis, 'blur', invalidate);
  let renderUpdate = () => {};
  const updateHandlers = new Set();
  // 毎フレームの更新を登録する（createPlayer の autoUpdate など）。
  // app.start(update) の update の後に呼ばれ、戻り値 {camera, rendered} は描画に使われる。
  const measuredRenderUpdate = monitor.measure('core', (dt) => renderUpdate(dt), 'app.update');
  const measuredUpdateHandlers = monitor.measure('core', (dt, accept) => {
    for (const handler of [...updateHandlers]) accept(handler(dt));
  }, 'app.onUpdate');
  function onUpdate(handler) {
    if (typeof handler !== 'function')
      throw new Error('app.onUpdate: a function (dt) => {} is required');
    updateHandlers.add(handler);
    return () => updateHandlers.delete(handler);
  }

  function step(time, rate) {
    renderScheduler.consume();
    textureRecovery.update();
    timer.update(time);
    // 間引いている間の間隔は、GPU の負荷の判断に使わない
    quality.update(rate < RATES.active ? null : time);
    const rawDelta = timer.getDelta();
    const deltaLimit = Number.isFinite(rate) && rate > 0 ? Math.max(maxDelta, 1.5 / rate) : maxDelta;
    // A bad clock sample must never propagate NaN/Infinity into frame hooks or Three.js transforms.
    const dt = Number.isFinite(rawDelta) && rawDelta >= 0 && Number.isFinite(deltaLimit) && deltaLimit > 0
      ? Math.min(rawDelta, deltaLimit)
      : 0;
    // update の戻り値: true は描画済み。{ camera, rendered } は使ったカメラと、描画済みかどうか
    let result;
    let rendered = false;
    try {
      result = debugging() ? measuredRenderUpdate(dt) : renderUpdate(dt);
      if (debugging()) measuredUpdateHandlers(dt, (next) => { if (next) result = next; });
      else for (const handler of [...updateHandlers]) {
        const next = handler(dt);
        if (next) result = next;
      }
      rendered = result === true || result?.rendered === true;
    } catch (error) {
      // 1つの更新処理の例外で画面全体が真っ暗にならないよう、理由を出して
      // 素のシーンだけでも描く。同じ例外は繰り返し出さない。
      const message = error?.message ?? String(error);
      if (message !== step.lastError) {
        step.lastError = message;
        console.error('[metaroom] frame update failed:', error);
        showToast?.(message);
      }
    }
    const view = result?.camera ?? camera;
    pacer.watch(view.matrixWorld.elements, time);
    try {
      hooks.emit('frame', dt, view);
    } catch (error) {
      console.error('[metaroom] frame hook failed:', error);
    }
    if (!rendered) {
      readiness.arm();
      hooks.applyFilters('render:frame', () => renderer.render(scene, view), view)();
    }
    waitingNotice.update(readiness.waiting());
  }

  let wasHeld = false;
  function onRenderFrame(time, xrFrame) {
    if (contextLost || (document.hidden && !renderer.xr.isPresenting)) {
      renderLoop.sleep();
      return;
    }
    // 途中の部屋を描くと、光源が増えるたびにシェーダーを作り直す。床ができる前に歩き出すこともある
    if (held()) {
      wasHeld = true;
      waitingNotice.update(true);
      return;
    }
    if (wasHeld) {
      wasHeld = false;
      resumePresentation();
    }
    // 停止中のLoopをVRの開始で起こすと、three.jsは画面のフレームも始める。VRのフレームだけを使う
    if (renderer.xr.isPresenting && !xrFrame) return;
    let rate = Infinity;
    if (!renderer.xr.isPresenting) {
      if (graphics.frameRate.value === 'auto' && quality.state.quality !== 'high')
        rate = hooks.applyFilters('render:rate', pacer.rate(time, {
          paused: modal.isOpen(),
          idleDisabled: !graphics.onDemandRendering.value || renderScheduler.activeLeaseCount > 0
        }));
      else if (graphics.frameRate.value !== 'unlimited' && graphics.frameRate.value !== 'auto') {
        const cap = Number(graphics.frameRate.value);
        rate = Math.min(cap, hooks.applyFilters('render:rate', pacer.rate(time, {
          paused: modal.isOpen(),
          idleDisabled: !graphics.onDemandRendering.value || renderScheduler.activeLeaseCount > 0
        })));
      }
      if (rate < Infinity && !pacer.due(time, rate)) return;
    }
    const paced = rate < RATES.active;
    const run = () => step(time, rate);
    hitchLog.measure(debugging() && monitor ? () => monitor.frame(run, { paced }) : run, { paced });
  }

  const continuousHookNames = ['frame', 'player:before-update', 'player:update', 'player:render'];
  const activeContinuousHooks = () =>
    continuousHookNames.filter(name => hooks.needsContinuous(name));
  const activeContinuousHookDetails = () =>
    continuousHookNames.flatMap(name =>
      hooks.continuousListeners(name).map(({ owner, legacy, error }) => ({
        name, owner, legacy, error: Boolean(error)
      }))
    );
  function shouldContinueRendering() {
    return held() || wasHeld || // 組み上がったら、必ず1度は描く
      renderScheduler.needsFrame ||
      readiness.waiting() ||
      readiness.preparing() ||
      waitingNotice.visible() || // 表示を消すフレームまで続ける
      !graphics.onDemandRendering.value ||
      renderer.xr.isPresenting ||
      activeContinuousHooks().length > 0;
  }

  renderLoop = createRenderLoop({
    setAnimationLoop: (callback) => renderer.setAnimationLoop(callback),
    onFrame: onRenderFrame,
    shouldContinue: shouldContinueRendering
  });
  listen(renderer.xr, 'sessionstart', () => renderLoop?.wake());
  listen(renderer.xr, 'sessionend', resumePresentation);

  function start(update = () => {}) {
    if (isDisposed()) throw new Error('Cannot start a disposed Metaroom app');
    renderUpdate = update;
    simulation.start();
    renderLoop.start();
  }

  // 描画の稼働状況（app.rendering と context.render.rendering）
  const rendering = {
    get running() { return renderLoop?.running ?? false; },
    get requested() { return renderScheduler.requested; },
    get activeReasons() { return renderScheduler.activeReasons; },
    get scheduledReasons() { return renderScheduler.scheduledReasons; },
    get activeHooks() { return activeContinuousHooks(); },
    get activeHookDetails() { return activeContinuousHookDetails(); }
  };

  return {
    timer, renderScheduler, rendering, invalidate, keepRendering, scheduleAt, scheduleIn, onUpdate, start,
    holding: () => held() || wasHeld, // 組み立て中か、組み上がった後の最初のフレームを待っている
    wake: () => renderLoop.wake(),
    stop() {
      simulation.stop();
      renderLoop.stop();
    }
  };
}
