// Going through the inn's entrance: walk up, take hold of the door, slide it open and pass the curtain.
// On the other side the same door closes behind the visitor.
//
//   const passage = createPassage({ walkTo, reach, sound })
//   portal.add({ ..., prepare: passage.leave(entrance, approach, through), finish: passage.arrive(entrance, target) })
//     entrance() returns the door (rooms/which-shoji/entrance.js), or null while it is not built
const REACH_SECONDS = .27, OPEN_SECONDS = .95;

export function createPassage({ walkTo, reach, sound }) {
  let phase = '', time = 0;
  const enter = next => { phase = next; time = 0; };
  return {
    // Keep the frame loop alive during reach/open too; otherwise the door animation never advances in idle rendering.
    walking: () => Boolean(phase),
    leave: (entrance, approach, through) => dt => {
      const door = entrance();
      if (!door) { enter(''); return true; }
      if (!phase) enter('approach');
      time += dt;
      if (phase === 'approach') {
        if (walkTo(approach, dt)) { enter('reach'); reach(door.handle); }
      } else if (phase === 'reach') {
        if (time >= REACH_SECONDS) { enter('open'); door.slide(true); sound(approach); }
      } else if (phase === 'open') {
        if (time >= OPEN_SECONDS) { enter('through'); door.brush(); }
      } else if (walkTo(through, dt)) {
        enter(''); door.slide(false, { snap: true });
        return true;
      }
      return false;
    },
    arrive: (entrance, target) => dt => {
      const door = entrance();
      if (phase !== 'arrive') { enter('arrive'); door?.slide(true, { snap: true }); door?.brush(); }
      if (!walkTo(target, dt)) return false;
      enter('');
      if (door) { door.slide(false); sound(target); }
      return true;
    }
  };
}
