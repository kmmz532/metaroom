# 現行カタログ（V2-02、2026-12-22計測）

## 規模

| 場所 | ファイル | 行数 |
| --- | ---: | ---: |
| src | 196 | 27,678 |
| src/plugins | 73 | 11,554 |
| src/world | 14 | 1,296 |
| sample | 177 | 30,671 |
| sample/rooms | 90 | 19,881 |
| sample/plugins | 79 | 10,021 |

## Hook一覧（当時109種）

使用数は src+sample の hooks.on/emit/filter/guard/check/applyFilters 出現数。
上位は frame（31）、multiplayer:send（24）で、描画と同期が結合の中心。

| Hook | 使用数 |
| --- | ---: |
| frame | 31 |
| multiplayer:send | 24 |
| multiplayer:event | 11 |
| simulation:tick | 10 |
| multiplayer:receive-action | 9 |
| render:frame | 8 |
| player:render | 8 |
| render:rate | 8 |
| look:rotate | 8 |
| multiplayer:action | 8 |
| input:command | 7 |
| input:move | 7 |
| floor:surface | 7 |
| player:pose-context | 6 |
| player:remote-pose-context | 6 |
| player:before-update | 6 |
| player:update | 6 |
| player:stand | 5 |
| photo:change | 4 |
| action:find | 4 |
| input:keydown | 4 |
| player:speed-selection-enabled | 4 |
| player:low-clearance | 4 |
| dialog:open | 4 |
| input:primary-start | 4 |
| player:stand-from-prone | 4 |
| view:avatar | 4 |
| view:override | 4 |
| view:arms | 4 |
| multiplayer:leave | 4 |
| keys:change | 3 |
| escape | 3 |
| player:crouch-speed | 3 |
| player:speed | 3 |
| player:crouch-depth | 3 |
| avatar:appearance | 3 |
| player:posture | 3 |
| player:seated | 3 |
| player:seat-occupied | 3 |
| player:height | 3 |
| player:walking | 3 |
| camera:update | 3 |
| multiplayer:footstep | 3 |
| multiplayer:remotes | 3 |
| multiplayer:remote-visible | 3 |
| multiplayer:send-action | 3 |
| modal:change | 2 |
| menu:open | 2 |
| menu:relock | 2 |
| menu:movement-key | 2 |
| action:enabled | 2 |
| portal:enter | 2 |
| player:sit | 2 |
| player:expression-items | 2 |
| avatar:custom | 2 |
| avatar:customize | 2 |
| avatar:change | 2 |
| player:swing | 2 |
| player:swing-click | 2 |
| input:alt-click | 2 |
| input:primary-end | 2 |
| look:enabled | 2 |
| player:footstep | 2 |
| player:supports | 2 |
| input:sprint | 2 |
| photo:start | 2 |
| menu:items | 2 |
| area:visible | 2 |
| object:material | 2 |
| chat:input | 2 |
| daylight:change | 2 |
| settings:debug | 2 |
| multiplayer:screen | 2 |
| chat:receive | 2 |
| chat:send | 2 |
| multiplayer:state-received | 2 |
| object:move | 2 |
| world-link:leave | 2 |
| hotel:light-command | 2 |
| shader:source | 1 |
| settings:quality | 1 |
| frame:hitch | 1 |
| plugin:ready | 1 |
| plugin:unload | 1 |
| action:select | 1 |
| input:interact-click | 1 |
| action:accept | 1 |
| player:surfaces | 1 |
| player:colliders | 1 |
| player:lie-down | 1 |
| photo:render | 1 |
| render:camera | 1 |
| object:place | 1 |
| object:remove | 1 |
| registry:object | 1 |
| ball:bounce | 1 |
| chat:render | 1 |
| chat:suggestions | 1 |
| gamepad:connect | 1 |
| multiplayer:names | 1 |
| multiplayer:send-to | 1 |
| portal:use | 1 |
| screen:url | 1 |
| render:key | 1 |
| vr:change | 1 |
| world-link:url | 1 |
| world-link:arrive | 1 |
| ai-companion:expression | 1 |
| lamp:change | 1 |

## 所見

- Hookは当時109種あり、名前の一覧が1箇所になかった。現在は `src/hook-names.js` が正本で、未登録名は警告され、src+sampleの使用名が一覧に載っていることはテストで固定する（`registry:<種類>` は動的生成のため種類名は対象外）。
- 共有Stateの define は少なく、状態の多くは各Plugin/Roomが個別に持つ。WorldRuntimeへの移行は展示単位で進んでいる。
- src/world は1,296行と小さく、契約層としては健全。太いのは sample/rooms と src/plugins。
- 未計測: 実行負荷（フレーム時間の内訳）、取得量（初期ロードのバイト数）。debugの計測で別途取る。
