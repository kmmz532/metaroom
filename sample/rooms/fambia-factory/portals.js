import { FAMBIA_FACTORY_ROOM, FAMBIA_FACTORY_ORIGIN } from './index.js';

// 工場にあるポータルの宣言。
export const FAMBIA_FACTORY_PORTALS = [
  { id: 'to-fambia-garden', room: FAMBIA_FACTORY_ROOM, to: 'garden',
    at: [FAMBIA_FACTORY_ORIGIN.x, FAMBIA_FACTORY_ORIGIN.z],
    rotation: Math.PI, color: 0x34d399, name: 'Garden', view: 'garden/portal-view' }
];
