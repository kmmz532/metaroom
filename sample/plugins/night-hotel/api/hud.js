export function createHorrorInstruction(hint, guide) {
 const urgentText = guide.querySelector('p');
 const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
 return (text, urgent = false, danger = false) => {
  setText(hint, urgent ? '' : text);
  setText(urgentText, urgent ? text : '');
  guide.hidden = !urgent || !text;
  guide.dataset.danger = String(danger);
  hint.parentElement.dataset.danger = String(danger);
 };
}
