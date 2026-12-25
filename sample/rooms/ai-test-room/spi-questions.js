// SPI3の出題傾向を参考にしたオリジナル練習問題。
// 公開されている過去問の転載ではなく、学習用に独自作成した100問。
const make = (id, category, question, choices, answer, explanation) => ({
  id, category, question, choices, answer, explanation
});

const questions = [];
const add = (...args) => questions.push(make(...args));

const vocabulary = [
  ['簡潔','短く要点がまとまっている','冗長','複雑','曖昧','不明',1,'簡潔は無駄がなく短くまとまっていること。'],
  ['懸念','心配して気にかけること','期待','納得','歓迎','推測',1,'懸念は先行きを心配すること。'],
  ['着手','仕事などに取りかかること','完了','中断','延期','放棄',1,'着手は実際に取りかかること。'],
  ['踏襲','前例ややり方を受け継ぐこと','刷新','放棄','独創','破棄',1,'踏襲は従来の方法などをそのまま受け継ぐこと。'],
  ['妥協','互いに譲り合って折り合うこと','対立','固執','拒絶','反発',1,'妥協は双方が譲り合い合意すること。'],
  ['顕著','はっきり目立っているさま','微妙','僅少','平凡','不明',1,'顕著は際立って明らかなこと。'],
  ['迅速','物事の進み方が非常に速いこと','慎重','緩慢','丁寧','複雑',1,'迅速は速やかに行うこと。'],
  ['普遍','広く全体に共通していること','特殊','限定','個別','例外',1,'普遍は広く行き渡り共通すること。'],
  ['把握','内容や状況をしっかり理解すること','誤解','放置','推測','無視',1,'把握は内容をつかみ理解すること。'],
  ['懇親','親しく交際すること','緊張','対立','疎遠','孤立',0,'懇親は親しく親睦を深めること。'],
  ['簡略','簡単にまとめること','詳細','複雑','拡張','精密',1,'簡略は簡単で簡潔にすること。'],
  ['貢献','社会や組織の役に立つこと','妨害','依存','批判','無関係',0,'貢献は役に立つこと、寄与すること。'],
  ['緩和','厳しさや程度をやわらげること','強化','悪化','固定','厳格',1,'緩和は程度をやわらげること。'],
  ['遂行','任務などを最後までやり遂げること','中断','回避','延期','放棄',1,'遂行は物事を成し遂げること。'],
  ['逸脱','本筋や決められた範囲から外れること','遵守','一致','継続','維持',1,'逸脱は基準や範囲から外れること。'],
  ['明瞭','はっきりしていて分かりやすいこと','不鮮明','曖昧','複雑','難解',1,'明瞭は明らかで分かりやすいこと。'],
  ['促進','物事の進行をうながすこと','抑制','停止','妨害','遅延',1,'促進は進みや発展をうながすこと。'],
  ['堅実','手堅く確実で危なげがないこと','大胆','軽率','安易','危険',1,'堅実は確実で危なげがないこと。'],
  ['抜本','根本に立ち返って改めること','表面的','部分的','一時的','局所的',1,'抜本的は根本から改めること。'],
  ['是正','悪い点を改め正しくすること','放置','悪化','維持','拡大',1,'是正は誤りや不適切な点を正すこと。']
];
vocabulary.forEach(([word, meaning, ...rest], i) => {
  const options = [meaning, ...rest.slice(0, 3)];
  const explanation = rest[5];
  add('vocab-' + i, '語句の意味', '「' + word + '」の意味として最も適切なものはどれか。', options, 0, explanation);
});

const antonyms = [
  ['拡大','縮小','増加','発展','拡張',0],['承認','拒否','許可','同意','賛成',0],
  ['需要','供給','注文','要望','要求',0],['具体','抽象','詳細','明確','現実',0],
  ['楽観','悲観','希望','期待','安心',0],['保守','革新','維持','保存','伝統',0],
  ['繁栄','衰退','発展','成長','成功',0],['過剰','不足','余分','超過','豊富',0],
  ['肯定','否定','賛成','容認','同意',0],['優勢','劣勢','有利','優位','強力',0]
];
antonyms.forEach(([word, answer, ...opts], i) => {
  add('antonym-' + i, '反意語', '「' + word + '」の反対の意味に最も近いものはどれか。', [answer, ...opts.slice(0, 3)], 0, '「' + word + '」と「' + answer + '」は反対の意味。');
});

const relations = [
  ['医師','病院','教師','学校','患者','教科書',1],
  ['種','植物','卵','鳥','巣','羽',1],
  ['時計','時間','温度計','温度','長さ','定規',1],
  ['小説','作家','建築物','建築家','大工','設計図',1],
  ['雨','傘','日光','日傘','帽子','風',1],
  ['大工','木材','料理人','食材','料理','皿',1],
  ['日本','円','アメリカ','ドル','国','紙幣',1],
  ['魚','水','鳥','空','羽','雲',1],
  ['種子','発芽','卵','孵化','成長','植物',1],
  ['編集者','本','指揮者','演奏','楽器','音楽',1]
];
relations.forEach(([a,b,c,d,e,f], i) =>
  add('relation-' + i, '二語の関係', '「' + a + '：' + b + '」と同じ関係になる組み合わせはどれか。', [c + '：' + d, c + '：' + e, f + '：' + d, d + '：' + c], 0, a + 'の関係と同じになるように、' + c + 'と' + d + 'の関係を考える。')
);

