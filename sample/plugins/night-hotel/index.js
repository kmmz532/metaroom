import { perceivedPhase, junctionBacktrack } from './game.js';
import { createStamina } from './stamina.js';
import { createFearFace } from '../surprised/scared-face.js';
import { beamAim, createEquipment, mergeEquipmentPose } from './item-draw.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { contains, perimeter, progressZ, routeAt, worldToLocal, localToWorld, entryLocal, exitLocal, atExitApproach } from '../../rooms/night-hotel/world-map.js';
import * as THREE from 'three';
import { createRun, MAX_PLAYERS, othersClosetMoves, isEliminated, livingMembers, difficultyOf, searchHintDelay, validSnapshot, passageIsOpen, checkpointDoorClosed, openedDrawers, firstRoom, checkpoint, checkpointsFor, underBed, threatPosition, closetCode, closetIndex, closetRoom, isClosetHidden, lockpickCount, lockpickTaken, keyAccessible, sideState, sideOpen, sideKeyTaken, sideUnlocked, underDesk, inventoryOf, INVENTORY_CAPACITY, chestOpen, roomUnpowered, lootAccessible, stillness, threatExposes, isChasePhase, chasePosition, hasRoomBit, circuitOn, finaleCount, finaleReady, objectiveReady, FINALE_CIRCUITS, CHASE_MIN_SPEED, CHASE_CROUCH_SPEED } from './game.js';
import { doorNumber, planRoom, ROOM_COUNT, roomPositions, isChaseRoom } from '../../rooms/night-hotel/room-plan.js';
import { createDoor, createPalette, disposeHotel, doorHandleAt } from '../../rooms/night-hotel/index.js';
import { createHotelSound, ambientAnchor, ambientLight, threatWarningLight, threatWarningSound } from './sound.js';
import { createFlashlight, createRemoteBeams } from '../../rooms/night-hotel/flashlight.js';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { difficultyTable } from './terminal-content.js';
import { createHostWatch } from './connection-watch.js';
import { loadCheckpoints, saveCheckpoint } from './save.js';
import { createResult, loadResults, storeResult, resultReady } from './results.js';
import { resultView, historyView, unavailableResultView } from './result-view.js';
import { failureFrame } from './failure-sequence.js';
import { createHotelHud } from './hud.js';
import { createHotelTouchUi } from './touch-ui.js';
import { prefetchHotelArt } from '../../rooms/night-hotel/art.js';
import { lighterModel, lockpickModel, keyModel, disposeItem, lockFrame, placeHandTool, resetHeldModels } from '../../rooms/night-hotel/items.js';
import { createHotelLights } from '../../rooms/night-hotel/render.js';
import { prepareHotelRoom, runFor } from '../../rooms/night-hotel/optimize.js';
import { createDoorCamera, updateCutaway, keepCameraOutsideFurniture } from '../../rooms/night-hotel/cutaway.js';
import { closetPeekPose, closetCameraMode, outsideClosetCamera } from '../../rooms/night-hotel/closet-view.js';
import { lowPassOverlap, chaseVisualRoute, chaseIntroProgress, chaseSource } from '../../rooms/night-hotel/chase-layout.js';
import { assistProgress, chaseCrouchHint, clearApproach, resolvedApproach, directAssist, shortApproach } from './interaction-assist.js';
import { stopEmote } from '../../../src/avatar/pose.js';
import { guidanceFor, isProminent } from './guidance.js';
import { keyLabel } from '../../../src/input/key-bindings.js';
import { createHotelAnimation, ease, reachParams } from './animation.js';
import { createCompanionGame } from './companion-game.js';
import { cleanReachMotion, motionDelay, UNLOCK_CONTACT, unlockTwist, reachTime } from './interaction-motion.js';
import { HOTEL_ENTRANCE } from '../../rooms/lobby/doorway.js';
import './style.css';
import './fonts.css';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const TOPIC = 'night-hotel';
const terminal = (phase) => phase === 'failed' || phase === 'complete';
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function nightHotel({ roomGroup, entrance = HOTEL_ENTRANCE, returnPosition = { x: HOTEL_ENTRANCE.x, z: -2.5 }, extraEntrances = [] }) {
  return {
    id: TOPIC,
    requires: ['portal', 'audio', 'multiplayer'],
    optional: ['ai-companion', 'command'],
    setup(context) {
      const { scene, player, hooks, t, camera } = context;
      const portal = context.plugin('portal');
      const mp = context.plugin('multiplayer');
      const sound = createHotelSound(context.plugin('audio'));
      prefetchHotelArt();
      const roomPalette = createPalette();
      const entrances = [{ area: 'room', group: roomGroup, entrance, returnPosition }, ...extraEntrances].map((entry) => ({
        ...entry,
        gate: createDoor(entry.group, roomPalette, { ...entry.entrance, label: 'HOTEL' })
      }));
      let origin = entrances[0];
      let gate = origin.gate;
      const selectOrigin = (entry) => { origin = entry; gate = entry.gate; };
      const actor = player.group;
      const animation = createHotelAnimation(context);
       function playBreath() {
         animation.exhaustion();
         sound.play('exhausted-breath', 0.45, undefined, actor.position);
       }
       context.register('command','surpriseBreath',()=>{
         if (context.app.modal.isOpen() || !hooks.check('player:posture') || player.sitState.active || player.movement.isProne() || player.emote.id) return;
         playBreath();
       });
      const self = () => mp.selfId() ?? 'local';
      const authority = () => !mp.selfId() || mp.isHost();
      const send = (kind, data) => hooks.emit('multiplayer:send', `${TOPIC}:${kind}`, data);
      let run = null;
      let snapshot = null;
      let requested = false;
      let serial = 0;
      let lastSerial = -1;
      let rooms = [];
      let builtSeed = null;
      let positions = [];
      let lastAttempt = -1;
      let hideMotion = null;
      let aidedRun = ''; // the attempt the AI companion took part in
      const othersClosets = new Map(); // closet -> seconds until its doors close behind another member
      let pending = null;
      let travel = null;
      let bedAssist = null;
      let deskAssist = null;
      let attackClock = 0;
      let preparing = null;
      let localRoom = null;
      let localHidden = false;
      let localCloset = null;
      let glowTime = 0;
      const glowCollected = new Set();
      const glowLight = new THREE.PointLight(0x76c996, 0, 2.4, 2);
      glowLight.visible = false;
      scene.add(glowLight);
      let savedView = false;
      let collisionKey = '';
      let collisionBoxes = [];
      let areaKey = '';
      let areaRooms = [];
      const hotelLights = createHotelLights(scene);
      let savedBackground = null;
      let savedFog = null;
      let lastPhase = '';
      let lastMasks = new Map();
      let lastSideMasks = new Map();
      let rattleClock = 0;
      let lastKey = false;
      let clock = 0;
      let networkClock = 0;
      const hostWatch=createHostWatch();
      let lastSyncReply=-Infinity;
      let battery = 100;
      let flashlightOn = false;
      let selected = -1;
      let selectedCode = '';
      const equipment = createEquipment();
      let lighterFuel = 100;
      let lastBag = '';
      const lighter = lighterModel(), pick = lockpickModel(), heldKey=keyModel();
      lighter.visible=pick.visible=heldKey.visible=false;scene.add(lighter,pick,heldKey);
      const lighterLight=new THREE.PointLight(0xffac59,0,3,2);scene.add(lighterLight);
      let completedResult = null;
      let resultShown = false;
      let resultSaved = false;
      let searchClock = 0;
      let searchRoom = '';
      const collected = new Set();
      let remotes = [];
      const motionSamples=new Map();
      // The lobby's ceiling light must not reach the hotel: it would pour in whenever the camera
      // leaves the room and the roof or a wall is cut away.
      const ceilingLights = scene.children.filter((node) => node.isDirectionalLight).map((node) => [node, node.userData.shadowIntensity]);
      const hemispheres = scene.children.filter((node) => node.isHemisphereLight).map((node) => [node, node.intensity]);
      const background = new THREE.Color(0x100c0b);
      const fog = new THREE.FogExp2(0x100c0b, 0.065);
      const flashlight = new THREE.SpotLight(0xfff0cd, 22, 12, 0.38, 0.7, 1.7);
      flashlight.visible = false;
      scene.add(flashlight, flashlight.target);
      const direction = new THREE.Vector3();
      const heldLight = createFlashlight(scene);
      const remoteLights = new Map();
      const remoteBeams = createRemoteBeams(scene);
      const handPosition = new THREE.Vector3();
      const forward = new THREE.Vector3();
      let savedMark = '';

      const ui = createHotelHud(t, context.renderer);
      const {hud,title,items,retry,result:resultButton} = ui;
      document.body.append(hud);
      const staminaMeter = document.createElement('progress');
      staminaMeter.max = 100;
      staminaMeter.value = 100;
      
      staminaMeter.setAttribute('aria-label', 'Stamina');
      staminaMeter.className = 'night-hotel-stamina';
      const staminaTrack = document.createElement('div');
      staminaTrack.className = 'night-hotel-stamina-track';
      staminaTrack.hidden = true;
      staminaTrack.append(staminaMeter);
      hud.querySelector('.night-hotel-inventory').append(staminaTrack);
      const stamina = createStamina();
      let staminaRun = '';
      const touchUi=createHotelTouchUi({hud,app:context.app,hooks,player,t});
      const inHotel = () => localRoom !== null && portal.area() === 'night-hotel';
      hooks.filter('floor:surface', (surface, position) => inHotel() ? (roomAt(position) ?? localRoom).surfaceAt(position) : surface);
      const spectating=()=>inHotel()&&!terminal(snapshot?.phase)&&isEliminated(snapshot,self());
      const eligibleSpectatorTarget=r=>r&&r.action?.area===HOTEL_AREA&&!isEliminated(snapshot,r.id)&&snapshot?.party.some(m=>m[0]===r.id);
      const spectatorTarget=()=>{
        const body=companion?.actor();
        // Local AI-only runs need not receive multiplayer remote updates.
        return remotes.find(r=>r.id!==body?.id&&eligibleSpectatorTarget(r))??(eligibleSpectatorTarget(body)?body:null);
      };
      hooks.guard('view:avatar',()=>!spectating());
      hooks.guard('view:arms',()=>!spectating());
      hooks.guard('multiplayer:remote-visible',r=>r.action?.area!==HOTEL_AREA||!isEliminated(snapshot,r.id)||terminal(snapshot?.phase));
      const sittingOnFloor = () => player.sitState.seat?.floor ? player.sitState.blend : 0;
      const coveredByFurniture = (r, at, heading, height, prone, seated) => underBed(r.bedCollider, at, heading, height, prone) || r.desks.some(d => underDesk(d.bounds, at, height, seated, prone, heading));
      const insideDesk = (r, at) => r.desks.some(({ bounds: b }) => at.x >= b.minX - 0.20 && at.x <= b.maxX + 0.20 && at.z >= b.minZ - 0.20 && at.z <= b.maxZ + 0.20);
      const oldest = (s) => firstRoom(s.room);
      const canHoldLight = () => inHotel() && !spectating() && !localHidden && !hideMotion && !travel && !player.emote.id && player.movement.state.proneBlend < 0.1 && snapshot?.phase !== 'failed';
      const carryingItem = () => canHoldLight() && Boolean(equipment.shown());
      const beamOn = () => canHoldLight() && equipment.beam(flashlightOn);
      
      const viewHeight=()=>player.avatar.height*(1-.70*player.movement.state.proneBlend)*(1-.36*sittingOnFloor());
      const orbitHead=new THREE.Vector3();
      let savedPeekLook=null;
      const closetViewActive=()=>Boolean(inHotel()&&localCloset&&(hideMotion?(hideMotion.entering?hideMotion.t>=.95:hideMotion.t<.30):localHidden));
      function restorePeekLook(){if(!savedPeekLook)return;player.view.setYaw(savedPeekLook.yaw);player.view.setPitch(savedPeekLook.pitch);savedPeekLook=null;}
      const closetCamera=()=>closetCameraMode(closetViewActive(),player.view.state.mode);
      hooks.guard('view:arms',()=>closetCamera()!=='peek');
      hooks.filter('view:override',(overridden)=>{
        if(player.view.isBodyFraming())return overridden;
        if(closetCamera()!=='peek')restorePeekLook();
        if(overridden||!inHotel()||player.photo.state.active&&!spectating())return overridden;
        if(spectating()){
          const target=spectatorTarget();
          if(target){
            const at=target.position,view=player.view;
            const height=target.avatarHeight*(1-.72*(target.prone??0));
            orbitHead.copy(at);orbitHead.y+=Math.max(.35,height*.88);
            const {yaw,pitch}=view.state;
            const photo=player.photo.state;
            if(photo.active){orbitHead.add(photo.shift);orbitHead.y+=photo.lift;}
            const bounds=roomAt(at)?.bounds;
            // Only first-person observation follows the target's heading.
            // Orbit views retain the observer's normal look input.
            const followHeading=!photo.active&&view.state.mode===1;
            if(followHeading){view.setYaw(target.heading);view.setPitch(0);}
            try {
              view.update({head:orbitHead,baseY:at.y+(photo.active?photo.lift:0),height,clamp:pos=>{
                if(bounds&&view.state.mode===2){
                  pos.x=THREE.MathUtils.clamp(pos.x,bounds.minX+.12,bounds.maxX-.12);
                  pos.z=THREE.MathUtils.clamp(pos.z,bounds.minZ+.12,bounds.maxZ-.12);
                }
                pos.y=THREE.MathUtils.clamp(pos.y,.15,2.66);
              }});
            } finally {if(followHeading){view.setYaw(yaw);view.setPitch(pitch);}}
          }
          return true;
        }
        if(closetCamera()==='peek'){
          if(!savedPeekLook){savedPeekLook={yaw:player.view.state.yaw,pitch:player.view.state.pitch};player.view.setYaw(localCloset.yaw);player.view.setPitch(0);}
          const p=closetPeekPose(localCloset,player.view.state.yaw,player.view.state.pitch);
          player.view.setYaw(p.yaw);player.view.setPitch(p.pitch);
          camera.position.set(p.x,p.y,p.z);camera.lookAt(p.x+p.dx,p.y+p.dy,p.z+p.dz);
          return true;
        }
        if(player.view.state.mode!==3)return overridden;
        const height=viewHeight();orbitHead.copy(actor.position);orbitHead.y+=height*.88;
        player.view.update({head:orbitHead,baseY:actor.position.y,height,clamp:pos=>{pos.y=Math.max(.18,pos.y);}});
        return true;
      });
      const fearPhase = () => ['waiting', 'warning', 'passing', 'rebound', 'opening', 'chase-intro', 'chase'].includes(perceivedPhase(snapshot)) || Boolean(travel || hideMotion || pending);
      function fearMotion() {
        if (!inHotel()||spectating()) return 0;
        const phase = perceivedPhase(snapshot);
        return phase === 'waiting' ? 0.35 : phase === 'warning' || phase === 'rebound' ? 0.75 : ['passing','chase-intro','chase','failed'].includes(phase) ? 1 : 0;
      }
      const gazeMotion=()=>{const fear=fearMotion();return fear>0?Math.min(1,.45+fear*.75):0;};
      hooks.filter('player:pose-context', (pose) => ({ ...mergeEquipmentPose(pose, canHoldLight() ? equipment.draw : 0), tremor: reducedMotion.matches ? 0 : fearMotion(), anxiousGaze: reducedMotion.matches ? gazeMotion() * .35 : gazeMotion() }));
      // AIの仲間の怖がる表情（自分の表情は animation.fear が同じ計算で付ける）
      const companionFace=createFearFace();
      hooks.filter('ai-companion:expression',(shown,action,{targets,dt})=>({...shown,...companionFace.update(targets,action.hotelFear??0,dt,{reduced:reducedMotion.matches})}));
      // 参加者のアバターにも、自分と同じ明かりを持つ手と震えを付ける
      hooks.filter('player:remote-pose-context', (pose, action) => ({ ...mergeEquipmentPose(pose, action.hotelLightDraw ?? Number(action.hotelLight === true)), tremor: reducedMotion.matches ? 0 : action.hotelFear || 0 }));
      function resumeCheckpoint(room, value, difficulty = difficultyOf(run?.state)) {
        if (!authority() || !run || run.state.room !== 1 || !inHotel()) return;
        const party = run.state.party.map(([id]) => id);
        run = createRun(value, party[0], room, run.state.attempt + 1, difficulty);
        for (const id of party.slice(1)) run.join(id);
        publish();
      }
      function history() {
        try { return loadResults(window.localStorage); } catch { return []; }
      }
      function openResult(result = completedResult, saved = resultSaved) {
        const current=result===completedResult&&inHotel()&&terminal(snapshot?.phase);
        if(current&&!resultReady(snapshot.phase,attackClock,reducedMotion.matches))return false;
        const actions=current?{checkpoint:checkpoint(snapshot.room,difficultyOf(snapshot)),retry:snapshot.phase==='failed'&&authority()?()=>restart():null,leave:()=>{context.dialog.closeDialog();leave();}}:null;
        if(!result&&!current)return false;
        const failed=result?result.outcome==='failed':snapshot.phase==='failed';
        const content=result?resultView(result,history(),t,saved,actions):unavailableResultView(t,failed,actions);
        return Boolean(context.dialog.openDialog('night-hotel-result',t(failed?'hotel.result.failed':'hotel.result.clear'),content));
      }
      resultButton.addEventListener('click', () => { if(openResult()) resultShown=true; });
      const receptionTerminal=createSurfaceView({camera,modal:context.app.modal,hooks,id:'hotel-monitor',label:t('hotel.terminal'),closeLabel:t('metaroom.dialog.close'),className:'hotel-monitor'});
      function openTerminal(tab='mode',record=null,focus=null) {
        if (!inHotel() || spectating() || localRoom?.number !== 1 || snapshot.room!==1) return;
        const tabs=[['mode','hotel.difficulty'],['slots','hotel.terminal.checkpoints'],['history','hotel.result.history']];
        if(!tabs.some(([key])=>key===tab))tab='mode';
        const difficulty=difficultyOf(snapshot);
        const body = document.createElement('div');
        body.className = 'night-hotel-terminal';
        const header=document.createElement('header');
        const crest=document.createElement('span');crest.className='hotel-terminal-crest';crest.setAttribute('aria-hidden','true');header.append(crest);body.append(header);
        const note=key=>{const p=document.createElement('p');p.textContent=t(key);return p;};
        const nav=document.createElement('nav');nav.className='hotel-terminal-nav';nav.setAttribute('role','tablist');nav.setAttribute('aria-label',t('hotel.terminal'));
        for(const [i,[key,label]] of tabs.entries()){
          const button=document.createElement('button');button.type='button';button.textContent=t(label);
          button.id='hotel-terminal-tab-'+key;button.setAttribute('role','tab');button.setAttribute('aria-controls','hotel-terminal-panel');
          button.setAttribute('aria-selected',String(tab===key));button.tabIndex=tab===key?0:-1;
          button.addEventListener('click',()=>openTerminal(key,null,'tab'));
          button.addEventListener('keydown',event=>{
            const next=event.key==='ArrowRight'?(i+1)%tabs.length:event.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;
            if(next<0)return;event.preventDefault();openTerminal(tabs[next][0],null,'tab');
          });
          nav.append(button);
        }
        header.append(nav);
        const panel=document.createElement('div');panel.className='hotel-terminal-panel';panel.id='hotel-terminal-panel';
        panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','hotel-terminal-tab-'+tab);panel.tabIndex=0;
        body.append(panel);
        if(tab==='mode'){
          const host=authority()&&run?.state.room===1;
          panel.append(note(host?'hotel.difficulty.lead':'hotel.difficulty.guest'),difficultyTable(difficulty,t,host?mode=>{if(!authority()||!run?.setDifficulty(mode))return;publish();openTerminal('mode',null,'panel');}:null));
        }else if(tab==='slots'){
          if(authority()&&run?.state.room===1){
            let saves={};
            try{saves=loadCheckpoints(window.localStorage,difficulty);}catch{/* Storage may be disabled. */}
            panel.append(note('hotel.terminal.slotsLead'));
            const slots=document.createElement('div');slots.className='hotel-terminal-slots';panel.append(slots);
            for(const number of checkpointsFor(difficulty)){
              const button=document.createElement('button');button.type='button';button.className='btn';
              const code=document.createElement('strong');code.textContent=doorNumber(number);
              const status=document.createElement('small');status.textContent=t(saves[number]===undefined?'hotel.saveLocked':'hotel.resume');button.append(code,status);
              button.disabled=saves[number]===undefined;
              button.addEventListener('click',()=>{receptionTerminal.close({instant:true});resumeCheckpoint(number,saves[number]);});slots.append(button);
            }
          }else{
            panel.append(note('hotel.terminal.hostOnly'));
          }
        }else{
          const rows=history();
          if(record){
            const back=document.createElement('button');back.type='button';back.className='btn hotel-terminal-back';back.textContent='‹ '+t('hotel.result.history');
            back.addEventListener('click',()=>openTerminal('history',null,'panel'));panel.append(back);
            const title=document.createElement('h3');title.textContent=t(record.outcome==='failed'?'hotel.result.failed':'hotel.result.clear');panel.append(title,resultView(record,rows,t,true));
          }else if(!rows.length){
            const empty=note('hotel.terminal.historyEmpty');empty.className='hotel-terminal-empty';panel.append(empty);
          }else panel.append(note('hotel.terminal.historyLead'),historyView(rows,t,result=>openTerminal('history',result,'panel')));
        }
        if(receptionTerminal.open({object:localRoom.group,center:[-2.15,1.54,-2.027],size:[.56,.35]},body)){
          if(focus==='tab')nav.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
          else if(focus==='panel')(panel.querySelector('button:not(:disabled)')??panel).focus({preventScroll:true});
        }
      }
      context.menu.add('tools', () => [{ label: t('hotel.exit'), icon: 'door-open', order: 35, visible: inHotel, run: () => leave() }]);
      // Volume and stereo position of a point in the hotel; reach is the distance at half volume.
      function hear(target, reach = 4) {
        const dx = target.x - actor.position.x;
        const dz = target.z - actor.position.z;
        const yaw = player.view.state.yaw;
        const dist = Math.hypot(dx, dz);
        const pan = THREE.MathUtils.clamp((-Math.cos(yaw) * dx + Math.sin(yaw) * dz) / Math.max(1, dist), -0.85, 0.85);
        return { gain: 1 / (1 + Math.pow(dist / reach, 1.6)), pan };
      }
      function playAt(name, target, gain = 0.7) {
        sound.play(name, gain, hear(target));
      }
      const knockRay = new THREE.Raycaster();
      const knockDoorPosition = new THREE.Vector3();
      let lastKnock = -Infinity;
      const remoteKnocks = new Map();
      function receiveKnock(data, id, relay = false) {
        if (!data || typeof data.area !== 'string' || !Number.isFinite(data.x) || !Number.isFinite(data.z)) return;
        const remote = simulationPeers().find(p => p.id === id);
        if (relay && (!remote || remote.action?.area !== data.area || distance(remote.position,data)>2.2)) return;
        const candidates = data.area === HOTEL_AREA ? rooms.flatMap(room => room ? [room.door, room.rear, ...(room.decoys ?? [room.decoy]), ...(room.sideDoors ?? [])] : []) : entrances.filter(entry=>entry.area===data.area).map(entry=>entry.gate);
        const target = candidates.filter(Boolean).map(door=>door.frame.getWorldPosition(new THREE.Vector3())).find(at=>distance(at,data)<1.1);
        if (!target) return;
        const now = performance.now();
        if (now-(remoteKnocks.get(id)??-Infinity)<200) return;
        remoteKnocks.set(id,now);
        if (portal.area()===data.area) playAt('distant-knock',target,.85);
        if (relay) send('knock-sound',{...data,from:id});
      }
      hooks.on('player:swing-click', event => {
        if (event.button !== 0 || event.pointerType === 'touch' || context.app.modal.isOpen() || context.app.menu.state.open || player.photo.state.active || travel || pending || (inHotel() && spectating())) return;
        const now = performance.now();
        if (now - lastKnock < 250) return;
        const canvas = context.renderer.domElement;
        const rect = canvas.getBoundingClientRect();
        const pointer = document.pointerLockElement === canvas ? new THREE.Vector2() : new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1, 1-(event.clientY-rect.top)/rect.height*2);
        const doors = inHotel() ? rooms.flatMap(room => room ? [room.door, room.rear, ...(room.decoys ?? [room.decoy]), ...(room.sideDoors ?? [])] : []) : entrances.filter(entry => entry.area === portal.area()).map(entry => entry.gate);
        // Avoid traversing the entire world for clicks with no nearby knockable door.
        const nearbyDoors = doors.filter(door => door && distance(actor.position, door.frame.getWorldPosition(knockDoorPosition)) <= 3.5);
        if (!nearbyDoors.length) return;
        const frames = new Set(nearbyDoors.map(door => door.frame));
        knockRay.setFromCamera(pointer, camera);
        // Bound the ray to the nearby door range; retain scene occlusion checks.
        knockRay.far = camera.position.distanceTo(actor.position) + 2.5;
        const hit = knockRay.intersectObject(scene, true).find(item => {
          for (let node = item.object; node; node = node.parent) {
            if (!node.visible || node === actor) return false;
          }
          const material = Array.isArray(item.object.material) ? item.object.material[item.face?.materialIndex ?? 0] : item.object.material;
          return material?.visible !== false && !(material?.transparent && material.opacity === 0);
        });
        if (!hit || distance(actor.position, hit.point) > 1.8) return;
        let node = hit.object;
        while (node && !frames.has(node)) node = node.parent;
        if (!node) return;
        lastKnock = now;
        playAt('distant-knock', hit.point, .85);
        const data = {area:portal.area(),x:hit.point.x,z:hit.point.z};
        if (mp.selfId()) send(authority()?'knock-sound':'knock-request',authority()?{...data,from:self()}:data);
      });
      const approachClear=(from,to)=>resolvedApproach(from,to,p=>{const probe=new THREE.Vector3(p.x,p.y,p.z);player.movement.resolveCollisions(probe,p.y);p.x=probe.x;p.z=probe.z;});
      function walkTo(target, dt, speed = 1.65) {
        const dx = target.x - actor.position.x;
        const dz = target.z - actor.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.015) return true;
        const step = Math.min(d, dt * speed);
        actor.position.x += dx * step / d;
        actor.position.z += dz * step / d;
        const yaw = Math.atan2(dx, dz);
        actor.rotation.y += Math.atan2(Math.sin(yaw - actor.rotation.y), Math.cos(yaw - actor.rotation.y)) * Math.min(1, dt * 12);
        if (player.firstPerson()) player.view.setYaw(actor.rotation.y);
        player.gait.advance(dt, speed);
        return d - step < 0.015;
      }
      function beginTravel(kind, door, target, finish) {
        const centre = door.frame.getWorldPosition(new THREE.Vector3());
        const normal=door.frame.localToWorld(new THREE.Vector3(0,0,1)).sub(centre).normalize();
        const side=Math.sign((actor.position.x-centre.x)*normal.x+(actor.position.z-centre.z)*normal.z)||1;
        const approach={x:centre.x+normal.x*side*.65,z:centre.z+normal.z*side*.65};
        if(!shortApproach(actor.position,approach)||!approachClear(actor.position,approach)){context.showToast(t('hotel.approachBlocked'));return;}
        travel = { kind, door, target, approach, finish, phase: 'approach', time: 0 };
      }
      function updateTravel(dt) {
        if (!travel) return;
        const current = travel;
        current.time += dt;
        if (current.kind === 'entry') buildEntrance();
        if (current.phase === 'approach') {
          if(!approachClear(actor.position,current.approach)){
            travel=null;context.showToast(t('hotel.approachBlocked'));return;
          }
          if (!walkTo(current.approach, dt)) return;
          current.phase = 'open';
          current.time = 0;
          animation.play(doorHandleAt(current.door,actor.position));
          playAt('door-open', current.approach, 0.85);
        }
        if (current.phase === 'open') {
          if (current.time < 0.6) return;
          current.phase = 'walk';
        }
        if (current.phase === 'walk' && walkTo(current.target, dt)) {
          travel = null;
          current.finish();
        }
      }
      // 入口のドアへ歩く間に、最初の部屋を少しずつ作っておく。入った瞬間に作ると描画が止まる。
      // 種を決めるのは進行役だけのため、ほかの参加者は入ってから作る
      let nextSeed = null;
      function planSession() {
        if (!authority() || (run && !terminal(run.state.phase))) return;
        nextSeed ??= seed();
        rebuild(nextSeed);
      }
      function buildEntrance() {
        if (snapshot || nextSeed === null || builtSeed !== nextSeed) return;
        const number = [1, 2].find((n) => !rooms[n - 1]);
        if (!number) return;
        preparing ??= { number, steps: prepareRoom(number) };
        advanceRoom(4);
      }
      function position(at, yaw = Math.PI) {
        actor.position.set(at.x, 0, at.z);
        player.sitting.reset();player.movement.resetPosture();stopEmote(player.emote);
        actor.rotation.y = yaw;
        player.view.setYaw(yaw);
        player.view.setPitch(0);
      }
      function releaseRooms() {
        cancelRoom();
        disposeHotel(rooms.filter(Boolean).map((room) => room.group),roomPalette);
        rooms=[];
        positions=[];
        builtSeed=null;
        collisionKey=areaKey='';
        collisionBoxes=[];
        areaRooms=[];
        othersClosets.clear();
      }
      function rebuild(value) {
        if (builtSeed === value && rooms.length) return;
        releaseRooms();
        positions = roomPositions(value);
        rooms = new Array(ROOM_COUNT);
        builtSeed = value;
        collisionKey = '';
        areaKey = '';
        battery = 100;
        flashlightOn = false;
        collected.clear();
      }
      // The hotel is built on entry, so the core gets a sample room to prepare shaders with
      // while the player is still elsewhere (area.preview, see world/area-warmup.js).
      let warmMaterials = [];
      async function previewRoom() {
        const steps = prepareHotelRoom(roomPalette, 2, planRoom(1, 2), roomPositions(1)[1]);
        let sample = null;
        while (!sample) {
          runFor(steps, 4, (room) => { sample = room; });
          await new Promise((resolve) => setTimeout(resolve, 16));
        }
        // Loaded models also use double-sided materials, with and without a texture.
        // Disposing a program's last material deletes the program, so these two are kept.
        if (!warmMaterials.length) warmMaterials = [roomPalette.wood, roomPalette.trim].map((material) => Object.assign(material.clone(), { side: THREE.DoubleSide }));
        sample.group.add(...warmMaterials.map((material) => new THREE.Mesh(new THREE.PlaneGeometry(.1, .1), material)));
        sample.group.visible = false;
        scene.add(sample.group);
        // Models already loaded are mounted in the following microtasks.
        await new Promise((resolve) => setTimeout(resolve, 50));
        await ui.drawItems();
        return {
          group: sample.group,
          // Run draw with the hotel's lights and fog, then restore the current area.
          show(draw) {
            const shown = [glowLight, flashlight, ...remoteBeams.lights].map((light) => [light, light.visible]);
            const { fog: currentFog } = scene;
            try {
              sample.group.visible = true;
              for (const [light] of shown) light.visible = true;
              hotelLights.show();
              scene.fog = fog;
              draw();
            } finally {
              for (const [light, on] of shown) light.visible = on;
              hotelLights.hide();
              sample.group.visible = false;
              scene.fog = currentFog;
            }
          },
          dispose() {
            for (const mesh of sample.group.children.filter((child) => warmMaterials.includes(child.material))) {
              mesh.removeFromParent();
              mesh.geometry.dispose();
            }
            disposeHotel([sample.group], roomPalette);
          }
        };
      }
      // Rooms leave the scene graph while hidden; their matrices need no updates.
      function showRoom(room, on) {
        room.group.visible = on;
        if (on && !room.group.parent) scene.add(room.group);
        else if (!on && room.group.parent) room.group.removeFromParent();
      }
      // Prepare the next rooms in slices of a few milliseconds, then release one passed room at a time.
      function maintainRooms(s) {
        const first = oldest(s);
        const last = Math.min(ROOM_COUNT, s.room + 2);
        if(preparing&&(preparing.number<=s.room||preparing.number>last))cancelRoom();
        if(localRoom.number>=first&&!travel)for (let n = 1; n <= ROOM_COUNT; n++) {
          if ((n < first || n > last) && rooms[n - 1]) {
            disposeHotel([rooms[n - 1].group], roomPalette);
            rooms[n - 1] = undefined;
            return;
          }
        }
        for (let n = s.room + 1; n <= last; n++) if (!rooms[n - 1]) {
          preparing ??= { number: n, steps: prepareRoom(n) };
          advanceRoom(3);
          return;
        }
      }
      function ensureRoom(number) {
        if (number < 1 || number > ROOM_COUNT || rooms[number - 1]) return;
        // Required now: finish that build, or construct it detached in one go.
        if (preparing?.number === number) { advanceRoom(Infinity); return; }
        runFor(prepareRoom(number),Infinity,room=>{rooms[number-1]=room;});
      }
      function prepareRoom(number) {
        return prepareHotelRoom(roomPalette,number,planRoom(builtSeed,number),positions[number-1]);
      }
      function advanceRoom(budget) {
        const { number, steps } = preparing;
        runFor(steps, budget, (room) => {
          preparing = null;
          rooms[number - 1] = room;
        });
      }
      function cancelRoom() {
        if (!preparing) return;
        const { steps } = preparing;
        preparing = null;
        steps.return();
      }
      // One contiguous walkable area, with logical rooms selected by the actual position.
      // Every threshold owns a solid wall except the door opening.
      const HOTEL_AREA = 'night-hotel';
      function activeRooms() {
        if (!snapshot||builtSeed!==snapshot.seed) return [];
        const key = `${builtSeed}:${snapshot.start}:${snapshot.room}`;
        if (key !== areaKey) {
          areaKey = key;
          areaRooms = rooms.slice(oldest(snapshot) - 1, snapshot.room);
        }
        return areaRooms;
      }
      context.register('area', HOTEL_AREA, {
        preview: previewRoom,
        get bounds() {
          const active = activeRooms();
          if (!active.length) return undefined;
          return { minX: Math.min(...active.map(r => r.bounds.minX)), maxX: Math.max(...active.map(r => r.bounds.maxX)),
            minZ: Math.min(...active.map(r=>r.bounds.minZ)), maxZ: Math.max(...active.map(r=>r.bounds.maxZ)) };
        },
        supports: () => activeRooms().flatMap(room => room.supports),
        colliders: () => {
          const crouched=!player.movement.jump.active&&(player.movement.state.deepCrouchBlend>.75||player.movement.state.proneBlend>.90);
          const key = `${builtSeed}:${snapshot?.start}:${snapshot?.room}:${snapshot?.d}:${snapshot?.backOpen}:${localCloset?.index ?? -1}:${localRoom?.number}:${localHidden}:${hideMotion?.kind ?? 0}:${crouched}`;
          if (collisionKey === key) return collisionBoxes;
          const boxes = [];
          for (const room of activeRooms()) {
            boxes.push(...room.colliders.filter(c=>!c.crouchPass||!crouched));
            for (const door of room.sideDoors) if (!sideOpen(snapshot, room.number, door.index)) boxes.push(door.collider);
            const hiding = room === localRoom && (localHidden || hideMotion);
            for (const closet of room.closets) if (!(hiding && closet === localCloset)) boxes.push(closet.collider);
            if (room.bedCollider) boxes.push(room.bedCollider);
            if(room.turnCollider&&!passageIsOpen(snapshot,room.number))boxes.push(room.turnCollider);
            boxes.push(...perimeter(room.layout,{rearOpen:room.number>oldest(snapshot)&&passageIsOpen(snapshot,room.number-1),exitOpen:room.number<snapshot.room&&passageIsOpen(snapshot,room.number)}));

          }
          collisionKey = key;
          collisionBoxes = boxes;
          return collisionBoxes;
        }
      });
      function roomAt(at) {
        return activeRooms().find(room=>contains(room.bounds,at))??activeRooms().find(room=>contains(room.bounds,at,.12))??null;
      }
      function roomAtProgress(z){
        return activeRooms().find(room=>z>=room.layout.centre-room.layout.depth/2&&z<=room.layout.centre+room.layout.depth/2)??null;
      }
      const roomProgress=at=>{const room=roomAt(at);return room?progressZ(room.layout,at):null;};
      const spawnYaw=room=>Math.PI+(room.layout.quarter??0)*Math.PI/2;
      hooks.filter('area:visible', (visible, id) => visible || (id === HOTEL_AREA && inHotel()));
      // Start a little further in than the threshold, as far as the aisle is clear,
      // so the camera has room between the avatar and the closed door.
      function startSpot(room) {
        const yaw = spawnYaw(room), margin = 0.3;
        let spot = room.spawn;
        for (let step = 0.1; step <= 0.91; step += 0.1) {
          const at = { x: room.spawn.x + Math.sin(yaw) * step, z: room.spawn.z + Math.cos(yaw) * step };
          if (room.colliders.some((b) => at.x > b.minX - margin && at.x < b.maxX + margin && at.z > b.minZ - margin && at.z < b.maxZ + margin)) break;
          spot = at;
        }
        return spot;
      }
      function beginView() {
        if (savedView) return;
        savedView = true;
        context.frame.hideTopBar();
        savedBackground = scene.background;
        savedFog = scene.fog;
        if (player.photo.state.active) player.photo.toggle();
        for (const [lamp] of hemispheres) lamp.intensity = 0.32;
        for (const [lamp] of ceilingLights) lamp.userData.shadowIntensity = 0;
        scene.background = background;
        scene.fog = fog;
        hud.hidden = false;
        remoteBeams.show();
        touchUi.enter();
      }
      function restoreView() {
        receptionTerminal.close({instant:true});
        restorePeekLook();
        if (savedView) {
          for (const [lamp, intensity] of hemispheres) lamp.intensity = intensity;
          for (const [lamp, intensity] of ceilingLights) lamp.userData.shadowIntensity = intensity;
          scene.background = savedBackground;
          scene.fog = savedFog;
          savedView = false;
        }
        if(context.dialog.isDialogOpen('night-hotel-result'))context.dialog.closeDialog();
        completedResult=null; resultShown=false; resultSaved=false; resultButton.hidden=true; retry.hidden=true; attackClock=0;
        flashlight.visible = false;
        flashlightOn = false;
        selected=-1;selectedCode='';equipment.reset();lastBag='';lighterFuel=100;
        lighter.visible=pick.visible=heldKey.visible=false;lighterLight.intensity=0;
        searchClock = 0;
        searchRoom = '';
        heldLight.hide();
        for (const item of remoteLights.values()) item.hide();
        remoteBeams.hide();
        hotelLights.hide();
        updateCutaway(rooms,camera.position,actor.position,viewHeight(),false);
        for (const room of rooms.filter(Boolean)) showRoom(room, false);
        animation.fear(false);
        hideMotion = null;
        pending = null;
        bedAssist = null;
        deskAssist = null;
        travel = null;
        localRoom = null;
        localHidden = false;
        localCloset = null;
        glowTime = 0;
        glowLight.intensity = 0;
        glowLight.visible = false;
        sound.stop();
        motionSamples.clear();
        hud.hidden = true;
        ui.instruction('');
        ui.failure(null);
        document.body.classList.remove('night-hotel-spectating');
        touchUi.leave();
      }
      function returnLobby() {
        hostWatch.reset();
        if (localRoom) {
          sound.play('door-close', 0.55);
          portal.setArea(origin.area);
          position(origin.returnPosition, 0);
        }
        restoreView();
        releaseRooms();
        lastAttempt=-1;
      }
      function apply(s) {
        const prior = snapshot;
        snapshot = s;
        const member = s?.party.find(([id]) => id === self());
        if (!requested || !member) {
          if (requested && travel?.kind === 'join-wait' && !member) return;
          returnLobby();
          return;
        }
        const fresh = builtSeed !== s.seed || lastAttempt !== s.attempt;
        // 入る前に作り始めた部屋は、続きから仕上げる
        const started = builtSeed === s.seed && !prior;
        rebuild(s.seed);
        if(fresh&&!started)cancelRoom();
        for (let n = oldest(s); n <= Math.min(ROOM_COUNT, s.room + 1); n++) ensureRoom(n);
        if (fresh) {
          lastAttempt = s.attempt;
          restorePeekLook();
          savedMark='';
          if(context.dialog.isDialogOpen('night-hotel-result'))context.dialog.closeDialog();
          completedResult=null; resultShown=false; resultSaved=false; resultButton.hidden=true; retry.hidden=true; attackClock=0;
          ui.failure(null);
          motionSamples.clear();
          collected.clear();
          glowCollected.clear();
          glowTime = 0;
          localCloset = null;
          battery = 100;
          flashlightOn = false;
          selected=-1;selectedCode='';equipment.reset();lastBag='';lighterFuel=100;
          searchClock = 0;
          searchRoom = '';
          hideMotion = null;
          pending = null;
          bedAssist = null;
        deskAssist = null;
          for (const candidate of rooms.filter(Boolean)) {
            candidate.door.pivot.rotation.y = passageIsOpen(s, candidate.number) ? Math.PI / 2 : 0;
            candidate.rear.pivot.rotation.y = 0;
            for (const closet of candidate.closets) for (const { hinge } of closet.shutters) hinge.rotation.y = 0;
            for (const side of candidate.sideDoors) side.pivot.rotation.y = sideOpen(s, candidate.number, side.index) ? Math.PI / 2 : 0;
            if(candidate.chest)candidate.chest.lid.rotation.x=chestOpen(s,candidate.number)?-1.8:0;
          }
        }
        beginView();
        const frontier = rooms[s.room - 1];
        if(prior&&prior.seed===s.seed&&prior.attempt===s.attempt&&prior.backOpen!==true&&s.backOpen===true)playAt('door-open',rooms[s.start-2]?.exit??frontier.entrance,.8);
        if(prior&&prior.seed===s.seed&&prior.attempt===s.attempt&&prior.phase==='chase'&&s.room===prior.room+1)playAt('door-open',rooms[prior.room-1].exit,.9);
        const room = !localRoom || fresh ? frontier : roomAt(actor.position)??localRoom??rooms[snapshot.room-1];
        if (!localRoom || fresh || portal.area() !== HOTEL_AREA) {
          localRoom = room;
          localHidden = false;
          portal.setArea(HOTEL_AREA);
          if (travel?.kind === 'join-wait' && room.number===1) {
            position(localToWorld(room.layout,{x:room.layout.entryX,z:room.layout.depth/2-.15}),spawnYaw(room));
            // Walk clear of the door so the camera has room behind the avatar once it closes.
            const target = localToWorld(room.layout, { x: room.layout.entryX, z: room.layout.depth / 2 - 2.1 });
            travel = { kind: 'arrive', door: room.rear, target, finish: () => playAt('door-close', room.entrance, 0.65), phase: 'walk', time: 0 };
            if (room.number === oldest(s)) room.rear.pivot.rotation.y = Math.PI / 2;
          } else {travel=null;position(startSpot(room),spawnYaw(room));}
          lastPhase = '';
          lastMasks = new Map();
          lastSideMasks = new Map();
          lastKey = false;
          clock = 0;
        }
        if (!roomAt(actor.position)) {
          localRoom = activeRooms()[0];
          position(localRoom.spawn,spawnYaw(localRoom));
        } else if (!localHidden && !hideMotion) localRoom = roomAt(actor.position)??localRoom??rooms[snapshot.room-1];
        if(s.room!==1||fresh||terminal(s.phase))receptionTerminal.close({instant:true});
        const wasDown=!fresh&&isEliminated(prior,self()),down=isEliminated(s,self());
        document.body.classList.toggle('night-hotel-spectating',down&&!terminal(s.phase));
        if(down&&!wasDown&&!terminal(s.phase)){
          player.view.setMode(1);
          travel=pending=hideMotion=bedAssist=deskAssist=null;localHidden=false;localCloset=null;restorePeekLook();
          flashlightOn=false;selected=-1;selectedCode='';equipment.reset();glowTime=0;stopEmote(player.emote);
          context.showToast(t('hotel.eliminated'));
        }
        if(wasDown&&!down){
          travel=pending=hideMotion=null;localHidden=false;localCloset=null;localRoom=frontier;position(startSpot(frontier),spawnYaw(frontier));battery=Math.max(battery,40);context.showToast(t('hotel.revived'));
        }
        if (fresh) othersClosets.clear();
        else if (prior) for (const code of othersClosetMoves(prior.party, s.party, self())) {
          const closet = rooms[closetRoom(code) - 1]?.closets[closetIndex(code)];
          if (!closet) continue;
          othersClosets.set(closet, 0.95);
          playAt('closet-open', closet.target, 0.75);
        }
        const closetHidden = isClosetHidden(member[1]);
        if (localHidden !== closetHidden) {
          const kind = true;
          localHidden = closetHidden;
          if (closetHidden) {
            localRoom = rooms[closetRoom(member[1]) - 1];
            localCloset = localRoom.closets[closetIndex(member[1])];
          }
          if (localCloset) {
            hideMotion = { kind, entering: Boolean(localHidden), room: localRoom, closet: localCloset, t: 0, from: actor.position.clone() };
            animation.play(localCloset.shutters[0].handle);
            playAt('closet-open', localCloset.target, 0.75);
          }
          if (kind === true && player.movement.isProne()) player.movement.leaveProne();
        }
        // Opening is sounded once at the phase transition, not again on entering the next room.
        for (const candidate of activeRooms()) {
          const n = candidate.number;
          const mask = openedDrawers(s, n);
          const previous = lastMasks.get(n);
          if (previous !== undefined && previous !== mask && distance(actor.position, candidate.drawerTarget) < 13) {
            playAt((mask & ~previous) ? 'drawer-open' : 'drawer-close', candidate.drawerTarget, 0.85);
          }
          lastMasks.set(n, mask);
          if(prior && !fresh && prior.seed===s.seed && prior.attempt===s.attempt){
            if(!hasRoomBit(prior.broken,n)&&hasRoomBit(s.broken,n)&&distance(actor.position,candidate.centre)<14)playAt('breaker',candidate.centre,.65);
            if(candidate.chest&&!chestOpen(prior,n)&&chestOpen(s,n))playAt('chest-open',candidate.lootTarget,.72);
            if(candidate.powerPanel&&roomUnpowered(prior,candidate.plan,n)&&!roomUnpowered(s,candidate.plan,n))playAt('breaker',candidate.powerPanel.target,.9);
            for(const circuit of candidate.circuits)if(!circuitOn(prior,circuit.index,n)&&circuitOn(s,circuit.index,n))playAt('breaker',circuit.target,1);
          }
          if (candidate.sideDoors.length) {
            const now = sideState(s, n);
            const before = lastSideMasks.get(n);
            if (before !== undefined) {
              for (const door of candidate.sideDoors) if ((now ^ before) & (1 << door.index)) playAt(now & (1 << door.index) ? 'door-open' : 'door-close', door.target, 0.7);
              if ((now & 64) && !(before & 64)) playAt('key', candidate.sideKeyTarget, 0.8);
            }
            lastSideMasks.set(n, now);
          }
        }
        if (!lastKey && s.key && s.keyMethod!=='pick') playAt('key', frontier.keyTarget, 0.8);
        lastKey = s.key;
        const attemptKey = `${s.seed}:${s.attempt}`;
        if (companion && s.party.some(([id]) => id === companion.id)) aidedRun = attemptKey;
        if (terminal(s.phase) && !completedResult) {
          completedResult=createResult(s,crypto.randomUUID?.() ?? String(Date.now())+'-'+seed(),Date.now(),{ai:aidedRun===attemptKey});
          if(completedResult){
            try {resultSaved=storeResult(window.localStorage,completedResult);} catch {resultSaved=false;}
            resultButton.hidden=!resultReady(s.phase,attackClock,reducedMotion.matches);
          }
        }
        if (lastPhase !== s.phase) {
          lastPhase = s.phase;
          attackClock = 0;
          animation.fear(['waiting', 'warning', 'passing', 'rebound', 'failed','chase-intro','chase'].includes(perceivedPhase(s)), s.phase === 'waiting' ? 0.35 : perceivedPhase(s) === 'rebound' ? 0.65 : s.phase === 'warning' ? 0.8 : 1,s.phase);
          // Checkpoints are saved when physically reached, not when the preceding door opens.
          if (s.phase === 'chase-intro') {
            const source=chaseSource(positions,chaseIntroProgress(positions));
            if(source)playAt('chaser-rise',source,.85);else sound.play('chaser-rise',.85);
          }
          if (perceivedPhase(s) === 'waiting') sound.play('presence', 0.55);
          if (s.phase === 'warning') playAt(threatWarningSound(frontier.plan.threat),frontier.entrance,.72);
          if (perceivedPhase(s) === 'rebound') sound.play('presence', 0.4);
          if (s.phase === 'failed') {
            pending=null;travel=null;bedAssist=null;deskAssist=null;hideMotion=null;
            stopEmote(player.emote);
            sound.play('fail', 0.8);
          }
          if (s.phase === 'complete') sound.play('success', 0.6);
          if (s.phase === 'opening') playAt('door-open', frontier.exit, 0.95);
        }
      }
      function publish() {
        if (!run) {
          send('state', { seq: ++serial, s: null });
          return;
        }
        const s = run.snapshot();
        apply(s);
        send('state', { seq: ++serial, s });
        networkClock = 0;
      }
      function startSession() {
        hostWatch.reset();
        if (portal.isUsing() || actor.position.y !== 0 || player.sitState.active || player.movement.isProne()) return;
        requested = true;
        if (authority()) {
          if (!run || terminal(run.state.phase)) { run = createRun(nextSeed ?? seed(), self()); nextSeed = null; }
          else run.join(self());
          publish();
        } else if (mp.isConnected()) {
          send('join', {});
          context.showToast(t('hotel.joining'));
        } else {
          requested = false;
          travel = null;
          position(origin.returnPosition, 0);
          context.showToast(t('hotel.connection'));
        }
      }
      function begin(entry = entrances[0]) {
        if (travel || pending || portal.isUsing() || actor.position.y !== 0 || player.sitState.active || player.movement.isProne()) return;
        selectOrigin(entry);
        beginTravel('entry', gate, { x: origin.entrance.x, z: origin.entrance.z - 0.45 }, () => {
          travel = { kind: 'join-wait', door: gate, phase: 'wait', time: 0 };
          startSession();
        });
        if (travel) planSession();
      }
      function leave() {
        if (!requested && !localRoom) return;
        requested = false;
        if (authority()) {
          run = null;
          publish();
        } else send('leave', {});
        snapshot = null;
        returnLobby();
      }
      function restart() {
        if (!snapshot || snapshot.phase!=='failed' || !authority() || !resultReady(snapshot.phase,attackClock,reducedMotion.matches)) return;
        if(context.dialog.isDialogOpen('night-hotel-result'))context.dialog.closeDialog();
        if (authority() && run) {
          const party = run.state.party.map(([id]) => id);
          const current = run.state;
          run = createRun(current.seed, party[0], checkpoint(current.room,difficultyOf(current)), current.attempt + 1,difficultyOf(current));
          for (const id of party.slice(1)) run.join(id);
          publish();
        }
      }
      function targetFor(room, kind, index) {
        if (kind === 'wrong-door') return (room.decoys??[room.decoy])[index]?.target;
        if (kind === 'door') return room.exit;
        if(kind==='reopen')return room.number===snapshot.start?room.entrance:room.exit;
        if (kind === 'restore-power') return room.powerPanel?.target;
        if (kind === 'circuit') return room.circuits[index]?.target;
        if (kind === 'hide') return room.closets[index ?? 0]?.target;
        if (kind === 'hide-bed') return room.bedCollider ? room.bedTarget : null;
        if (kind === 'unhide') return index === 2 ? room.bedPosition : isClosetHidden(index) && closetRoom(index) === room.number ? room.closets[closetIndex(index)]?.position : null;
        if (kind === 'lockpick' || kind === 'lighter' || kind==='chest') return room.lootTarget;
        if (kind === 'pick-lock') return room.exit;
        if (kind === 'drawer' || kind === 'drawer-close') return room.drawers[index]?.target;
        if (kind === 'key') return room.keyTarget;
        if (kind === 'side-key') return room.sideKeyTarget;
        if (['side-open', 'side-close', 'side-pick'].includes(kind)) return room.sideDoors[index]?.target;
        return null;
      }
      function closetNotice(forced) {
        sound.play('closet-pressure', forced ? 0.6 : 0.42);
        context.showToast(t(forced?'hotel.closetEjected':'hotel.closetPressure'));
      }
      function interactionBoxes(room,state){
        const boxes=[...room.colliders,...room.closets.map(c=>c.collider)];
        if(room.bedCollider)boxes.push(room.bedCollider);
        for(const door of room.sideDoors)if(!sideOpen(state,room.number,door.index))boxes.push(door.collider);
        if(room.turnCollider&&!passageIsOpen(state,room.number))boxes.push(room.turnCollider);
        boxes.push(...perimeter(room.layout,{rearOpen:room.number>oldest(state)&&passageIsOpen(state,room.number-1),exitOpen:room.number<state.room&&passageIsOpen(state,room.number)}));
        return boxes;
      }
      function closetApproachClear(room,closet,at,state,radius=.25){
        return Boolean(closet&&at&&clearApproach(at,closet.target,interactionBoxes(room,state),radius));
      }
      function pickupReachable(room,at,target,state){
        if(!room||!at||!target)return false;
        // The interaction point may touch the furniture supporting the item.
        // Test the line up to that point without expanding the furniture footprint.
        const boxes=interactionBoxes(room,state);
        return clearApproach(at,target,boxes,0);
      }
      const sprungDrawers = new Set();
      function spiderTrap(data) {
        const room = rooms[data.room - 1];
        const source = data.door ? (room?.decoys ?? [room?.decoy])[data.index] : room?.drawers[data.index];
        const target = source?.target;
        if (!target) return;
        const spider = new THREE.Group();
        const shell = new THREE.MeshStandardMaterial({color:0x30221c,roughness:.86});
        const joints = new THREE.MeshStandardMaterial({color:0x181412,roughness:.95});
        const eyes = new THREE.MeshStandardMaterial({color:0x080808,roughness:.18});
        const geometry = new THREE.SphereGeometry(1, 12, 8);
        const segment = new THREE.CylinderGeometry(.65,1,1,7);
        const part = (parent,mat,x,y,z,sx,sy,sz) => {
          const mesh = new THREE.Mesh(geometry,mat);
          mesh.position.set(x,y,z); mesh.scale.set(sx,sy,sz); parent.add(mesh); return mesh;
        };
        part(spider,shell,0,.07,-.075,.105,.085,.135);
        part(spider,joints,0,.055,.075,.075,.055,.085);
        for(const side of [-1,1]) for(let i=0;i<4;i++)
          part(spider,eyes,side*(.016+i*.012),.09-i*.004,.145-i*.009,.009,.009,.009);
        const legs=[];
        const link=(parent,radius)=>{
          const mesh=new THREE.Mesh(segment,joints);parent.add(mesh);mesh.userData.radius=radius;return mesh;
        };
        const poseLink=(mesh,a,b)=>{
          const delta=new THREE.Vector3().subVectors(b,a);
          mesh.position.copy(a).addScaledVector(delta,.5);
          mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.clone().normalize());
          mesh.scale.set(mesh.userData.radius,delta.length(),mesh.userData.radius);
        };
        for(const side of [-1,1]) for(let i=0;i<4;i++){
          legs.push({side,i,upper:link(spider,.015),lower:link(spider,.011)});
        }
        const origin = data.door ? new THREE.Vector3(target.x, .85, target.z) : source.mesh.getWorldPosition(new THREE.Vector3());
        const direction = new THREE.Vector3(target.x-origin.x,0,target.z-origin.z);
        if(direction.lengthSq()<.001)direction.set(1,0,0);
        direction.normalize();
        spider.rotation.y=Math.atan2(direction.x,direction.z);
        scene.add(spider);
        const start=performance.now();
        const animate=()=>{
          const t=(performance.now()-start)/1000;
          if(t>=1.65){scene.remove(spider);geometry.dispose();segment.dispose();shell.dispose();joints.dispose();eyes.dispose();return;}
          const leap=Math.min(1,Math.max(0,(t-.12)/.42));
          const scurry=Math.max(0,t-.54);
          const travel=.72*leap+scurry*1.8;
          spider.position.copy(origin).addScaledVector(direction,travel);
          spider.position.y=origin.y*(1-leap)+.045*leap+Math.sin(Math.PI*leap)*.55;
          spider.position.x+=Math.cos(spider.rotation.y)*Math.sin(scurry*11)*.13;
          spider.position.z-=Math.sin(spider.rotation.y)*Math.sin(scurry*11)*.13;
          spider.rotation.x=Math.sin(Math.PI*leap)*-.35;
          for(const {side,i,upper,lower} of legs){
            const z=.105-i*.065;
            const gait=Math.sin(t*38+(i%2)*Math.PI+(side===1?Math.PI:0));
            const lift=Math.max(0,gait)*.055;
            const a=new THREE.Vector3(side*.055,.065,z);
            const b=new THREE.Vector3(side*(.17+.035*leap),.14+lift,z+(1.5-i)*.045);
            const foot=new THREE.Vector3(side*(.26+.035*leap),lift,z+(1.5-i)*.09+gait*.045);
            poseLink(upper,a,b);poseLink(lower,b,foot);
          }
          requestAnimationFrame(animate);
        };
        animate();
        playAt('distant-creak-2',target,.85);
        if(data.to===self()) stamina.fright();
      }
      function hostAct(id, data) {
        if (!run || isEliminated(run.state,id) || !data || data.kind === 'hide-bed' || data.seed !== run.state.seed || data.attempt !== run.state.attempt || !Number.isInteger(data.room) || data.room < oldest(run.state) || data.room > run.state.room) return;
        if (data.kind==='discard-lighter') { if(run.act(id,data.kind))publish();return; }
        if (data.room !== run.state.room && !['reopen', 'hide', 'hide-bed', 'unhide', 'drawer', 'drawer-close', 'lockpick', 'lighter', 'chest', 'restore-power', 'side-key', 'side-open', 'side-close', 'side-pick'].includes(data.kind)) return;
        const room = rooms[data.room - 1];
        if (data.kind === 'unhide' && run.state.party.find(([member]) => member === id)?.[1] !== data.index) return;
        const target = targetFor(room, data.kind, data.index);
        const remote = simulationPeers().find((p) => p.id === id);
        const at = id === self() ? actor.position : remote?.action?.area === HOTEL_AREA ? remote.position : null;
        if (!target || !at || distance(at, target) > (id === self() ? 1.6 : 2.15)) return;
        if(['key','side-key','lockpick','lighter','wrong-door','circuit'].includes(data.kind)&&!pickupReachable(room,at,target,run.state))return;
        if(data.kind==='hide'&&(!shortApproach(at,target,id===self()? .85 : 1.15)||!closetApproachClear(room,room.closets[data.index??0],at,run.state,id===self() ? .25 : .20)))return;
        if (data.kind === 'side-close') {
          const door = room.sideDoors[data.index];
          // The transformed collider follows the actual door orientation even
          // after a quarter turn. Eliminated spectators cannot hold doors open.
          const inThreshold = pos => contains(door.collider,pos,.34);
          if ((!isEliminated(run.state,self())&&inThreshold(actor.position)) || simulationPeers().some(p => p.action?.area === HOTEL_AREA && !isEliminated(run.state,p.id) && inThreshold(p.position))) return;
        }
        const outcome = run.act(id, data.kind, data.index, data.room);
        if (!outcome) return false;
        publish();
        if (data.kind === 'wrong-door' && outcome === 'fright') {
          const event = {to:id,room:data.room,index:data.index,seed:run.state.seed,attempt:run.state.attempt,door:true};
          spiderTrap(event); send('spider-trap',event);
          return 'fright';
        }
        if (data.kind === 'drawer' && difficultyOf(run.state) === 'hard') {
          const key = [run.state.seed,run.state.attempt,data.room,data.index].join(':');
          if (!sprungDrawers.has(key)) {
            sprungDrawers.add(key);
            if (Math.random() < .07) {
              const event = {to:id,room:data.room,index:data.index,seed:run.state.seed,attempt:run.state.attempt};
              spiderTrap(event); send('spider-trap',event);
              if (id === companion?.id) return 'fright';
            }
          }
        }
        return true;
      }
      function gesture(node,mode,run,prop=''){
        if(!node||player.sitState.active||player.movement.isProne())return false;
        const at=node.getWorldPosition(new THREE.Vector3());
        if(Math.hypot(at.x-actor.position.x,at.z-actor.position.z)>1.7)return false;
        const delay=motionDelay(mode);
        const seed=snapshot.seed,attempt=snapshot.attempt,room=localRoom;
        animation.play(node,mode,prop);
        pending={kind:mode,time:delay,total:delay,prop,target:node,run:()=>{
          if(inHotel()&&snapshot?.seed===seed&&snapshot.attempt===attempt&&localRoom===room&&!terminal(snapshot.phase))run();
        }};
        return true;
      }
      function localPickup(node,run){
        if(!gesture(node,'pickup',run))run();
      }
      function wrongDoor(room,index=0){
        const decoy=(room.decoys??[room.decoy])[index];if(!decoy||pending||!inHotel())return;
        const fail=()=>{if(distance(actor.position,decoy.target)>1.45||!pickupReachable(room,actor.position,decoy.target,snapshot))return;decoy.rattle=.55;playAt('door-locked',decoy.target,.9);const hard=difficultyOf(snapshot)==='hard'&&!isChasePhase(snapshot.phase);context.showToast(t(hard?'hotel.wrongDoorHard':'hotel.wrongDoor'));if(hard){
          const data={kind:'wrong-door',index,seed:snapshot.seed,attempt:snapshot.attempt,room:room.number};if(authority())hostAct(self(),data);else send('act',data);
        }};
        if(!gesture(doorHandleAt(decoy,actor.position),'reach',fail))fail();
      }
      // What a hand reaches for when performing an action, and the tool it holds.
      function motionFor(room,kind,index,at,state){
        const pickup={key:room.key,'side-key':room.sideKey,lockpick:room.loot,lighter:room.loot}[kind];
        const sideDoor=room.sideDoors[index];
        const useKey=kind==='door'&&Boolean(room.plan.keyPlace)&&state.key&&state.keyMethod!=='pick'||
          kind==='side-open'&&index===room.plan.sideLocked&&sideKeyTaken(state,room.number)&&!sideUnlocked(state,room.number);
        const usePick=kind==='pick-lock'||kind==='side-pick';
        const lock=useKey||usePick;
        const handle = kind === 'door' || kind === 'pick-lock' ? doorHandleAt(room.door,at,lock) : kind.startsWith('drawer') ? room.drawers[index]?.handle : kind==='chest'?room.chest?.handle: kind==='restore-power'?room.powerPanel?.handle: kind==='circuit'?room.circuits[index]?.handle: ['side-open', 'side-close', 'side-pick'].includes(kind) ? doorHandleAt(sideDoor,at,lock) : null;
        return {pickup,handle,lock,tool:useKey?'K':usePick?'P':''};
      }
      function act(kind, index) {
        if (!snapshot || !inHotel() || spectating() || pending || hideMotion) return;
        if (['hide', 'hide-bed'].includes(kind) && (actor.position.y !== 0 || player.sitState.active)) return;
        const room = localRoom;
        if(kind==='hide'&&(!room.closets[index??0]||!shortApproach(actor.position,room.closets[index??0].target)||!closetApproachClear(room,room.closets[index??0],actor.position,snapshot))){
          context.showToast(t('hotel.approachBlocked'));return;
        }
        if(['key','side-key','lockpick','lighter'].includes(kind)&&!pickupReachable(room,actor.position,targetFor(room,kind,index),snapshot)){
          context.showToast(t('hotel.approachBlocked'));return;
        }
        const data = { kind, index, seed: snapshot.seed, attempt:snapshot.attempt, room: room.number };
        const sendAct = () => {
          if (authority()) hostAct(self(), data);
          else send('act', data);
        };
        if(kind==='reopen'){
          const door=rooms[snapshot.start-2]?.door;
          if(door&&gesture(doorHandleAt(door,actor.position),'reach',sendAct))return;
          sendAct();return;
        }
        const {pickup,handle,lock,tool}=motionFor(room,kind,index,actor.position,snapshot);
        if(pickup&&gesture(pickup,'pickup',sendAct))return;
        if(handle&&gesture(handle,lock?'unlock':'reach',()=>{if(lock)playAt(tool==='P'?'lockpick':'unlock',targetFor(room,kind,index),.9);sendAct();},tool))return;
        sendAct();
      }
      // The AI companion is a party member whose body is listed like a remote player.
      const companion = context.plugin('ai-companion', { optional: true });
      function simulationPeers(){
        const body=companion?.actor();
        return [...mp.remoteStates(),...(body?[body]:[])];
      }
      hooks.on('multiplayer:remotes', (list) => {
        const body = companion?.actor();
        remotes = body ? [...list, body] : list;
      });
      if (companion) context.register('ai-game', TOPIC, createCompanionGame({
        area: HOTEL_AREA,
        // Only the host moves the companion; it sends the body to the other peers.
        session: () => inHotel() && authority() && run ? {
          state: run.state, rooms: activeRooms(), room: localRoom, player: actor.position, playerBusy: Boolean(travel), playerId: self()
        } : null,
        paused: () => context.app.modal.isOpen() && !mp.isConnected(),
        join: (id) => { if (!run.join(id)) return false; publish(); return true; },
        leave: (id) => { if (run?.state.party.some(([member]) => member === id)) { run.remove(id); publish(); } },
        act: (id, kind, index, room, mode) => {
          const result = hostAct(id, { kind, index, room, seed: run.state.seed, attempt: run.state.attempt });
          if (result === 'fright') return result;
          const done = result === true;
          if (done && mode === 'unlock') playAt('unlock', targetFor(rooms[room - 1], kind, index), 0.9);
          return done;
        },
        motion: (kind, index, number, at) => {
          const room = rooms[number - 1];
          if (kind === 'hide') return reachParams(room.closets[index].shutters[0].handle);
          const { pickup, handle, lock, tool } = motionFor(room, kind, index, at, run.state);
          if (pickup) return reachParams(pickup, 'pickup');
          return handle ? reachParams(handle, lock ? 'unlock' : 'reach', tool) : null;
        },
        exhausted: (at) => sound.play('exhausted-breath', 0.45, hear(at), at),
        boxes: interactionBoxes,
        reachable: pickupReachable
      }));
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (!name.startsWith(`${TOPIC}:`)) return;
        const kind = name.slice(TOPIC.length + 1);
        if (!authority()) {
          if (id !== mp.hostId()) return;
          if (kind === 'knock-sound') { if (typeof data?.from === 'string' && data.from !== self()) receiveKnock(data,data.from); return; }
          if (kind === 'state' && Number.isSafeInteger(data?.seq) && data.seq > lastSerial && (data.s === null || validSnapshot(data.s))) {
            lastSerial = data.seq;
            hostWatch.reset();
            if (data.s === null) { requested = false; snapshot = null; returnLobby(); }
            else if (requested) apply(data.s);
          } else if(kind==='spider-trap'&&requested&&data?.seed===snapshot?.seed&&data?.attempt===snapshot?.attempt&&Number.isInteger(data.room)&&Number.isInteger(data.index)) {
            spiderTrap(data);
          } else if(kind==='closet-pressure'&&requested&&data?.to===self()&&typeof data.forced==='boolean') {
            closetNotice(data.forced);
          } else if (kind==='session-ended'&&data?.to===self()) {
            requested=false;snapshot=null;returnLobby();context.showToast(t('hotel.connection'));
          } else if (kind === 'notice' && data?.to === self()) {
            requested = false;
            travel = null;
            position(origin.returnPosition, 0);
            context.showToast(t('hotel.joinUnavailable'));
          }
          return;
        }
        if (typeof id !== 'string' || id.length > 64 || !mp.members().includes(id)) return;
        if (kind === 'knock-request') { receiveKnock(data,id,true); return; }
        if (kind === 'join') {
          const remote = simulationPeers().find((p) => p.id === id);
          // The companion gives its place to a person when the party is full.
          if (run && companion && run.state.party.length >= MAX_PLAYERS && !run.state.party.some(([member]) => member === id)) run.remove(companion.id);
          if (run && remote && entrances.some(e => remote.action?.area === e.area && distance(remote.position, e.entrance) < 2.3) && run.join(id)) publish();
          else send('notice', { to: id });
        } else if(kind==='sync') {
          if(run?.state.party.some(([member])=>member===id)){
            const now=performance.now();
            if(now-lastSyncReply>=500){
              lastSyncReply=now;
              // A recovery request needs only the snapshot, not another local apply.
              send('state',{seq:++serial,s:run.snapshot()});
            }
          }else send('session-ended',{to:id});
        } else if (kind === 'leave' && run) {
          run.remove(id);
          publish();
        } else if (kind === 'act') hostAct(id, data);
      });
      hooks.on('multiplayer:leave', () => {
        remoteKnocks.clear();
        if (localRoom && !authority()) returnLobby();
        // The P2P room was closed. Never keep an orphaned cooperative run.
        if (run?.state.party.some(([id]) => id !== 'local' && id !== companion?.id)) {
          run = null;
          requested = false;
          snapshot = null;
          returnLobby();
        }
        if (!run) { requested = false; snapshot = null; returnLobby(); }
        lastSerial = -1;
      });
      function selectSlot(index) {
        if(!inHotel()||spectating()||localHidden||hideMotion||travel||context.app.modal.isOpen()||terminal(snapshot.phase))return;
        const code=inventoryOf(snapshot,self())[index];if(!code)return;
        if(selected===index){selected=-1;selectedCode='';}else{selected=index;selectedCode=code;}
        flashlightOn=selectedCode==='F'&&battery>0;
        if(equipment.held==='F'&&selectedCode!=='F')sound.play('switch',.35);
      }
      function toggleLight(){const n=inventoryOf(snapshot??{party:[]},self()).indexOf('F');if(n>=0)selectSlot(n);}
      items.forEach((button,index)=>button.addEventListener('click',()=>selectSlot(index)));
      // 1〜5は、ホテルの中だけ持ち物の選択に使う（外では視点の切り替えなど、部屋のキーのまま）。
      // キー割り当てに登録すると、重なったほかの操作のキーが別のキーへ移ってしまう
      for(let n=0;n<5;n++)context.register('command','hotelSlot'+(n+1),()=>selectSlot(n));
      hooks.guard('input:keydown',(e)=>{
        const slot=/^Digit([1-5])$/.exec(e.code);
        if(!slot||!inHotel()||spectating()||e.repeat||e.ctrlKey||e.altKey||e.metaKey||context.app.modal.isOpen()||context.app.menu.state.open||context.app.dialog.isDialogOpen()||e.target.closest?.('input, textarea'))return true;
        e.preventDefault();selectSlot(Number(slot[1])-1);return false;
      });
      retry.addEventListener('click', () => restart());
      context.register('command', 'hotelFlashlight', toggleLight);
      if (context.plugin('command', { optional: true })) {
        const runHotelCommand = (id, reply) => {
          if (!inHotel() || spectating() || localHidden || hideMotion || travel ||
              context.app.modal.isOpen() || terminal(snapshot.phase) ||
              !hooks.applyFilters('input:command', true, id) || !context.controls.run(id)) {
            reply(t('command.unavailable'));
          }
        };
        context.register('slash-command', 'flashlight', {
          description: t('hotel.flashlight'),
          run: (_args, { reply }) => runHotelCommand('hotelFlashlight', reply)
        });
        context.register('slash-command', 'slot', {
          description: t('hotel.inventory') + ' (1–5)',
          acceptsArgs: true,
          suggest: () => Array.from({ length: 5 }, (_, i) => ({ id: String(i + 1), description: '' })),
          run: (args, { reply }) => {
            if (!/^[1-5]$/.test(args)) return reply('/slot 1–5');
            runHotelCommand('hotelSlot' + args, reply);
          }
        });
      }
      context.register('keybind', 'hotelFlashlight', { key: 'KeyF', label: t('hotel.flashlight'), group: t('hotel.name') });

      function action(target, verb, name, run, reach = 1.3, seatedOk = false) {
        return { target, verb: t(`hotel.${verb}`), name, run, reach, seatedOk };
      }
      context.register('interactable', TOPIC, {
        action() {
          if (!inHotel()) {
            const entry = entrances.find(e => e.area === portal.area());
            return !travel && entry ? action(entry.entrance, 'open', t('hotel.name'), () => begin(entry), 1.4) : null;
          }
          const room = localRoom;
          const s = snapshot;
          const number = room.number;
          if (spectating() || pending || hideMotion || travel) return null;
          if (s.phase === 'failed') return null;
          const exitDoor = (target, door) => action(target, 'exit', t('hotel.name'), () => {
            if (actor.position.y !== 0 || player.sitState.active || player.movement.isProne()) return;
            const rear = door === room.rear;
            const edge=rear?entryLocal(room.layout):exitLocal(room.layout);
            const end=localToWorld(room.layout,{x:edge.x,z:edge.z+(rear?-.03:.03)});
            beginTravel('exit', door, end, () => {
              leave();
              position({ x: origin.entrance.x, z: origin.entrance.z - 0.25 }, 0);
              gate.pivot.rotation.y = Math.PI / 2;
              travel = { kind: 'return', door: gate, target: origin.returnPosition, finish: () => playAt('door-close', origin.entrance, 0.65), phase: 'walk', time: 0 };
            });
          }, 1.45);
          if (s.phase === 'complete') return number === ROOM_COUNT ? exitDoor(room.exit, room.door) : null;
          if(s.phase==='chase')return room.decoy&&number===s.room?action(room.decoy.target,'open',room.decoy.label,()=>wrongDoor(room),1.25):null;
          if (s.phase === 'opening' || isChasePhase(s.phase)) return null;
          if (localHidden && localCloset) return action(localCloset.position, 'unhide', t('hotel.closet'), () => act('unhide', closetCode(room.number, localCloset.index)));
          const actions = room.closets.map(closet => {
            const occupied = s.party.some(([, hidden]) => hidden === closetCode(number, closet.index));
            return action(closet.target, occupied ? 'check' : 'hide', t('hotel.closet'), () => occupied ? context.showToast(t('hotel.occupied')) : act('hide', closet.index));
          });
          if(checkpointDoorClosed(s)&&[s.start-1,s.start].includes(number))actions.push(action(number===s.start?room.entrance:room.exit,'open',doorNumber(s.start-1),()=>act('reopen'),1.45));
          if(number===s.room)for(const [i,decoy] of (room.decoys??[room.decoy].filter(Boolean)).entries())actions.push(action(decoy.target,'open',decoy.label,()=>wrongDoor(room,i),1.25));
          for (const desk of room.desks) {
            const covered = underDesk(desk.bounds, actor.position, player.avatar.height, sittingOnFloor(), player.movement.state.proneBlend, actor.rotation.y);
            if (covered && sittingOnFloor() > 0.9) return action(actor.position, 'unhide', t('hotel.desk'), () => {
              const dx=desk.target.x-desk.position.x,dz=desk.target.z-desk.position.z,len=Math.hypot(dx,dz)||1;
              deskAssist = { target: {x:desk.target.x+dx/len*.22,z:desk.target.z+dz/len*.22}, exit:true, until: performance.now() + 8500 };
            }, 1.0, true);
            if (covered && player.movement.state.proneBlend>.9) return action(actor.position,'unhide',t('hotel.desk'),()=>{
              const dx=desk.target.x-desk.position.x,dz=desk.target.z-desk.position.z,len=Math.hypot(dx,dz)||1;
              const extra=player.avatar.height*.5+.32;
              bedAssist={room,target:{x:desk.target.x+dx/len*extra,z:desk.target.z+dz/len*extra},exit:true,until:performance.now()+8500};
            },1.1);
            if (!deskAssist && player.avatar.height * 0.70 <= desk.bounds.clearance) actions.push(action(desk.target, 'hide', t('hotel.desk'), () => {
              if (player.movement.isProne() || actor.position.y > 0.02 || (player.sitState.active && !player.sitState.seat?.floor)) return;
              if (!player.sitState.active && !player.sitting.sitOnFloor({ back: 0 })) return;
              deskAssist = { target: desk.position, until: performance.now() + 8500 };
            }, 0.85, true));
          }
          if (room.bedCollider && underBed(room.bedCollider, actor.position, actor.rotation.y, player.avatar.height, player.movement.state.proneBlend)) {
            return action(actor.position, 'unhide', t('hotel.bed'), () => {
              const at=worldToLocal(room.layout,actor.position),side=room.plan.mirror;
              const target=localToWorld(room.layout,{x:-2.1*side+side*(.775+player.avatar.height*.5+.32),z:at.z});
              bedAssist = { room, exit:true, target, until: performance.now() + 6500 };
            }, 1.1);
          }
          if (room.bedCollider && !bedAssist) {
            actions.push(action(room.bedTarget, 'hide', t('hotel.bed'), () => {
              if (actor.position.y !== 0 || player.sitState.active) return;
              if (!player.movement.isProne()) {
                const oldYaw = actor.rotation.y;
                actor.rotation.y = Math.atan2(room.bedPosition.x - actor.position.x, room.bedPosition.z - actor.position.z);
                player.movement.toggleProne();
                if (!player.movement.isProne()) { actor.rotation.y = oldYaw; return; }
              }
              bedAssist = { room, until: performance.now() + 6500 };
            }, 1.1));
          }
          if (number === 1) {
            actions.push(exitDoor(room.entrance, room.rear));
            actions.push(action(room.terminalTarget, 'check', t('hotel.terminal'), openTerminal, 1.4));
          }
          // Reconstructed pre-checkpoint rooms may be visited and used for cover,
          // but do not award new loot or rerun completed room objectives.
          if(number<s.start)return actions;
          const mask = openedDrawers(s, number);
          const bag=inventoryOf(s,self());
          const canTakeLoot=lootAccessible(s,room.plan,number)&& (room.plan.loot==='glowstick'? !glowCollected.has(number): !lockpickTaken(s,number)&&bag.length<INVENTORY_CAPACITY&&!(room.plan.loot==='lighter'&&bag.includes('L')));
          if(room.powerPanel && roomUnpowered(s,room.plan,number) && s.phase==='safe')actions.push(action(room.powerPanel.target,'restorePower',t('hotel.powerPanel'),()=>act('restore-power'),1.2));
          if(number===s.room&&s.phase==='safe')for(const circuit of room.circuits){
            if(!circuitOn(s,circuit.index,number))actions.push(action(circuit.target,'restorePower',room.plan.lever?t('hotel.releaseLever'):t('hotel.circuit')+' '+(circuit.index+1),()=>act('circuit',circuit.index),1.35));
          }
          const keyIndex = room.plan.keyDrawer;
          const keyVisible = number === s.room && !s.key && keyAccessible(s, room.plan, number);
          if (keyVisible) actions.push(action(room.keyTarget, 'take', t('hotel.key'), () => act('key'), 1.1));
          if (room.sideKey && !sideKeyTaken(s, number) && !sideUnlocked(s, number)) actions.push(action(room.sideKeyTarget, 'take', t('hotel.sideKey'), () => act('side-key'), 1.0));
          for (const door of room.sideDoors) {
            const open = sideOpen(s, number, door.index);
            const locked = door.index === room.plan.sideLocked && !sideUnlocked(s, number) && !sideKeyTaken(s, number);
            actions.push(action(door.target, open ? 'closeDoor' : locked && lockpickCount(s,self()) ? 'pickLock' : locked ? 'check' : door.index===room.plan.sideLocked&&!sideUnlocked(s,number)?'unlock':'open',
              `${t('hotel.sideDoor')} ${String.fromCharCode(65+door.index)}`, () => {
                if (open) act('side-close', door.index);
                else if (locked && lockpickCount(s,self())) act('side-pick', door.index);
                else if (locked) context.showToast(t('hotel.sideLocked'));
                else act('side-open', door.index);
              }, 1.15));
          }
          for (const drawer of room.drawers) {
            const open = Boolean(mask & (1 << drawer.index));
            if ((keyVisible && drawer.index === keyIndex) || (canTakeLoot && drawer.index===room.plan.lootDrawer)) continue;
            actions.push(action(drawer.target, open ? 'closeDrawer' : 'openDrawer',
              `${t('hotel.drawer')} ${drawer.index + 1}`, () => act(open ? 'drawer-close' : 'drawer', drawer.index), 1.25));
          }
          if (room.plan.battery && !collected.has(number) && battery < 99.5) actions.push(action(
            room.batteryTarget, 'take', t('hotel.battery'), () => {if(!pickupReachable(room,actor.position,room.batteryTarget,s)){context.showToast(t('hotel.approachBlocked'));return;}localPickup(room.battery,()=>{
              collected.add(number);
              battery = Math.min(100, battery + 45);
              sound.play('pickup', 0.6);
            });}, 1.3));
          if(room.chest&&!chestOpen(s,number))actions.push(action(room.lootTarget,'open',t('hotel.chest'),()=>act('chest'),1.35));
          if (lootAccessible(s,room.plan,number) && (room.plan.lootDrawer<0||canTakeLoot) && ['lockpick','lighter'].includes(room.plan.loot) && !lockpickTaken(s,number) && !(room.plan.loot==='lighter'&&bag.includes('L'))) actions.push(action(room.lootTarget,'take',t('hotel.'+room.plan.loot),()=>bag.length>=INVENTORY_CAPACITY?context.showToast(t('hotel.inventoryFull')):act(room.plan.loot),1.35));
          if (room.plan.loot === 'glowstick' && canTakeLoot) actions.push(action(room.lootTarget, 'take', t('hotel.glowstick'), () => {if(!pickupReachable(room,actor.position,room.lootTarget,s)){context.showToast(t('hotel.approachBlocked'));return;}localPickup(room.loot,()=>{
            glowCollected.add(number); glowTime = Math.min(120, glowTime + 65); sound.play('glow-stick', 0.7);
          });}, 1.35));
          if (number === s.room && (s.phase === 'safe' || difficultyOf(s) === 'hard' && s.phase === 'rebound') && Boolean(room.plan.keyPlace) && !s.key && lockpickCount(s,self()) > 0) {
            actions.push(action(room.exit, 'pickLock', t('hotel.lockpick'), () => act('pick-lock'), 1.45));
            return actions;
          }
          const ready = (s.phase === 'safe' || difficultyOf(s) === 'hard' && s.phase === 'rebound') && (!room.plan.keyPlace || s.key) && finaleReady(s) && objectiveReady(s,room.plan,number) && !livingMembers(s).some(([, hidden]) => hidden);
          if (number === s.room) actions.push({
            ...action(room.exit, ready ? (room.plan.keyPlace&&s.keyMethod!=='pick'?'unlock':'open') : 'check', doorNumber(s.room), () => {
              if (ready) act('door');
              else context.showToast(t((s.phase !== 'safe' && !(difficultyOf(s) === 'hard' && s.phase === 'rebound')) ? 'hotel.wait' : !finaleReady(s) ? 'hotel.finaleLocked' : !objectiveReady(s,room.plan,number)?'hotel.leverLocked': Boolean(room.plan.keyPlace) && !s.key ? 'hotel.locked' : 'hotel.teamWait'));
            }, 1.45)
          });
          return actions;
        }
      });

      hooks.filter('player:speed-selection-enabled', enabled => enabled && !(inHotel() && difficultyOf(snapshot) === 'hard'));
      hooks.filter('player:speed', (speed, input) => {
        if (!inHotel()) return speed;
        if (difficultyOf(snapshot) !== 'hard') return snapshot?.phase === 'chase' ? Math.max(CHASE_MIN_SPEED, speed) : speed;
        return stamina.speed(input?.dt, input?.sprint);
      });
      hooks.filter('player:crouch-speed', speed=>inHotel()&&snapshot?.phase==='chase'?Math.max(CHASE_CROUCH_SPEED,speed):speed);
      const lowBarriers=()=>inHotel()?activeRooms().flatMap(r=>r.colliders.filter(c=>c.crouchPass)):[];
      const underLowBarrier=()=>lowBarriers().some(c=>lowPassOverlap(c,actor.position));
      hooks.filter('player:low-clearance', required=>required||underLowBarrier());
      hooks.filter('player:crouch-depth', deep=>deep||lowBarriers().some(c=>lowPassOverlap(c,actor.position,1.35)));
      const frozen = () => Boolean(spectating() || travel || pending || (inHotel() && (localHidden || hideMotion || (snapshot.phase === 'failed'||snapshot.phase==='chase-intro'&&snapshot.time<2.5))));
      hooks.filter('input:move', (move) => {
        if (spectating()&&player.photo.state.active&&!player.photo.state.movesAvatar) return move;
        if (frozen() || (inHotel() && difficultyOf(snapshot) === 'hard' && stamina.exhausted > 0)) return { forward: 0, right: 0 };
        if (deskAssist) {
          if (Math.abs(move.forward) + Math.abs(move.right) > 0.01 || !player.sitState.seat?.floor || performance.now() > deskAssist.until) { deskAssist = null; return move; }
          if (player.sitState.phase !== 'seated') return move;
          const dx = deskAssist.target.x - actor.position.x;
          const dz = deskAssist.target.z - actor.position.z;
          const length = Math.hypot(dx, dz);
          const result=assistProgress({manual:false,valid:directAssist(deskAssist,actor.position,deskAssist.target,performance.now()),expired:false,distance:length,tolerance:.10,exit:deskAssist.exit,clear:hooks.check('player:stand')});
          if(result!=='move'){deskAssist=null;if(result==='stand')player.sitting.standUp();if(result==='cancel')context.showToast(t('hotel.approachBlocked'));return move;}
          const yaw = player.view.state.yaw;
          const sign = player.view.state.mode === 2 ? -1 : 1;
          return { forward: (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * sign / length,
            right: (-dx * Math.cos(yaw) + dz * Math.sin(yaw)) * sign / length };
        }
        if (!bedAssist) return move;
        if (Math.abs(move.forward) + Math.abs(move.right) > 0.01 || !player.movement.isProne() || performance.now() > bedAssist.until) { bedAssist = null; return move; }
        const target = bedAssist.target ?? bedAssist.room.bedPosition;
        const dx = target.x - actor.position.x;
        const dz = target.z - actor.position.z;
        const result=assistProgress({manual:false,valid:directAssist(bedAssist,actor.position,target,performance.now()),expired:false,distance:Math.hypot(dx,dz),tolerance:.15,exit:bedAssist.exit,clear:hooks.check('player:stand-from-prone')});
        if(result!=='move'){bedAssist=null;if(result==='stand')player.movement.leaveProne();if(result==='cancel')context.showToast(t('hotel.approachBlocked'));return move;}
        const sign = player.view.state.mode === 2 ? -1 : 1;
        if (player.firstPerson()) player.view.setYaw(Math.atan2(dx, dz));
        const angle = player.view.state.yaw;
        const length = Math.hypot(dx, dz);
        return { forward: (dx * Math.sin(angle) + dz * Math.cos(angle)) * sign / length,
          right: (-dx * Math.cos(angle) + dz * Math.sin(angle)) * sign / length };
      });
      hooks.guard('player:stand-from-prone', () => !inHotel() || !activeRooms().some((r) =>
        underBed(r.bedCollider, actor.position, actor.rotation.y, player.avatar.height, 1) || insideDesk(r, actor.position) || r.desks.some(d=>underBed(d.bounds,actor.position,actor.rotation.y,player.avatar.height,1)) || r.colliders.some(c=>c.crouchPass&&underBed(c,actor.position,actor.rotation.y,player.avatar.height,1))));
      hooks.guard('player:stand', () => !inHotel() || !player.sitState.seat?.floor || !activeRooms().some(r => insideDesk(r, actor.position)));
      context.register('movement', 'hotel-travel', {
        active: () => Boolean(travel),
        update(dt) { const walking = travel?.phase === 'walk' || travel?.phase === 'approach'; updateTravel(dt); return walking; }
      });
      hooks.guard('player:height', () => !frozen());
      for (const name of ['player:posture', 'player:sit', 'player:lie-down', 'player:stand-from-prone', 'player:swing']) hooks.guard(name, () => !frozen());
      hooks.guard('photo:start',()=>spectating()?Boolean(spectatorTarget()):!frozen());
      let spectatorPhotoView=null;
      hooks.on('photo:change',state=>{
        if(state.active&&spectating()&&!spectatorPhotoView){
          spectatorPhotoView={...player.view.state};
          player.view.setYaw(spectatorTarget()?.heading??player.view.state.yaw);
          player.view.setPitch(0);
        }else if(!state.active&&spectatorPhotoView){
          player.view.setMode(spectatorPhotoView.mode);
          player.view.setYaw(spectatorPhotoView.yaw);
          player.view.setPitch(spectatorPhotoView.pitch);
          spectatorPhotoView=null;
        }
      });
      hooks.filter('player:walking', (walking) => walking || Boolean(hideMotion?.kind === true && hideMotion.t > 0.25 && hideMotion.t < 0.9));
      hooks.filter('multiplayer:action', (a) => ({ ...a, hotelHidden: inHotel() && localHidden && !hideMotion, ...equipment.action(flashlightOn && canHoldLight(), pending?.prop), ...(beamOn() ? beamAim(player.firstPerson() ? player.view.state.yaw : actor.rotation.y, player.firstPerson() ? player.view.state.pitch : 0) : { hotelBeamYaw: 0, hotelBeamPitch: 0 }), hotelBeamPower: beamOn()?Math.min(1,battery/12):0, hotelFear: fearMotion(), hotelGaze:gazeMotion(),hotelGazeTime:gazeMotion()>0?Math.round(player.controller.eyes.time*1000)/1000:0 }));
      hooks.filter('multiplayer:receive-action', (a, raw) => ({ ...a, hotelHidden: raw.hotelHidden === true, hotelLight: raw.hotelLight === true, hotelHeld: ['F','P','L','K'].includes(raw.hotelHeld)?raw.hotelHeld:'', hotelLightDraw: Number.isFinite(raw.hotelLightDraw) ? THREE.MathUtils.clamp(raw.hotelLightDraw, 0, 1) : Number(raw.hotelLight === true), hotelBeam: raw.hotelBeam === true, hotelBeamYaw:Number.isFinite(raw.hotelBeamYaw)&&Math.abs(raw.hotelBeamYaw)<=Math.PI?raw.hotelBeamYaw:undefined, hotelBeamPitch: Number.isFinite(raw.hotelBeamPitch)?THREE.MathUtils.clamp(raw.hotelBeamPitch,-1.4,1.4):0, hotelBeamPower: Number.isFinite(raw.hotelBeamPower)?THREE.MathUtils.clamp(raw.hotelBeamPower,0,1):1, hotelFear: Number.isFinite(raw.hotelFear) ? THREE.MathUtils.clamp(raw.hotelFear, 0, 1) : 0, hotelGaze:Number.isFinite(raw.hotelGaze)?THREE.MathUtils.clamp(raw.hotelGaze,0,1):undefined,hotelGazeTime:Number.isFinite(raw.hotelGazeTime)&&raw.hotelGazeTime>=0&&raw.hotelGazeTime<=86400?raw.hotelGazeTime:undefined }));

      hooks.filter('multiplayer:send-action',(a,raw)=>{
        if(a.id!=='hotel-reach')return a;
        const motion=cleanReachMotion(raw.params);
        return motion?{...a,hotelReach:motion}:a;
      });
      hooks.filter('multiplayer:receive-action',(a,raw)=>{
        const motion=a.id==='hotel-reach'&&cleanReachMotion(raw.hotelReach);
        return motion&&a.params?.position?{...a,params:{...a.params,...motion}}:a;
      });

      // Danger keeps the full frame rate even when the player holds still.
      hooks.filter('render:rate', (rate) => inHotel() && (fearPhase()||snapshot?.phase==='failed'&&!resultReady('failed',attackClock,reducedMotion.matches)) ? Math.max(rate, 60) : rate);
      function syncInventory(s){
        const bag=inventoryOf(s,self());
        if(bag!==lastBag){
          if(selectedCode){const next=bag.indexOf(selectedCode);if(next<0){selected=-1;selectedCode='';flashlightOn=false;}else if(bag[selected]!==selectedCode)selected=next;}
          if(!lastBag.includes('L')&&bag.includes('L'))lighterFuel=100;
          lastBag=bag;
        }
        return bag;
      }
      function updateSupplies(dt){
        const hard = inHotel() && Boolean(snapshot) && difficultyOf(snapshot) === 'hard';
        staminaTrack.hidden = !hard;
        const key = hard ? `${snapshot.seed}:${snapshot.attempt}` : '';
        if (key !== staminaRun) { staminaRun = key; stamina.reset(); }
        if (hard) {
          if (stamina.takeExhaustion()) playBreath();
          stamina.tick(dt, player.sitState.active && player.sitState.phase === 'seated');
          staminaMeter.value = stamina.value;
        }
        if(!inHotel()||!snapshot||terminal(snapshot.phase)||spectating())return;
        const bag=syncInventory(snapshot);
        if(!context.app.modal.isOpen()||mp.isConnected()){
          if(equipment.held==='L'&&selectedCode==='L'&&canHoldLight()&&equipment.ready()){
            lighterFuel=Math.max(0,lighterFuel-dt*1.25);
            if(!lighterFuel){selected=-1;selectedCode='';}
          }
          if(beamOn()){
            battery=Math.max(0,battery-dt*.52);
            if(!battery)flashlightOn=false;
          }
          glowTime=Math.max(0,glowTime-dt);
        }
        if(bag.includes('L')&&lighterFuel<=0&&!pending&&!hideMotion)act('discard-lighter');
      }
      // Authority and connection timeouts are independent of the rendering loop.
      hooks.on('simulation:tick', (dt,{elapsed,interrupted,woke}) => {
        networkClock += dt;
        if(interrupted||woke)networkClock=Math.max(networkClock,.24);
        updateSupplies(dt);
        if (run && !authority()) { run = null; requested = false; returnLobby(); }
        if (run && authority()) {
          if(interrupted)motionSamples.clear();
          const simulationRemotes=simulationPeers();
          let changed = false;
          if(!context.app.modal.isOpen()||mp.isConnected())for(const event of run.updateClosetPressure(dt)){
            if(event.id===self())closetNotice(event.forced);
            else send('closet-pressure',{to:event.id,forced:event.forced});
            if(event.forced)changed=true;
          }
          for (const [id, hidden] of livingMembers(run.state)) {
            if (isClosetHidden(hidden)) continue;
            const remote = simulationRemotes.find((p) => p.id === id);
            const local = id === self();
            const at = local ? actor.position : remote?.action?.area === HOTEL_AREA ? remote.position : null;
            const prone = local ? player.movement.state.proneBlend : remote?.prone ?? 0;
            const heading = local ? actor.rotation.y : remote?.heading ?? 0;
            const seated = local ? sittingOnFloor() : remote?.seated ?? 0;
            const height = local ? player.avatar.height : remote?.avatarHeight ?? 1.6;
            const covered = Boolean(at && activeRooms().some((r) => coveredByFurniture(r, at, heading, height, prone, seated)));
            if (run.setBedHidden(id, covered)) changed = true;
          }
          const phase = run.state.phase;
          const frontier = run.state.room;
          const frontierRoom = rooms[run.state.room - 1];
          const livingBefore=livingMembers(run.state).length;
          const partyPositions = livingMembers(run.state).map(([id, hidden]) => {
            const remote = simulationRemotes.find((p) => p.id === id);
            const local = id === self();
            const at = local ? actor.position : remote?.action?.area === HOTEL_AREA ? remote.position : null;
            let covered = Boolean(hidden);
            if (isClosetHidden(hidden)) {
              const closet = rooms[closetRoom(hidden) - 1]?.closets[closetIndex(hidden)];
              covered = Boolean(at && closet && distance(at, closet.position) < 0.42 &&
                (local ? !hideMotion : remote.action?.hotelHidden === true));
            }
            const previous=motionSamples.get(id);
            const still=stillness(previous,at,Math.min(dt,1));
            if(at){
              const position={x:at.x,y:at.y,z:at.z};
              motionSamples.set(id,{...position,still,anchor:still>0?previous.anchor??position:position});
            }else motionSamples.delete(id);
            return { id, hidden: covered, at, still, room:at?roomAt(at)?.number:null, progress:at?roomProgress(at):null };
          });
          const entered=(at,margin)=>at&&contains(frontierRoom.bounds,at)&&worldToLocal(frontierRoom.layout,at).z<=frontierRoom.layout.depth/2-margin;
          const ready=Boolean(frontierRoom&&partyPositions.some(({at})=>entered(at,.6)));
          if (!context.app.modal.isOpen() || mp.isConnected()) run.tick(dt, {
            ready, elapsed,
            chaseReady: Boolean(frontierRoom&&partyPositions.every(({at})=>entered(at,.45))),
            chaseExit: Boolean(frontierRoom&&partyPositions.every(({at})=>{if(!at||!contains(frontierRoom.bounds,at))return false;return atExitApproach(frontierRoom.layout,at);})),
            chaseCaught: state=>partyPositions.filter(({progress})=>progress!==null&&progress>=chasePosition(positions,state.time)-.9),
            exposed: (state, before, after) => {
              const from = threatPosition(state, positions, before);
              const to = threatPosition(state, positions, after);
              return partyPositions.filter(member=>member.progress!==null&&threatExposes(frontierRoom.plan.threat,{...member,at:{...member.at,z:member.progress}},from,to));
            }
          });
          if (livingBefore!==livingMembers(run.state).length || changed || networkClock >= 0.24 || phase !== run.state.phase || frontier !== run.state.room) {
            run.rename('local', self());
            const members = mp.selfId() ? mp.members() : [];
            if (mp.selfId()) for (const [id] of [...run.state.party]) {
              if (id !== self() && id !== companion?.id && !members.includes(id)) run.remove(id);
            }
            publish();
          }
        } else if (requested && !authority()) {
          const recovery=hostWatch.tick(elapsed,{connected:mp.isConnected(),established:Boolean(snapshot),woke});
          if(recovery==='sync')send('sync',{});
          if (recovery==='leave') {
            if(mp.isConnected())send('leave',{});
            requested = false;
            lastSerial = -1;
            snapshot = null;
            if (!localRoom) position(origin.returnPosition, 0);
            returnLobby();
            context.showToast(t('hotel.connection'));
          }
        }
      });
      hooks.on('player:update', (dt) => {
        if (pending) {
          pending.time -= dt;
          if (pending.time <= 0) { const next = pending.run; pending = null; next(); }
        }
        gate.pivot.rotation.y = THREE.MathUtils.damp(gate.pivot.rotation.y, travel?.door === gate && travel.phase !== 'approach' ? Math.PI / 2 : 0, 6, dt);
        if (!inHotel()) return;
        const s = run && authority() ? run.state : snapshot;
        animation.updateFear(dt);
        if(spectating()){localRoom=rooms[s.room-1];if(!contains(localRoom.bounds,actor.position))position(startSpot(localRoom),spawnYaw(localRoom));}
        else if (!localHidden && !hideMotion) localRoom = roomAt(actor.position)??localRoom??rooms[snapshot.room-1];
        const room = localRoom;
        const number = room.number;
        if (!spectating()&&!terminal(s.phase)&&checkpointsFor(difficultyOf(s)).includes(number) && savedMark !== `${s.seed}:${number}:${difficultyOf(s)}`) {
          savedMark = `${s.seed}:${number}:${difficultyOf(s)}`;
          try {
            if (saveCheckpoint(window.localStorage, number, s.seed,difficultyOf(s))) context.showToast(t('hotel.saved'));
          } catch { /* Storage may be disabled. */ }
        }
        if (hideMotion) {
          const motion = hideMotion;
          motion.t += dt;
          const closet = motion.closet;
          const approach = closet.target;
          const inside = closet.position;
          const end = motion.entering ? inside : approach;
          const first = motion.entering ? approach : motion.from;
          const a = ease(motion.t / 0.3);
          const b = ease((motion.t - 0.3) / 0.65);
          if (motion.t < 0.3 && motion.entering) {
            actor.position.x = THREE.MathUtils.lerp(motion.from.x, approach.x, a);
            actor.position.z = THREE.MathUtils.lerp(motion.from.z, approach.z, a);
          } else {
            actor.position.x = THREE.MathUtils.lerp(first.x, end.x, b);
            actor.position.z = THREE.MathUtils.lerp(first.z, end.z, b);
          }
          actor.position.y = 0;
          actor.rotation.y = motion.entering ? closet.yaw+Math.PI : closet.yaw;
          if (motion.t > 0.3 && motion.t < 0.95) player.gait.advance(dt, 1);
          if (motion.t >= 1.2) {
            actor.rotation.y = closet.yaw;
            playAt('closet-close', closet.target, 0.65);
            hideMotion = null;
            if (!localHidden) localCloset = null;
          }
        } else if (localHidden && localCloset && !terminal(s.phase)) {
          actor.position.set(localCloset.position.x, 0, localCloset.position.z);
        }
        maintainRooms(s);
        clock += dt;
        const active = activeRooms();
        const threatZ = s.phase === 'passing' ? threatPosition(s, positions) : null;
        const threatRoom = threatZ === null ? null : roomAtProgress(threatZ) ?? rooms[s.room - 1];
        const chaser=s.phase==='chase'?chaseSource(positions,chasePosition(positions,s.time)):null;
        sound.update(dt, { phase: perceivedPhase(s), room: s.room, hidden: localHidden,chaseTime:s.time,chaser:chaser?hear(chaser,4):null,
          threat: threatRoom && { kind: rooms[s.room - 1]?.plan.threat ?? 'rush', ...hear(localToWorld(threatRoom.layout,routeAt(threatRoom.layout,threatZ)),7) } },
        (name) => {
          const at=ambientAnchor(active,room);
          if(at)playAt(name,at,.6);
        });
        rattleClock = Math.max(0, rattleClock - dt);
        let nearestRattle = null;
        const preview = rooms[s.room];
        const visible = preview ? [...active, preview] : active;
        for (const candidate of rooms.filter(Boolean)) {
          const n = candidate.number;
          candidate.terminalDisplay?.(difficultyOf(s));
          showRoom(candidate, visible.includes(candidate));
          candidate.rear.frame.visible = n === oldest(s);
          const conceal = junctionBacktrack(s) && (n === s.room-1 || n === s.room-2);
          for (const plaque of candidate.door.plaques ?? []) plaque.visible = !conceal;
          for (const plaque of candidate.rear.plaques ?? []) plaque.visible = !(junctionBacktrack(s) && (n === s.room || n === s.room-1));
          candidate.rear.pivot.rotation.y = THREE.MathUtils.damp(candidate.rear.pivot.rotation.y, travel?.door === candidate.rear && travel.phase !== 'approach' ? Math.PI / 2 : 0, 6, dt);
          if (!candidate.group.visible) continue;
          const threatened = n >= s.room - 2 && n <= s.room;
          const vibration = threatZ === null ? (threatened && s.phase === 'warning' ? 0.13 : 0) : Math.max(0, 1 - Math.abs(threatZ - candidate.layout.centre) / 8);
          for (const fixture of candidate.moving) {
            const magnitude = fixture.kind === 'lamp' ? 0.095 : fixture.kind==='curtain'?.075:.008;
            const wave = Math.sin(clock * (fixture.kind === 'lamp' ? 8 : 47) + fixture.z);
            fixture.node.rotation.z = THREE.MathUtils.damp(fixture.node.rotation.z, wave * magnitude * vibration, 8, dt);
            fixture.node.rotation.x = THREE.MathUtils.damp(fixture.node.rotation.x, Math.cos(clock * 11 + fixture.z) * magnitude * vibration * 0.55, 8, dt);
            if (!['lamp','curtain'].includes(fixture.kind) && vibration > 0.18) {
              const at=localToWorld(candidate.layout,{x:fixture.x*candidate.plan.mirror,z:fixture.z});
              const d = distance(actor.position, at);
              if (d < 12 && (!nearestRattle || d < nearestRattle.distance)) nearestRattle = { at, distance: d, vibration, kind: fixture.kind };
            }
          }
          const flicker = hasRoomBit(s.broken,n) ? 0 : isChasePhase(s.phase)&&isChaseRoom(n)? .72+.20*Math.sin(clock*6+n): threatened && s.phase === 'warning' ? threatWarningLight(rooms[s.room-1]?.plan.threat,clock,reducedMotion.matches) :
            threatened && s.phase === 'passing' ? 0.07 : threatened && perceivedPhase(s) === 'rebound' ? 0.25 : roomUnpowered(s,candidate.plan,n) ? 0.16 : 1;
          if(candidate.powerPanel){
            const dark=roomUnpowered(s,candidate.plan,n);
            candidate.powerPanel.ledMat.color.setHex(dark?0xbf573d:0x8ba58b);
            candidate.powerPanel.ledMat.emissive.setHex(dark?0x8a2514:0x436e46);
            candidate.powerPanel.handle.rotation.x=THREE.MathUtils.damp(candidate.powerPanel.handle.rotation.x,dark?-.32:.32,8,dt);
          }
          for(const circuit of candidate.circuits){
            const on=circuitOn(s,circuit.index,n);
            circuit.ledMat.color.setHex(on?0x83be91:0xc05d40);
            circuit.ledMat.emissive.setHex(on?0x427b4d:0x8a2619);
            circuit.exitLed.color.setHex(on?0x83be91:0x8a3021);
            circuit.handle.rotation.x=THREE.MathUtils.damp(circuit.handle.rotation.x,on?.45:-.45,8,dt);
          }
          candidate.lightLevel = ambientLight(candidate.plan.layout,candidate.plan.tint) * flicker;
          candidate.bulbMaterial.emissiveIntensity = 0.35 * flicker;
          for (const closet of candidate.closets) {
            const movingHere = hideMotion?.room === candidate && hideMotion.closet === closet;
            const opening = (movingHere && hideMotion.t < 0.95) || othersClosets.has(closet);
            const shake = s.phase === 'passing' && threatened ? Math.max(0, 1 - Math.abs(threatPosition(s, positions) - progressZ(candidate.layout,closet.position)) / 5) : 0;
            for (const { hinge, side } of closet.shutters) {
              hinge.rotation.y = THREE.MathUtils.damp(hinge.rotation.y, opening ? -side * Math.PI / 2 : Math.sin(clock * 49 + side) * 0.022 * shake, 12, dt);
            }
          }
          const mask = openedDrawers(s, n);
          for (const drawer of candidate.drawers) drawer.mesh.position.x = THREE.MathUtils.damp(
            drawer.mesh.position.x, candidate.tableX - 0.46 - ((mask & (1 << drawer.index)) ? 0.46 : 0) + Math.sin(clock * 44 + drawer.index) * vibration * 0.009, 10, dt);
          candidate.key.visible = n === s.room && !s.key && keyAccessible(s, candidate.plan, n);
          if (candidate.sideKey) candidate.sideKey.visible = !sideKeyTaken(s, n) && !sideUnlocked(s, n);
          for (const side of candidate.sideDoors) side.pivot.rotation.y = THREE.MathUtils.damp(side.pivot.rotation.y, sideOpen(s, n, side.index) ? Math.PI / 2 : Math.sin(clock * 37) * vibration * 0.008, 8, dt);
          candidate.battery.visible = candidate.plan.battery && !collected.has(n);
          if(candidate.chest)candidate.chest.lid.rotation.x=THREE.MathUtils.damp(candidate.chest.lid.rotation.x,chestOpen(s,n)?-1.8:0,8,dt);
          candidate.loot.visible = lootAccessible(s,candidate.plan,n) && (['lockpick','lighter'].includes(candidate.plan.loot) ? !lockpickTaken(s,n) : !glowCollected.has(n));
          candidate.creature.visible = false;
          for(const decoy of candidate.decoys??[candidate.decoy].filter(Boolean)){decoy.rattle=Math.max(0,decoy.rattle-dt);decoy.pivot.rotation.y=Math.sin(decoy.rattle*42)*decoy.rattle*.045;}
          candidate.door.pivot.rotation.y = THREE.MathUtils.damp(candidate.door.pivot.rotation.y,
            travel?.door === candidate.door || passageIsOpen(s, n) || (n === s.room && s.phase === 'opening') ? Math.PI / 2 : 0, 8, dt);
        }
        for (const [closet, left] of othersClosets) {
          if (left > dt) othersClosets.set(closet, left - dt);
          else {
            othersClosets.delete(closet);
            playAt('closet-close', closet.target, 0.65);
          }
        }
        if (nearestRattle && rattleClock <= 0) {
          playAt(nearestRattle.kind === 'desk' ? 'desk-rattle' : 'shelf-rattle', nearestRattle.at, 0.45 + nearestRattle.vibration * 0.3);
          rattleClock = 0.85;
        }
        hotelLights.update(visible, actor.position);
        if(s.phase==='failed')attackClock+=dt;
        const failure=s.phase==='failed'?failureFrame(attackClock,reducedMotion.matches):null;
        // 結果を閉じた後は、幕を薄くして部屋を見せる（真っ暗なまま残さない）
        if(failure?.ready&&!context.app.modal.isOpen())failure.darkness=.2;
        ui.failure(failure);
        if (s.phase === 'passing' || failure?.attack || s.phase==='chase' || s.phase==='chase-intro'&&s.time<2.5) {
          const chasing=isChaseRoom(s.room);
          const intro=s.phase==='chase-intro';
          const z = intro?chaseIntroProgress(positions):chasing?chasePosition(positions,s.time):threatPosition(s, positions);
          const attacked = s.phase === 'failed' && s.failure?.[1]!=='timeout' && (!s.failure||s.failure[0]===room.number) && !localHidden && !coveredByFurniture(room, actor.position, actor.rotation.y, player.avatar.height, player.movement.state.proneBlend, sittingOnFloor());
          const target = attacked ? room : s.failure?.[1]==='timeout'?null:roomAtProgress(z);
          if (target) {
            target.creature.visible = true;
            const kind=chasing?'chase':rooms[s.room-1]?.plan.threat??'rush';
            target.creature.userData.setKind(kind);
            const path=routeAt(target.layout,z);
            target.creature.position.set((path.x+Math.sin(clock*13)*.12)*target.plan.mirror,1.5+Math.sin(clock*9)*.12,path.z);
            target.creature.rotation.y=(path.yaw+(s.pass?Math.PI:0))*target.plan.mirror;
            if(!chasing)target.creature.userData.animatePresence(clock,{reduced:reducedMotion.matches,attack:attacked?attackClock/.85:0,returning:Boolean(s.pass)});
            if(chasing){
               const route=chaseVisualRoute(positions[target.number-1],target.number,z);
               target.creature.position.x=route.x*target.plan.mirror;
               target.creature.position.z=route.z;
               target.creature.position.y=intro?-1.9*(1-ease(1-s.time/2.5)):0;
               target.creature.rotation.y=Math.PI-route.yaw*target.plan.mirror;
               target.creature.userData.animateChase(s.phase==='chase'?s.time:clock,{crouch:route.crouch,intro:intro?ease(1-s.time/2.5):1});
             }
            if (attacked) {
              const approach = 2.7 - 2.4 * ease(attackClock / 0.85);
              const yaw = actor.rotation.y;
              const at=worldToLocal(target.layout,{x:actor.position.x+Math.sin(yaw)*approach,z:actor.position.z+Math.cos(yaw)*approach});
              target.creature.position.set(at.x*target.plan.mirror,chasing?0:Math.max(.55,(player.avatar.height||1.6)*.85),at.z);
              target.creature.rotation.y=(yaw+Math.PI-(target.layout.quarter??0)*Math.PI/2)*target.plan.mirror;
            }
          }
        }
        syncInventory(s);
        if (equipment.update(selectedCode, canHoldLight(), dt) && equipment.held!=='P') sound.play(equipment.held==='L'?'lighter':'switch', 0.6);

        glowLight.visible = true;
        glowLight.position.set(actor.position.x, actor.position.y + 0.8, actor.position.z);
        glowLight.intensity = glowTime > 0 && !localHidden && s.phase !== 'failed' ? 0.65 * Math.min(1, glowTime / 8) : 0;
        flashlight.visible = true;
        flashlight.intensity = beamOn() ? 24 * Math.min(1, battery / 12) : 0;
        if (hud.dataset.phase !== s.phase) hud.dataset.phase = s.phase;
        hud.dataset.lowBattery = String(battery < 20);
        const bedCovered = coveredByFurniture(room, actor.position, actor.rotation.y, player.avatar.height, player.movement.state.proneBlend, sittingOnFloor());
        hud.dataset.hidden = String(localHidden || bedCovered);
        const roomLabel = junctionBacktrack(s) ? '---' : doorNumber(number);
        if (title.textContent !== roomLabel) title.textContent = roomLabel;
        ui.update(s,room,battery,selected,glowTime,self(),lighterFuel,Boolean(localHidden)||terminal(s.phase));
        staminaTrack.hidden = difficultyOf(s) !== 'hard' || spectating() || terminal(s.phase);
        staminaMeter.value = stamina.value;
        staminaMeter.dataset.spent = String(stamina.spent);
        touchUi.update(frozen()||terminal(s.phase),terminal(s.phase));
        const message = s.phase === 'failed' ? 'failed' : s.phase === 'complete' ? 'complete' : s.phase==='chase-intro'?'chaseIntro':s.phase==='chase'?'chaseRun':
          s.phase === 'warning' ? 'warning' : s.phase === 'passing' ? 'passing' : s.phase === 'rebound' ? 'rebound' : s.phase === 'waiting' ? 'presence' :
          s.phase === 'opening' ? 'opening' : localHidden || bedCovered ? 'hidden' :
          number===ROOM_COUNT&&s.phase==='safe'&&!finaleReady(s)?'finaleObjective':
          number===s.room&&!objectiveReady(s,room.plan,number)?'leverObjective':
          checkpointsFor(difficultyOf(s)).includes(number) && number === s.room ? 'checkpoint' :
          number === s.room && Boolean(room.plan.keyPlace) && !s.key ? 'findKey' : number < s.room ? 'backtrack' : 'next';
        const searchId = `${s.seed}:${s.attempt}:${s.room}`;
        if (searchId !== searchRoom) { searchRoom = searchId; searchClock = 0; }
        if (!s.key && room.plan.keyPlace && number === s.room && !context.app.modal.isOpen() && !localHidden && !bedCovered && s.phase==='safe') searchClock += dt;
        const guidance = guidanceFor(message, { number, front: s.room, hidden: localHidden || bedCovered, keyPlace: room.plan.keyPlace, hasKey: Boolean(s.key), hard: difficultyOf(s) === 'hard' });
        let text = t(`hotel.${guidance ?? message}`);
        const chaseLocal=message==='chaseRun'&&room.lowPass?worldToLocal(room.layout,actor.position):null;
        const needsCrouch=Boolean(chaseLocal&&chaseLocal.z<=room.lowPass.z+room.lowPass.depth/2+3.5&&chaseLocal.z>room.lowPass.z-room.lowPass.depth/2-.3);
        const hard = difficultyOf(s) === 'hard';
        touchUi.guide(!hard&&needsCrouch?'crouch':null);
        if(needsCrouch)text=chaseCrouchHint(t,{touch:document.body.classList.contains('touch-ui'),key:keyLabel(player.bindings.sneak||'KeyC')});
        else if((message==='chaseRun'||message==='next')&&room.decoy)text=t(message==='next'&&(junctionBacktrack(s)||difficultyOf(s)==='hard')?'hotel.checkDoorNumber':'hotel.chooseDoor',{number:doorNumber(number)});
        if(message==='finaleObjective')text+=' '+finaleCount(s)+' / '+FINALE_CIRCUITS;
        if(rooms[s.room-1]?.plan.threat==='hush'&&!guidance&&['presence','warning','passing'].includes(message))text=t(message==='presence'?'hotel.hushPresence':message==='warning'?'hotel.hushWarning':'hotel.hushPassing');
        const hintDelay=searchHintDelay(s);
        if (!hard && message === 'findKey' && searchClock >= hintDelay) {
          if (room.plan.layout === 'corridor') {
            const locked = room.plan.keySide === room.plan.sideLocked && !sideUnlocked(s, number);
            const findingSideKey = locked && !sideKeyTaken(s, number);
            const slot = findingSideKey ? room.plan.sideKeyRoom : room.plan.keySide;
            text = searchClock >= hintDelay*2 ? t(findingSideKey ? 'hotel.hint.sideKeyExact' : 'hotel.hint.sideExact', { side: t(slot % 2 ? 'hotel.hint.left' : 'hotel.hint.right'), row: Math.floor(slot / 2) + 1, letter:String.fromCharCode(65+slot) }) : t(findingSideKey ? 'hotel.hint.sideKey' : 'hotel.hint.side');
          } else text = t(`hotel.hint.${room.keyHintPlace || room.plan.keyPlace}`);
        }
        const urgent=needsCrouch||isProminent(guidance)||((message==='chaseRun'||message==='next')&&Boolean(room.decoy))||
          ['chaseIntro','chaseRun','warning','passing','rebound','presence','failed','hidden','finaleObjective','leverObjective'].includes(message)||
          message==='findKey'&&searchClock>=hintDelay;
        if (hard && ['presence','warning','passing','rebound','chaseIntro','chaseRun','findKey','next','backtrack','opening'].includes(message)) text = '';
        const delayed=!authority()&&hostWatch.delayed&&!terminal(s.phase);
        ui.instruction(delayed?t('hotel.syncWaiting'):spectating()?t('hotel.spectating'):failure?'':text,delayed||spectating()||urgent&&!failure&&Boolean(text),!delayed&&['warning','passing','rebound','failed','chase'].includes(s.phase));
        const readyResult=resultReady(s.phase,attackClock,reducedMotion.matches);
        retry.hidden = !(s.phase==='failed'&&readyResult&&authority()&&!context.app.modal.isOpen());
        resultButton.hidden = !readyResult;
        if(readyResult&&!resultShown&&!context.app.modal.isOpen()&&!travel) resultShown=openResult();
      });
      const doorCamera=createDoorCamera();
      let cameraDt=0;
      hooks.on('player:before-update',(dt)=>{cameraDt=dt;});
      hooks.on('player:render', () => {
        if (!inHotel()) { doorCamera.reset(); return; }
        // Only the local third-person camera uses cutaway walls. Geometry and
        // collision state remain unchanged for movement and network peers.
        const peeking=closetCamera()==='peek';
        if(closetCamera()==='orbit'&&player.view.state.mode===3&&!player.photo.state.active){
          const at=outsideClosetCamera(localCloset,camera.position);camera.position.set(at.x,at.y,at.z);
          camera.lookAt(actor.position.x,actor.position.y+viewHeight()*.72,actor.position.z);
        }
        const watched=spectating()?spectatorTarget():null;
        const cameraActor=watched?.position??actor.position;
        const cameraHeight=watched?watched.avatarHeight*(1-.72*(watched.prone??0)):viewHeight();
        const thirdPerson=!receptionTerminal.active()&&(!spectating()||watched)&&player.view.state.mode===3&&!peeking&&!(watched&&player.photo.state.active);
        let pulling=false;
        if(thirdPerson)pulling=doorCamera.update(rooms,camera.position,{x:cameraActor.x,y:cameraActor.y+cameraHeight*.88,z:cameraActor.z},cameraDt,travel?.kind==='arrive'?travel.door:null);
        else doorCamera.reset();
        if(thirdPerson&&!player.photo.state.active&&keepCameraOutsideFurniture(rooms,camera.position))camera.lookAt(cameraActor.x,cameraActor.y+cameraHeight*.72,cameraActor.z);
        updateCutaway(rooms,camera.position,cameraActor,cameraHeight,thirdPerson,pulling);
        if (!receptionTerminal.active()&&!spectating()&&player.view.state.mode===2&&!peeking&&!player.view.isBodyFraming()) {
          const b=localRoom.bounds;
          camera.position.x=THREE.MathUtils.clamp(camera.position.x,b.minX+.12,b.maxX-.12);
          camera.position.z=THREE.MathUtils.clamp(camera.position.z,b.minZ+.12,b.maxZ-.12);
          camera.position.y=THREE.MathUtils.clamp(camera.position.y,.15,2.66);
          camera.lookAt(actor.position.x,actor.position.y+viewHeight()*.72,actor.position.z);
        }
        if (snapshot?.phase === 'chase-intro' && snapshot.time<2.5 && !reducedMotion.matches) {
          camera.position.y += Math.sin(clock*24)*.018;
        }
        if (snapshot?.phase === 'chase' && !reducedMotion.matches) {
          camera.position.y += Math.sin(clock*13)*.012;
          camera.position.x += Math.sin(clock*6.5)*.008;
        }
        if (snapshot?.phase === 'passing' && !reducedMotion.matches) {
          const strength = Math.max(0, 1 - Math.abs(threatPosition(snapshot, positions) - progressZ(localRoom.layout,actor.position)) / 5);
          camera.position.x += Math.sin(clock * 37) * 0.012 * strength;
          camera.position.y += Math.sin(clock * 29) * 0.009 * strength;
        }
        const yaw = player.firstPerson() ? player.view.state.yaw : actor.rotation.y;
        const pitch = player.firstPerson() ? player.view.state.pitch : 0;
        direction.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).normalize();
        resetHeldModels(lighter,pick,heldKey);lighterLight.intensity=0;
        if (pending?.prop || carryingItem()) {
          const hand = player.poseContext().rig?.rightHand;
          if (hand?.isObject3D) hand.getWorldPosition(handPosition);
          else handPosition.set(actor.position.x - Math.cos(yaw) * 0.24 + Math.sin(yaw) * 0.42, actor.position.y + 1.05, actor.position.z + Math.sin(yaw) * 0.24 + Math.cos(yaw) * 0.42);
          if(pending?.prop){
            heldLight.hide();const model=pending.prop==='K'?heldKey:pick;
            // No synthetic hand position for a precision tool. The grip must
            // stay attached to a real hand, with its shaft pointing into the lock.
            if(hand?.isObject3D){const {normal}=lockFrame(pending.target);placeHandTool(model,pending.prop,handPosition,normal.negate(),unlockTwist(pending.total-pending.time));}
          }else if(equipment.held==='F'){
            heldLight.update(handPosition,direction,beamOn());
            flashlight.position.copy(handPosition).addScaledVector(direction,.19);
            flashlight.target.position.copy(flashlight.position).addScaledVector(direction,6);
          }else{
            heldLight.hide();const model=equipment.held==='L'?lighter:pick;model.visible=true;model.position.copy(handPosition);model.rotation.set(0,yaw,0);
            if(equipment.held==='L'){const lit=equipment.ready()&&lighterFuel>0&&selectedCode==='L';lighter.userData.flame.visible=lit;lighterLight.position.copy(handPosition);lighterLight.position.y+=.1;lighterLight.intensity=lit?1.1*(.92+.08*Math.sin(clock*22)):0;}
          }
        } else heldLight.hide();
        const seen = new Set();
        remoteBeams.begin();
        for (const remote of remotes) {
          if (remote.action?.area !== HOTEL_AREA || isEliminated(snapshot,remote.id) || !(remote.action.hotelHeld||remote.action.hotelLight) || remote.action.hotelHidden) continue;
          const code=remote.action.hotelHeld||'F';
          if(code!=='F'&&!remote.rightHand?.isObject3D)continue;
          seen.add(remote.id);
          let prop=remoteLights.get(remote.id);
          if(prop&&prop.code!==code){prop.dispose();remoteLights.delete(remote.id);prop=null;}
          if(!prop){
            if(code==='F')prop=createFlashlight(scene);
            else{
              const model=code==='L'?lighterModel():code==='K'?keyModel():lockpickModel();scene.add(model);
              prop={update(position,dir,on,twist=0){if(code==='K'||code==='P'){placeHandTool(model,code,position,dir,twist);}else{model.visible=true;model.position.copy(position);model.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),dir);}if(code==='L')model.userData.flame.visible=on;},hide(){model.visible=false;},dispose(){disposeItem(model);}};
            }
            prop.code=code;remoteLights.set(remote.id,prop);
          }
          if(remote.rightHand?.isObject3D)remote.rightHand.getWorldPosition(handPosition);
          else handPosition.set(remote.position.x-Math.cos(remote.heading)*.24+Math.sin(remote.heading)*.42,remote.position.y+remote.avatarHeight*.65,remote.position.z+Math.sin(remote.heading)*.24+Math.cos(remote.heading)*.42);
          const pitch=code==='F'?(remote.action.hotelBeamPitch??0):0;
          const yaw=code==='F'?(remote.action.hotelBeamYaw??remote.heading):remote.heading;
          forward.set(Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
          const motion=remote.action.id==='hotel-reach'&&cleanReachMotion(remote.action.params);
          const age=Math.max(0,(performance.now()-(remote.actionAt??performance.now()))/1000);
          const time=reachTime(remote.action,age);
          let twist=0;
          if(motion?.mode==='unlock'&&motion.prop===code){
            if(time>=UNLOCK_CONTACT+.08){prop.hide();continue;}
            forward.fromArray(motion.normal).negate();twist=unlockTwist(time);
          }
          prop.update(handPosition,forward,code==='L'?remote.action.hotelLightDraw>=.94:remote.action.hotelBeam,twist);
          if(code==='F'&&remote.action.hotelBeam)remoteBeams.illuminate(handPosition,forward,remote.action.hotelBeamPower??1);
        }
        for (const [id, prop] of remoteLights) if (!seen.has(id)) {
          if (!remotes.some((remote) => remote.id === id)) { prop.dispose(); remoteLights.delete(id); }
          else prop.hide();
        }
      });
      context.onDispose(() => {
        returnLobby();
        receptionTerminal.dispose();
        hud.remove();
        disposeHotel(entrances.map(e => e.gate.frame),roomPalette);
        const resources=new Set([...warmMaterials,...Object.values(roomPalette)]);
        for(const material of [...resources])if(material.map)resources.add(material.map);
        for(const resource of resources)resource.dispose();
        flashlight.removeFromParent();
        flashlight.target.removeFromParent();
        flashlight.dispose();
        glowLight.removeFromParent();
        glowLight.dispose();
        heldLight.dispose();
        disposeItem(lighter);disposeItem(pick);disposeItem(heldKey);lighterLight.removeFromParent();lighterLight.dispose();
        for (const prop of remoteLights.values()) prop.dispose();
        remoteBeams.dispose();
        hotelLights.dispose();
        sound.dispose();
      });
      return { leave, restart };
    }
  };
}
