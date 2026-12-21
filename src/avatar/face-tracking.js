// Webカメラで顔と手を追跡し、表情・首の向き・手の位置を知らせる。画像の処理はブラウザー内で行い、映像は送らない。
// MediaPipe の tasks-vision は、開始したときに CDN から読み込む。
//
//   createFaceTracking({ t, showToast, onExpressions, onHeadPose, onHands, mirrored, parent })
//     onExpressions(weights | null): 表情の重み / onHeadPose({ yaw, pitch } | null): 首の向き / onHands(hands | null): 手の位置
//     mirrored(): 首の左右を反転するか（カメラがアバターの後ろにあるとき）
//   戻り値: { toggle(), stop(), enabled() }
const TASKS_VISION_VERSION = '1.3.0';
const TASKS_VISION_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}`;
const FACE_LANDMARKER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_LANDMARKER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_INFERENCE_INTERVAL_MS = 125;
const HAND_INFERENCE_INTERVAL_MS = 200;
const MIN_INFERENCE_GAP_MS = 40;
const CALIBRATION_FRAMES = 10;

export function createFaceTracking({
  t = (key) => key,
  showToast = () => {},
  onExpressions = () => {},
  onHeadPose = () => {},
  onHands = () => {},
  mirrored = () => false,
  parent = document.body
}) {
  const panel = Object.assign(document.createElement('section'), { className: 'face-tracking-panel hidden' });
  panel.innerHTML = `
    <video data-face-source autoplay muted playsinline hidden aria-hidden="true"></video>
    <div class="face-tracking-controls">
      <span data-face-status></span>
      <button type="button" data-face-stop></button>
    </div>`;
  parent.appendChild(panel);
  const cameraVideo = panel.querySelector('[data-face-source]');
  const status = panel.querySelector('[data-face-status]');
  status.textContent = t('metaroom.face.preparing');
  panel.querySelector('[data-face-stop]').textContent = t('metaroom.face.stop');
  cameraVideo.muted = true;
  panel.addEventListener('pointerdown', (event) => event.stopPropagation());
  panel.querySelector('[data-face-stop]').addEventListener('click', () => {
    stopFaceTracking();
    showToast(t('metaroom.face.off'));
  });

  let faceTrackingEnabled = false;
  let faceTrackingStarting = false;
  let generation = 0;
  let cameraStream = null;
  let faceLandmarker = null;
  let handLandmarker = null;
  let frameRequest = 0;
  let lastFaceInferenceAt = -Infinity;
  let lastHandInferenceAt = -Infinity;
  let lastInferenceAt = -Infinity;
  let calibrationCount = 0;
  let calibrationYaw = 0;
  let calibrationPitch = 0;
  let neutralYaw = 0;
  let neutralPitch = 0;

  function resetCalibration() {
    calibrationCount = 0;
    calibrationYaw = 0;
    calibrationPitch = 0;
    neutralYaw = 0;
    neutralPitch = 0;
  }

  function clampValue(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function activation(value, threshold = 0.18, full = 1) {
    return clampValue((value - threshold) / (full - threshold), 0, 1);
  }

  function updateFacialExpressions(categories) {
    const score = Object.fromEntries(categories.map(({ categoryName, score: value }) => [categoryName, value]));
    const max = (...names) => Math.max(0, ...names.map((name) => score[name] || 0));
    onExpressions({
      joy: activation(max('mouthSmileLeft', 'mouthSmileRight'), 0.2),
      angry: activation(max('browDownLeft', 'browDownRight'), 0.25),
      sad: activation(max('mouthFrownLeft', 'mouthFrownRight'), 0.2),
      mouthOpen: activation(max('jawOpen'), 0.12, 0.65),
      surprised: activation(max('eyeWideLeft', 'eyeWideRight'), 0.2),
      blink: activation(max('eyeBlinkLeft', 'eyeBlinkRight'), 0.12, 0.55)
    });
  }

  function updateHeadPose(landmarks) {
    const leftEye = landmarks[33];
    const rightEye = landmarks[263];
    const nose = landmarks[1];
    const chin = landmarks[152];
    if (!leftEye || !rightEye || !nose || !chin) return;

    const eyeCenterX = (leftEye.x + rightEye.x) / 2;
    const eyeCenterY = (leftEye.y + rightEye.y) / 2;
    const eyeSpan = Math.abs(rightEye.x - leftEye.x);
    const faceHeight = chin.y - eyeCenterY;
    if (eyeSpan < 0.04 || faceHeight < 0.04) return;

    const yawSignal = (nose.x - eyeCenterX) / eyeSpan;
    const pitchSignal = (nose.y - eyeCenterY) / faceHeight;
    if (calibrationCount < CALIBRATION_FRAMES) {
      calibrationYaw += yawSignal;
      calibrationPitch += pitchSignal;
      calibrationCount++;
      if (calibrationCount === CALIBRATION_FRAMES) {
        neutralYaw = calibrationYaw / calibrationCount;
        neutralPitch = calibrationPitch / calibrationCount;
        status.textContent = t('metaroom.face.tracking');
      }
      return;
    }

    const yawDirection = mirrored() ? -1 : 1;
    onHeadPose({
      yaw: clampValue((yawSignal - neutralYaw) * 2.2 * yawDirection, -0.65, 0.65),
      pitch: clampValue((pitchSignal - neutralPitch) * 2.5, -0.5, 0.5)
    });
  }

  function updateHandPose(result) {
    const hands = {};
    result.landmarks?.forEach((landmarks, index) => {
      const side = result.handedness?.[index]?.[0]?.categoryName?.toLowerCase();
      const wrist = landmarks[0];
      const palm = landmarks[9];
      if ((side === 'left' || side === 'right') && wrist && palm) {
        hands[side] = { x: wrist.x, y: wrist.y, z: palm.z };
      }
    });
    onHands(hands);
  }

  function processFrame(timestamp) {
    if (!faceTrackingEnabled || !faceLandmarker) return;
    frameRequest = requestAnimationFrame(processFrame);
    if (cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const faceDue = timestamp - lastFaceInferenceAt >= FACE_INFERENCE_INTERVAL_MS;
    const handDue = handLandmarker && timestamp - lastHandInferenceAt >= HAND_INFERENCE_INTERVAL_MS;
    if ((!faceDue && !handDue) || timestamp - lastInferenceAt < MIN_INFERENCE_GAP_MS) return;
    const facePriority = faceDue ? (timestamp - lastFaceInferenceAt) / FACE_INFERENCE_INTERVAL_MS : -1;
    const handPriority = handDue ? (timestamp - lastHandInferenceAt) / HAND_INFERENCE_INTERVAL_MS : -1;
    const runFaceInference = faceDue && facePriority >= handPriority;
    lastInferenceAt = timestamp;

    try {
      if (runFaceInference) {
        lastFaceInferenceAt = timestamp;
        const result = faceLandmarker.detectForVideo(cameraVideo, timestamp);
        const categories = result.faceBlendshapes?.[0]?.categories;
        const landmarks = result.faceLandmarks?.[0];
        if (!categories || !landmarks) {
          onExpressions(null);
          onHeadPose(null);
          status.textContent = t('metaroom.face.noFace');
          return;
        }
        updateFacialExpressions(categories);
        updateHeadPose(landmarks);
      } else if (handLandmarker) {
        lastHandInferenceAt = timestamp;
        updateHandPose(handLandmarker.detectForVideo(cameraVideo, timestamp));
      }
    } catch (error) {
      console.error('Face tracking failed', error);
      stopFaceTracking();
      showToast(t('metaroom.face.failed'));
    }
  }

  function stopFaceTracking() {
    generation++;
    faceTrackingStarting = false;
    faceTrackingEnabled = false;
    cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    const stream = cameraStream;
    cameraStream = null;
    stream?.getTracks().forEach((track) => track.stop());
    cameraVideo.pause();
    cameraVideo.srcObject = null;
    panel.classList.add('hidden');
    faceLandmarker?.close();
    faceLandmarker = null;
    handLandmarker?.close();
    handLandmarker = null;
    onExpressions(null);
    onHeadPose(null);
    onHands(null);
    resetCalibration();
  }

  async function startFaceTracking() {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast(t('metaroom.face.unavailable'));
      return;
    }
    const requestId = ++generation;
    faceTrackingStarting = true;
    showToast(t('metaroom.face.starting'));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320, max: 640 },
          height: { ideal: 240, max: 480 }
        },
        audio: false
      });
      if (requestId !== generation) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStream = stream;
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener(
          'ended',
          () => {
            if (cameraStream === stream) {
              stopFaceTracking();
              showToast(t('metaroom.face.ended'));
            }
          },
          { once: true }
        );
      });
      cameraVideo.srcObject = stream;
      panel.classList.remove('hidden');
      status.textContent = t('metaroom.face.loading');
      await cameraVideo.play();

      const { FaceLandmarker, FilesetResolver, HandLandmarker } = await import(
        `${TASKS_VISION_BASE}/vision_bundle.mjs`
      );
      if (requestId !== generation) return;
      const vision = await FilesetResolver.forVisionTasks(`${TASKS_VISION_BASE}/wasm`);
      if (requestId !== generation) return;
      const faceTask = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true
      });
      if (requestId !== generation) {
        faceTask.close();
        return;
      }
      faceLandmarker = faceTask;
      const handTask = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: HAND_LANDMARKER_MODEL },
        runningMode: 'VIDEO',
        numHands: 2
      });
      if (requestId !== generation) {
        handTask.close();
        return;
      }
      handLandmarker = handTask;
      faceTrackingEnabled = true;
      faceTrackingStarting = false;
      lastFaceInferenceAt = -Infinity;
      lastHandInferenceAt = performance.now();
      lastInferenceAt = -Infinity;
      resetCalibration();
      status.textContent = t('metaroom.face.lookForward');
      frameRequest = requestAnimationFrame(processFrame);
      showToast(t('metaroom.face.on'));
    } catch (error) {
      if (requestId !== generation) return;
      console.warn('Webカメラトラッキングを開始できませんでした', error);
      stopFaceTracking();
      showToast(t('metaroom.face.startFailed'));
    }
  }

  function toggleFaceTracking() {
    if (faceTrackingEnabled || faceTrackingStarting) {
      stopFaceTracking();
      showToast(t('metaroom.face.off'));
      return;
    }
    void startFaceTracking();
  }

  function dispose() {
    try {
      stopFaceTracking();
    } finally {
      panel.remove();
    }
  }

  return { toggle: toggleFaceTracking, stop: stopFaceTracking, dispose, enabled: () => faceTrackingEnabled };
}
