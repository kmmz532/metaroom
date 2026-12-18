// AIの仲間の名前と、呼び掛けの判定。DOM と three.js に依存しない
export function cleanCompanionName(value){return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,24):'';}

// 呼び掛けを読む。ほかの人がいる部屋では、「AI」と呼ばれた発言だけを仲間への言葉とみなす
const NAME = /(^|[^A-Za-zＡ-Ｚａ-ｚ])(AI|ＡＩ)(くん|ちゃん|さん)?(?![A-Za-zＡ-Ｚａ-ｚ])/i;
export function addressed(text, crowded, name='') {
  const plain=text.trim();
  const custom=cleanCompanionName(name);
  if(custom&&plain.toLowerCase().startsWith(custom.toLowerCase())){
    const rest=plain.slice(custom.length);
    if(/^(?:くん|ちゃん|さん|[、,，\s:：!！]|$)/.test(rest))return rest.replace(/^(くん|ちゃん|さん)?[、,，\s:：!！]*/,'').trim();
  }
  if (!crowded) return text;
  return NAME.test(text) ? text.replace(NAME, '$1').replace(/^[、,，\s:：!！]+|[、,，\s]+$/g, '') : null;
}
