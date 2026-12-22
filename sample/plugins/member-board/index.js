// 参加者一覧。自分・マルチプレイの参加者・AIの仲間を、看板などへ書き出す。
// 一覧が変わったときだけ draw(rows) を呼ぶ。visible() が false の間は調べない。
//
// options
//   draw(rows): 行の配列を受け取って描く / visible(): 書き出すか（既定は常に）
export default function memberBoard({ draw, visible = () => true }) {
  return {
    id: 'member-board',
    optional: ['multiplayer', 'ai-companion'],
    setup(context) {
      let last = '';
      // This only updates a DOM/signboard view; it does not require a WebGL frame.
      context.hooks.on('simulation:tick', () => {
        if (!visible()) return;
        const mp = context.plugin('multiplayer', { optional: true });
        const ai = context.plugin('ai-companion', { optional: true })?.participant();
        const members = mp?.isConnected() ? mp.members().map((id) => mp.memberLabel(id)) : [];
        const rows = [`参加者: ${1 + members.length + Number(Boolean(ai))}`, 'You', ...members];
        if (ai) rows.push(`${ai.name} (AI)`);
        const key = JSON.stringify(rows);
        if (key === last) return;
        last = key;
        draw(rows);
      }, { active: () => false });
    }
  };
}