const arithmetic = [[17,8],[24,9],[36,7],[48,6],[125,25],[72,18],[96,12],[144,16],[225,15],[84,7]];
arithmetic.forEach(([a,b],i) => add('calc-' + i,'計算','' + a + ' ÷ ' + b + ' + 3 はいくつか。',[String(a/b+2),String(a/b+3),String(a/b+4),String(a/b+5)],1,'先に割り算を行う。' + a + ' ÷ ' + b + ' = ' + (a/b) + '、そこに3を足す。'));

const percentages = [[2400,15],[3600,25],[4800,20],[7500,12],[5200,30],[6400,15],[9000,35],[2500,8],[8400,25],[12000,18]];
percentages.forEach(([price,rate],i) => {
  const result = price * (100-rate)/100;
  const wrong = [result+100,result-100,result+200].map(Math.round);
  add('percent-' + i,'割合・損益','' + price.toLocaleString('ja-JP') + '円の商品を' + rate + '%引きで購入した。支払額はいくらか。',
    [result.toLocaleString('ja-JP')+'円',wrong[0].toLocaleString('ja-JP')+'円',wrong[1].toLocaleString('ja-JP')+'円',wrong[2].toLocaleString('ja-JP')+'円'],0,
    '割引後は元の' + (100-rate) + '%。' + price.toLocaleString('ja-JP') + ' × ' + (100-rate)/100 + ' = ' + result.toLocaleString('ja-JP') + '円。');
});

const speeds = [[40,2.5],[60,1.5],[72,2],[80,0.75],[50,3.2],[90,1.2],[48,2.5],[64,1.5],[75,2.4],[100,0.8]];
speeds.forEach(([speed,hours],i) => {
  const distance = speed*hours;
  add('speed-' + i,'速さ','時速' + speed + 'kmで' + hours + '時間進むと、何km進むか。',
    [distance+'km',(distance+10)+'km',(distance-10)+'km',(distance+20)+'km'],0,
    '距離 = 速さ × 時間。' + speed + ' × ' + hours + ' = ' + distance + 'km。');
});

const work = [[6,3],[8,8],[12,4],[10,5],[6,6],[15,10],[8,4],[12,6],[9,18],[20,5]];
work.forEach(([a,b],i) => {
  const days = a*b/(a+b);
  const opts = [days,days+1,days*2,days/2].map(v => Number.isInteger(v)?v:v.toFixed(2));
  add('work-' + i,'仕事算','Aは1人で' + a + '日、Bは1人で' + b + '日かかる仕事を、2人で行うと何日かかるか。',
    opts.map(v=>v+'日'),0,'1日あたりの仕事量を足す。1/' + a + ' + 1/' + b + ' = ' + (1/a+1/b) + '。全体を割ると' + days + '日。');
});

const probabilities = [[6,2],[8,3],[10,4],[12,5],[6,3],[20,7],[10,2],[12,4],[8,1],[20,5]];
probabilities.forEach(([total,favorable],i) => {
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  const fraction = (numerator, denominator) => {
    const divisor = gcd(numerator, denominator);
    return (numerator / divisor) + '/' + (denominator / divisor);
  };
  const answer=fraction(favorable,total);
  const wrongCandidates = [
    fraction(favorable + 1, total),
    fraction(favorable, total + 1),
    fraction(Math.max(1, favorable - 1), total),
    fraction(favorable, total - 1)
  ];
  const wrong = [...new Set(wrongCandidates.filter(value => value !== answer))].slice(0, 3);
  while (wrong.length < 3) {
    const candidate = fraction(favorable + wrong.length + 2, total + wrong.length + 3);
    if (candidate !== answer && !wrong.includes(candidate)) wrong.push(candidate);
  }
  add('prob-' + i,'確率','1から' + total + 'までの数字が1つずつ書かれたカードから1枚引く。' + favorable + '以下の数字を引く確率はどれか。',
    [answer,...wrong],0,'該当するカードは' + favorable + '枚、全体は' + total + '枚。確率は' + answer + '。');
});

const sets = [[40,22,18,10],[50,30,25,15],[60,35,28,13],[45,26,24,12],[80,42,38,20],[70,40,32,18],[55,31,29,15],[90,50,45,25],[100,62,48,30],[65,36,34,20]];
sets.forEach(([total,a,b,both],i) => {
  const neither=total-(a+b-both);
  add('set-' + i,'集合','' + total + '人のうち、Aを利用する人は' + a + '人、Bを利用する人は' + b + '人、両方を利用する人は' + both + '人。どちらも利用しない人は何人か。',
    [String(neither),String(neither+5),String(neither-5),String(neither+10)],0,
    '少なくとも一方を利用する人は' + a + ' + ' + b + ' − ' + both + ' = ' + (a+b-both) + '人。' + total + ' − ' + (a+b-both) + ' = ' + neither + '人。');
});

export const SPI_QUESTIONS = Object.freeze(questions.map(q => Object.freeze({
  ...q, choices: Object.freeze(q.choices)
})));

export function createSpiQuestionOrder(random = Math.random) {
  const ids = SPI_QUESTIONS.map((_, index) => index);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, 10);
}
