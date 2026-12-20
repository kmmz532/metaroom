# Replication and Synchronization Research

## StateとEvent：Unity Netcode
Unityの資料では、RPCは一度きりの通知・Event、NetworkVariableは後から参加したClientにも現在値を渡す永続Stateに向くと整理される。

MetaRoomへの応用：
- ドアが開いている、はState。途中参加者にも現在値が必要。
- ドアを開ける音、はEvent。途中参加者に過去の音を再生する必要は通常ない。
- エモート開始はEventで通知できるが、途中参加者が再生中状態を復元するには現在のAnimation Stateも必要。
- Eventだけで永続状態を表現しない。Stateだけで一度きりの演出を表現しない。

出典：[Unity RPC vs NetworkVariable](https://docs.unity.cn/Packages/com.unity.netcode.gameobjects%402.6/manual/learn/rpcvnetvar.html)

## Reliable / Unreliable
Unity NetcodeはRPCの信頼性を選択できる。Reliableは再送コストを伴う一方で到達を保証し、Unreliableは欠落を許容できる一時情報に向く。

候補：
- 所有権移譲、アイテム移転、ドア状態確定：Reliable / 再試行可能なCommand。
- Avatarの高頻度位置・姿勢：最新値が古い値に優先するUnreliable更新。
- パーティクルや一時効果：欠落しても状態が壊れないならUnreliable。
- 欠落時に状態が破綻するかで決める。

出典：[Unity Reliability](https://docs.unity.cn/Packages/com.unity.netcode.gameobjects%402.6/manual/advanced-topics/message-system/reliability.html)

## VRChat：Continuous / Manual Sync
VRChatは頻繁に変化する値向けのContinuous Syncと、重要だが更新頻度の低い値向けのManual Syncを提供する。Late Joinerには同期変数の最新状態が届く。固定経路を移動する物体は毎回座標を送らず、初期位置・速度・出発時刻から再現できる例も示す。

MetaRoomへの応用：
- 高頻度状態と低頻度状態を別経路にする。
- 決まった動きは初期条件と時刻から再現する。
- Late Join向けにSnapshotと以後のEventを組み合わせる。
- VRChat固有の帯域上限をMetaRoomの目標値として流用しない。

出典：[VRChat Network Variables](https://creators.vrchat.com/worlds/udon/networking/variables/)、[Networking Specs](https://creators.vrchat.com/worlds/udon/networking/network-details/)

## Godot：同期対象と可視性
Godot MultiplayerSynchronizerはAuthorityから指定プロパティを同期し、Visibility Filter等でPeerごとに対象を制限できる。Object / Resource参照をそのまま同期するのではなく、対応する値や構成を同期する。

MetaRoomへの応用：Room、距離、視界、権限、関心対象で同期対象を絞る。Object参照やクラスインスタンスではなくIDとデータ契約で状態を表す。

出典：[Godot MultiplayerSynchronizer](https://docs.godotengine.org/en/stable/classes/class_multiplayersynchronizer.html)

## Unreal：Replication Graph
Unreal Replication Graphは、多数のActorとClientがいる場合に、各Actorが各Client向け更新を個別に判定する負荷を減らすため、Graph Nodeで候補リストを構築・再利用する。

MetaRoomへの応用：
- Entity数×Client数の全組み合わせを毎Frame走査する設計を避ける。
- Room / Region / Spatial Cell / Interest GroupからPeerごとの候補を絞る。
- 小規模ワールドでは単純な方式を維持し、測定で必要になったら導入する。

出典：[Unreal Replication Graph](https://dev.epicgames.com/documentation/en-us/unreal-engine/replication-graph-in-unreal-engine)

## 同期分類案
| 分類 | 例 | 途中参加 | 配信候補 |
| --- | --- | --- | --- |
| 永続State | ドア、家具位置、所有権 | 現在値が必要 | Snapshot / Delta |
| 一時Event | 音、粒子、クリック演出 | 原則不要 | Event |
| 高頻度Transient State | Avatar位置・姿勢 | 最新値から開始 | Unreliable Delta + 補間 |
| 再現可能な動作 | 共通エモート、固定経路 | 開始時刻等 | ID / Version / Params |
| Seed生成 | まばたき、微細な揺らぎ | Seedと生成位置 | Seed / Generator Version |
| カスタム表現 | ボーン、IK | 必要な現在値 | 必要部位のDelta |

未解決：Snapshot/Event Log保持期間、Reliable/Unreliableの表現、Peer別Interest Management、帯域予算、差分圧縮、Late Join整合性。