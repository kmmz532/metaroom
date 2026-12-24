# 現行カタログ（V2-02、2026-12-24再計測）

再計測は `npm run v2:catalog`（`scripts/v2-catalog.mjs`）。規模はJS/MJSのみで、
前回（2026-12-22）とは数え方が明示されていなかったため、行数の単純比較はしない。

## 規模（JS/MJSのみ）

| 場所 | ファイル | 行数 |
| --- | ---: | ---: |
| src | 222 | 32,792 |
| src/plugins | 85 | 14,386 |
| src/world | 16 | 1,679 |
| sample | 283 | 44,082 |
| sample/rooms | 96 | 21,414 |
| sample/plugins | 89 | 11,984 |

## Hook一覧（使用119種、登録済み118種）

使用数は src+sample の hooks.on/emit/filter/guard/check/applyFilters 出現数。

| Hook | 使用数 |
| --- | ---: |
| frame | 39 |
| multiplayer:send | 24 |
| simulation:tick | 18 |
| input:move | 14 |
| multiplayer:event | 13 |
| render:frame | 10 |
| render:rate | 10 |
| multiplayer:receive-action | 9 |
| look:rotate | 8 |
| multiplayer:action | 8 |
| player:render | 8 |
| floor:surface | 7 |
| input:command | 7 |
| player:before-update | 7 |
| player:pose-context | 7 |
| player:update | 7 |
| player:remote-pose-context | 6 |
| dialog:open | 5 |
| escape | 5 |
| input:primary-start | 5 |
| player:stand | 5 |
| action:find | 4 |
| input:keydown | 4 |
| multiplayer:leave | 4 |
| multiplayer:remote-visible | 4 |
| photo:change | 4 |
| player:head-look | 4 |
| player:low-clearance | 4 |
| player:seated | 4 |
| player:speed-selection-enabled | 4 |
| player:stand-from-prone | 4 |
| view:arms | 4 |
| view:avatar | 4 |
| view:override | 4 |
| avatar:appearance | 3 |
| avatar:change | 3 |
| camera:update | 3 |
| chat:send | 3 |
| keys:change | 3 |
| multiplayer:footstep | 3 |
| multiplayer:remotes | 3 |
| multiplayer:send-action | 3 |
| player:colliders | 3 |
| player:crouch-depth | 3 |
| player:crouch-speed | 3 |
| player:height | 3 |
| player:posture | 3 |
| player:seat-occupied | 3 |
| player:speed | 3 |
| player:walking | 3 |
| portal:enter | 3 |
| action:enabled | 2 |
| avatar:custom | 2 |
| avatar:customize | 2 |
| chat:input | 2 |
| chat:receive | 2 |
| chat:render | 2 |
| chat:suggestions | 2 |
| daylight:change | 2 |
| hotel:light-command | 2 |
| input:alt-click | 2 |
| input:cancel | 2 |
| input:primary-end | 2 |
| input:sprint | 2 |
| look:enabled | 2 |
| menu:items | 2 |
| menu:movement-key | 2 |
| menu:open | 2 |
| menu:relock | 2 |
| modal:change | 2 |
| multiplayer:screen | 2 |
| multiplayer:state-received | 2 |
| object:material | 2 |
| object:move | 2 |
| photo:start | 2 |
| player:expression-items | 2 |
| player:footstep | 2 |
| player:sit | 2 |
| player:stood | 2 |
| player:swing | 2 |
| player:swing-click | 2 |
| render:key | 2 |
| room:visible | 2 |
| settings:debug | 2 |
| world-link:leave | 2 |
| action:accept | 1 |
| action:select | 1 |
| ai-companion:expression | 1 |
| ball:bounce | 1 |
| dialog:close | 1 |
| frame:hitch | 1 |
| gamepad:connect | 1 |
| input:interact-click | 1 |
| lamp:change | 1 |
| multiplayer:names | 1 |
| multiplayer:send-to | 1 |
| object:place | 1 |
| object:remove | 1 |
| photo:render | 1 |
| player:lie-down | 1 |
| player:supports | 1 |
| plugin:ready | 1 |
| plugin:unload | 1 |
| portal:failed | 1 |
| portal:use | 1 |
| registry:keybind | 1 |
| registry:object | 1 |
| render:camera | 1 |
| room:enter | 1 |
| room:leave | 1 |
| screen:show-url | 1 |
| screen:url | 1 |
| settings:quality | 1 |
| settings:sections | 1 |
| shader:source | 1 |
| top-bar:buttons | 1 |
| vr:change | 1 |
| world-link:arrive | 1 |
| world-link:url | 1 |

## 共有State

- 宣言形 `shared.value` 呼び出し: 12件
- 手書き `shared.define` 呼び出し: 0件（なし）

## 大きいファイル（上位10）

| ファイル | 行数 |
| --- | ---: |
| sample/plugins/night-hotel/index.js | 1,946 |
| sample/rooms/ai-test-room/casino.js | 1,601 |
| sample/rooms/ai-test-room/network-lab.js | 1,580 |
| sample/rooms/night-hotel/index.js | 1,366 |
| src/player/player.js | 1,060 |
| src/plugins/screen/surface.js | 1,045 |
| sample/plugins/ai-companion/index.js | 1,042 |
| sample/rooms/which-shoji/index.js | 1,036 |
| sample/plugins/which-shoji/index.js | 1,003 |
| src/plugins/multiplayer/multiplayer.js | 969 |

## package exports

- `.`
- `./plugins/*.js`
- `./plugins/*`
- `./*`
- `./world`
- `./plugin-host`
- `./plugin-group`
- `./default-avatars`


## 取得量（2026-12-24、配信実測）

`https://kmmz.jp/metaroom/` の配信物（Last-Modified 2026-12-24 03:57 GMT、
キャッシュ回避クエリ付き）をgzipで取得した実測。アバターVRM・画像等の
アセットと、操作可能までの時間は含まない。

| 配信物 | 生バイト | gzipバイト |
| --- | ---: | ---: |
| metaroom.min.js（全部入り） | 1,826,745 | 560,924 |
| metaroom-core.min.js（軽い版） | 1,523,206 | 465,781 |
| metaroom.min.css | 41,365 | 9,429 |
| metaroom-default-avatars.min.js | 556 | 389 |
| Sample初期JS（assets/index-*.js） | 1,990,372 | 742,825 |
| Sample初期CSS（assets/index-*.css） | 102,647 | 25,077 |

全部入りと軽い版の差はgzipで約95kB（既定プラグイン一式）。
Sample初期JSは全部入りscript版よりgzipで約182kB大きい（部屋・展示を含むため）。

## 所見

- Hookの正本は `src/hook-names.js`（登録118種）。使用119種（動的生成の `registry:<種類>` を含む）で、未登録の使用は無いことを
  `test/v2-catalog.test.mjs` で固定する。
- 結合の中心は引き続き描画（frame 39）と同期（multiplayer:send 24）。
  simulation:tick（18）とinput:move（14）が前回より増えた。
- 共有Stateは宣言形 `shared.value` が12件、手書き `shared.define` の
  直接呼び出しは0件。残りはvideo-playerが `define` を受け渡す形のみ。
- src/worldは1,679行と小さく契約層として健全。大きいのはsample側の
  ゲーム・部屋（night-hotel 1,946行、casino 1,601行、network-lab 1,580行）と
  player.js（1,060行）、screen/surface.js（1,045行）。
- 未計測: 実行負荷の内訳（フレーム時間p50/p95、draw calls）、
  操作可能までの時間、メモリ。debugの計測で実ブラウザで取る。
