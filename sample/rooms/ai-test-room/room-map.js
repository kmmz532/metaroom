import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { AI_TEST_MAP_PLACES, drawAiTestMap } from './map.js';

export function installAiRoomMap({ app, group, host, localPlayer, showToast, text, x, z, roomId }) {
  const { camera, modal, hooks } = app;
  const AI_TEST_ROOM = roomId;
  // The west-wing directory doubles as the AI room's interactive guide map.
  // Both faces are selectable so visitors can approach it from either side.
  const mapFront = group.getObjectByName('ai-test-room-map-front');
  const mapBack = group.getObjectByName('ai-test-room-map-back');
  const mapPortal = host.plugins.get('portal');
  const modal = app.modal;
  if (camera && modal && mapFront && mapBack && mapPortal) {
    const mapView = createSurfaceView({
      camera, modal, hooks, id: 'ai-test-room-map',
      label: 'AIテストルームマップ', closeLabel: text('map.close')
    });
    const frontTarget = { x: x - 13, z: z - 28.15 };
    const backTarget = { x: x - 13, z: z - 30.45 };

    function openMap(board, anchor) {
      const { width, height } = board.geometry.parameters;
      const element = document.createElement('div');
      element.className = 'garden-map';
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * 240);
      canvas.height = Math.round(height * 240);
      const position = localPlayer?.group?.position;
      const here = position ? { x: position.x - x, z: position.z - z } : { x: -13, z: -29.18 };
      const targets = drawAiTestMap(canvas.getContext('2d'), canvas.width, canvas.height, here, { labels: false });
      element.append(canvas);

      for (const target of targets) {
        const place = AI_TEST_MAP_PLACES.find(item => item.id === target.id);
        if (!place) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = place.label;
        button.style.left = `${((target.x + target.width / 2) / canvas.width) * 100}%`;
        button.style.top = `${((target.y + target.height / 2) / canvas.height) * 100}%`;
        button.onclick = () => {
          if (mapPortal.room() !== AI_TEST_ROOM) return;
          const portalId = 'ai-test-room-map:' + place.id;
          const remove = mapPortal.add({
            id: portalId, rooms: [AI_TEST_ROOM, AI_TEST_ROOM],
            anchor, reach: 3, teleport: true,
            destination: () => ({
              x: x + place.destination.x,
              z: z + place.destination.z
            }),
            facing: () => place.yaw
          });
          mapView.close({ instant: true });
          try {
            if (!mapPortal.use(portalId)) showToast?.('移動できません。案内板の近くで操作してください。');
          } finally { remove(); }
        };
        element.append(button);
      }
      mapView.open({ object: board, center: [0, 0, 0], size: [width, height] }, element);
    }

    host.registries.register('interactable', 'ai-test-room-map', {
      action: () => mapPortal.room() === AI_TEST_ROOM ? [
        {
          target: frontTarget, name: 'AIテストルームマップ',
          verb: 'マップを開く', reach: 2.4, dialog: true,
          run: () => openMap(mapFront, frontTarget)
        },
        {
          target: backTarget, name: 'AIテストルームマップ',
          verb: 'マップを開く', reach: 2.4, dialog: true,
          run: () => openMap(mapBack, backTarget)
        }
      ] : null
    });
  }
  }
