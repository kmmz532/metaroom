// The guest register and the result, in the frames the hotel uses.
import { HORROR_DIFFICULTIES, horrorTiming, modeTable, resultActions, resultBody, slotGrid, tabbedView, element } from '../night-hotel/api/index.js';
import { formatDuration } from '../night-hotel/results.js';
import { roomKanji, roomNumber } from '../../rooms/which-shoji/layout.js';
import { shojiCheckpoints } from './game.js';

const roomName = (index) => `${roomKanji(index)}（${roomNumber(index)}）`;

// select(mode), resume(room, seed): null while the visitor may not change the run.
export function ledgerView(tab, { t, difficulty, saves, select, resume, open }) {
  const tabs = [['mode', t('sample.shoji.difficulty')], ['slots', t('sample.shoji.checkpoints')], ['guide', t('sample.shoji.ledger.guide')]];
  const view = tabbedView({ id: 'which-shoji-ledger', label: t('sample.shoji.ledger'), tabs, selected: tab, onSelect: open });
  const note = (text) => element('p', { text });
  if (tab === 'mode') {
    const rows = {
      warning: (mode) => t('sample.shoji.difficulty.seconds', { count: horrorTiming[mode].warning }),
      wrong: (mode) => t('sample.shoji.difficulty.wrong.' + mode),
      stamina: (mode) => t('sample.shoji.difficulty.stamina.' + mode),
      saves: (mode) => t('sample.shoji.difficulty.saves', { count: shojiCheckpoints(mode).length })
    };
    view.panel.append(note(t(select ? 'sample.shoji.difficulty.lead' : 'sample.shoji.ledger.locked')), modeTable({
      modes: HORROR_DIFFICULTIES, current: difficulty, onSelect: select,
      title: (mode) => t('sample.shoji.difficulty.' + mode),
      state: (mode) => t(mode === difficulty ? 'sample.shoji.difficulty.current' : 'sample.shoji.difficulty.select'),
      rows: Object.entries(rows).map(([key, text]) => [t('sample.shoji.difficulty.row.' + key), text])
    }));
  } else if (tab === 'slots') {
    view.panel.append(note(t(resume ? 'sample.shoji.checkpoints.lead' : 'sample.shoji.ledger.locked')), slotGrid(shojiCheckpoints(difficulty).map((room) => ({
      title: roomKanji(room - 1), disabled: !resume || saves[room] === undefined, run: () => resume(room, saves[room]),
      note: roomNumber(room - 1) + ' ' + t(saves[room] === undefined ? 'sample.shoji.checkpoints.empty' : 'sample.shoji.checkpoints.resume')
    }))));
  } else {
    view.panel.append(element('dl', { className: 'which-shoji-guide', children: ['door', 'crest', 'key', 'procession', 'listener', 'chase'].flatMap((key) => [
      element('dt', { text: t('sample.shoji.guide.' + key) }), element('dd', { text: t(`sample.shoji.guide.${key}.text`) })
    ]) }));
  }
  return view;
}

// failure: { room, reason } of this visitor, or null after an escape. actions: those of resultActions().
export function shojiResultView(run, failure, { t, actions, note }) {
  const body = resultBody({
    lead: t(failure ? 'sample.shoji.result.reached' : 'sample.shoji.result.escaped'),
    title: failure ? roomKanji(failure.room) : t('sample.shoji.exit'),
    cause: failure ? t('sample.shoji.cause.' + failure.reason) : '',
    metrics: [[t('sample.shoji.result.time'), formatDuration(run.elapsed * 1000)], [t('sample.shoji.result.mistakes'), t('sample.shoji.result.count', { count: run.mistakes })]],
    details: [
      [t('sample.shoji.difficulty'), t('sample.shoji.difficulty.' + run.difficulty)],
      ...(run.start ? [[t('sample.shoji.result.start'), roomName(run.start)]] : []),
      [t('sample.shoji.result.rooms'), run.next - run.start],
      ...[['keys', run.keys], ['survived', run.survived], ['wards', run.wards]].filter(([, value]) => value > 0).map(([key, value]) => [t('sample.shoji.result.' + key), value])
    ]
  });
  if (actions.length || note) body.append(resultActions(actions, note));
  return body;
}
