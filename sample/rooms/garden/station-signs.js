// The signs of the subway entrance, drawn on canvases. Each is painted when it is asked for.
import { pane } from './destinations.js';

const FONT = '"Yu Gothic", "Hiragino Sans", sans-serif';
export const LINE = '#2f6b54', MARK = '#d9592b'; // The colours of the line and its station numbers.

// A lit sign of w by h drawing units.
const stationLabel = (key, w, h, paint) => pane('station-' + key, { emissive: 0.75, roughness: 0.5, size: 1024 }, ctx => {
  ctx.scale(1024 / w, 1024 / h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  paint(ctx, (size, weight = 700) => { ctx.font = `${weight} ${size}px ${FONT}`; });
});
const STOPS = ['米田', '川端', '米田温泉', '岬公園', '市役所前'];

export const STATION_SIGNS = {
  board: () => stationLabel('board', 640, 100, (ctx, font) => {
    ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0, 0, 640, 100);
    ctx.fillStyle = LINE; ctx.fillRect(0, 78, 640, 22);
    ctx.fillStyle = '#17211d'; font(50); ctx.fillText('地下鉄  米田駅', 250, 42);
    font(24, 600); ctx.fillText('Meta Station', 535, 44);
  }),
  mark: () => stationLabel('mark', 100, 100, (ctx, font) => {
    ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0, 0, 100, 100);
    ctx.fillStyle = MARK; ctx.beginPath(); ctx.arc(50, 50, 42, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; font(58, 800); ctx.fillText('M', 50, 54);
  }),
  // The line from this station, as printed beside the doors.
  map: () => stationLabel('map', 360, 240, (ctx, font) => {
    ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0, 0, 360, 240);
    ctx.fillStyle = LINE; ctx.fillRect(0, 0, 360, 40); ctx.fillRect(34, 118, 292, 9);
    ctx.fillStyle = '#ffffff'; font(20); ctx.textAlign = 'left'; ctx.fillText('路線図', 16, 21);
    font(11, 500); ctx.fillText('Line Map', 90, 23);
    ctx.textAlign = 'center';
    STOPS.forEach((name, i) => {
      const x = 40 + i * 70;
      ctx.fillStyle = i ? '#ffffff' : MARK; ctx.strokeStyle = i ? LINE : MARK; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, 122.5, 10, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#17211d'; font(15); ctx.fillText(name, x, 152);
    });
    ctx.fillStyle = MARK; font(12); ctx.fillText('現在の駅', 40, 92);
    ctx.fillStyle = '#5b6b67'; font(11, 500); ctx.textAlign = 'left'; ctx.fillText('急行は 川端・米田温泉 を通過します', 16, 212);
  }),
  // A poster for the lighthouse at the end of the park.
  sea: () => stationLabel('sea', 200, 290, (ctx, font) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 190);
    for (const [stop, color] of [[0, '#172a4a'], [0.6, '#5a5f8c'], [1, '#f0a873']]) sky.addColorStop(stop, color);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 200, 290);
    ctx.fillStyle = '#fff3cf40'; ctx.beginPath(); ctx.moveTo(136, 74); ctx.lineTo(0, 34); ctx.lineTo(0, 92); ctx.fill();
    ctx.fillStyle = '#1d4259'; ctx.fillRect(0, 178, 200, 112);
    ctx.fillStyle = '#e9b48a55'; for (let i = 0; i < 9; i++) ctx.fillRect(18 + i * 7, 184 + i * 7, 74 - i * 5, 2);
    ctx.fillStyle = '#22303a'; ctx.beginPath(); ctx.moveTo(92, 196); ctx.quadraticCurveTo(130, 148, 200, 154); ctx.lineTo(200, 206); ctx.fill();
    ctx.fillStyle = '#f5f1e6'; ctx.beginPath(); ctx.moveTo(126, 160); ctx.lineTo(130, 84); ctx.lineTo(142, 84); ctx.lineTo(146, 160); ctx.fill();
    ctx.fillStyle = MARK; ctx.fillRect(128, 106, 16, 12); ctx.fillRect(127, 134, 18, 12); ctx.fillRect(127, 66, 18, 6);
    ctx.fillStyle = '#fff6d8'; ctx.fillRect(130, 72, 12, 12);
    ctx.fillStyle = '#ffffff'; font(30); ctx.textAlign = 'left'; ctx.fillText('海へ、15分。', 16, 232, 170);
    font(13, 500); ctx.fillText('岬公園  灯台と夜の海', 17, 262);
  }),
  // A poster for the hot spring.
  spring: () => stationLabel('spring', 200, 290, (ctx, font) => {
    ctx.fillStyle = '#efe4cb'; ctx.fillRect(0, 0, 200, 290);
    ctx.fillStyle = '#c4553a'; ctx.beginPath(); ctx.arc(100, 104, 66, 0, 7); ctx.fill();
    ctx.strokeStyle = '#f7efdc'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    for (const x of [72, 100, 128]) { ctx.beginPath(); ctx.moveTo(x, 122); ctx.bezierCurveTo(x - 16, 104, x + 16, 88, x, 64); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(100, 112, 42, 0.35, Math.PI - 0.35); ctx.stroke();
    ctx.fillStyle = '#3b2c22'; font(38); ctx.fillText('米田温泉', 100, 212, 176);
    font(13, 500); ctx.fillText('湯けむりの街を歩く', 100, 246);
    ctx.fillStyle = LINE; ctx.fillRect(0, 272, 200, 18);
  }),
  guide: () => stationLabel('guide', 480, 60, (ctx, font) => {
    ctx.fillStyle = '#1d2624'; ctx.fillRect(0, 0, 480, 60);
    ctx.fillStyle = MARK; ctx.beginPath(); ctx.arc(34, 30, 20, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; font(28, 800); ctx.fillText('M', 34, 32);
    ctx.textAlign = 'left'; font(28); ctx.fillText('改札', 72, 31); font(17, 500); ctx.fillText('Ticket Gates', 142, 33);
    font(34); ctx.fillText('↓', 430, 30);
  }),
  name: () => stationLabel('name', 340, 66, (ctx, font) => {
    ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0, 0, 340, 66);
    ctx.fillStyle = LINE; ctx.fillRect(0, 54, 340, 12);
    ctx.fillStyle = '#17211d'; font(30); ctx.fillText('米田駅', 112, 29); font(16, 500); ctx.fillText('Meta Station', 238, 31);
  })
};
