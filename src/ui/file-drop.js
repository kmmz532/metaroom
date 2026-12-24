// ファイルの選択とドラッグ＆ドロップを受け付ける。onFiles には File の一覧（FileList）を渡す

// ファイル選択の input。選択後は値を空にし、同じファイルをもう一度選べるようにする
export function bindFileInputs(inputs, onFiles) {
  for (const input of inputs) {
    input.addEventListener('change', () => {
      onFiles(input.files);
      input.value = '';
    });
  }
}

// ウィンドウへのドロップ。ドラッグ中は overlay の hidden クラスを外して案内を表示する
export function bindFileDrop({ overlay, onFiles, target = window }) {
  let depth = 0;
  const hide = () => {
    depth = 0;
    overlay?.classList.add('hidden');
  };
  const handlers = {
    dragenter: (e) => { e.preventDefault(); depth++; overlay?.classList.remove('hidden'); },
    dragleave: (e) => { e.preventDefault(); if (--depth <= 0) hide(); },
    dragover: (e) => e.preventDefault(),
    drop: (e) => { e.preventDefault(); hide(); if (e.dataTransfer?.files) onFiles(e.dataTransfer.files); }
  };
  for (const [type, handler] of Object.entries(handlers)) target.addEventListener(type, handler);
  // 戻り値は解除用（プラグインを外したときに受け付けも止める）
  return () => {
    for (const [type, handler] of Object.entries(handlers)) target.removeEventListener(type, handler);
    hide();
  };
}
