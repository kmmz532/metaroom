import { GARDEN } from './index.js';
import { GATE_SITES } from './gate-sites.js';

// 庭にあるポータルの宣言。
export const GARDEN_PORTALS = [
  { id: 'to-room', area: 'garden', to: 'room',
    at: [GARDEN.x + GATE_SITES.lobby.x, GARDEN.z + GATE_SITES.lobby.z],
    rotation: GATE_SITES.lobby.yaw, color: 0xf472b6,
    nameKey: 'sample.portal.room', view: 'lobby/portal-view' },
  { id: 'to-fambia-factory', area: 'garden', to: 'fambia-factory',
    at: [GARDEN.x + GATE_SITES['fambia-factory'].x, GARDEN.z + GATE_SITES['fambia-factory'].z],
    rotation: GATE_SITES['fambia-factory'].yaw, color: 0xf59e0b,
    name: 'Fambia Factory', view: 'fambia-factory/portal-view' }
];
