// 操作を断るときの戻り値。code は翻訳前の理由
export class Refusal {
  constructor(code) { this.code = code; }
}
export const refuse = (code) => new Refusal(code);
