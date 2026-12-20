# Networking and Authority Research

## Roblox：Server Authority と Network Ownership
Robloxの公開資料ではClient-Serverを基本モデルとし、Server AuthorityではServerがゲーム状態の権威を持つ。一方、物理計算はNetwork OwnershipによりPart / AssemblyごとにClientまたはServerへ割り当てられる。Client所有の物理は低遅延で反応でき、Server負荷も分散できるが、Client側の結果を信頼するリスクがある。Server Authorityの説明ではClient予測と誤差時のRollback / Resimulationも扱う。

MetaRoomへの示唆：
- Authorityをワールド全体だけに固定せず、状態や相互作用する物理まとまりごとに配置する考え方は参考になる。
- 物理AuthorityはObject単位の独立性だけでは足りず、Joint / Contact / Assembly等の相互作用範囲を考慮する。
- Client予測は操作感のために行い、確定状態と分離する。
- 静的建築物は常時同期せず、共有コンテンツとしてローカルにロードする設計と相性がよい。

そのまま採用しない点：Robloxは中央Serverを基本とするプラットフォームであり、LocalWorldServer・P2P・任意Remote Runtimeを組み合わせるMetaRoomとは異なる。RobloxのNetwork OwnershipをMetaRoomの分散Authorityと同一視しない。

出典：
- [Roblox Network ownership](https://create.roblox.com/docs/physics/network-ownership)
- [Roblox Server authority model](https://create.roblox.com/docs/projects/server-authority)
- [Roblox Client-server runtime](https://create.roblox.com/docs/projects/client-server)
- [Roblox Physics](https://create.roblox.com/docs/physics)

## VRChat：Object Ownership
VRChatではNetworked GameObjectごとにOwnerが存在し、同期変数を変更・送信する権限に関係する。Ownerは動的に移譲でき、退出時の再割当ても説明される。同期変数・Event・Ownershipは異なる概念である。

MetaRoomへの示唆：
- Object単位の操作権限とワールド全体のAuthorityを区別する。
- 家具を掴む・移動する操作ではOwnership移譲やロックを検討する。
- Owner退出時の再割当て、途中参加者への現在状態配信、競合を仕様化する。

注意：VRChatのInstance Master / Object OwnerはMetaRoomのAuthorityと完全に同じ概念ではない。

出典：
- [VRChat Networking](https://creators.vrchat.com/worlds/udon/networking/)
- [VRChat Object Ownership](https://creators.vrchat.com/worlds/udon/networking/ownership/)

## Authority移譲で検討する項目
- 現AuthorityのIDと世代番号（epoch / generation）
- 新AuthorityへのSnapshot、State Version、乱数生成状態の引き継ぎ
- 移譲中のCommandの保留・拒否・再送方針
- 古いAuthorityから遅れて届く更新の拒否
- 離脱・クラッシュ・ネットワーク分断の区別
- Lease / timeout利用時の時計ずれ
- 永続化済み状態と揮発状態の復元範囲

## MetaRoomでの実験案
1. 共有家具をObject単位で操作権限移譲する。
2. 接触する複数Objectを同一Authorityにまとめる。
3. Owner切断中に操作が発生した場合を試す。
4. P2Pホスト、LocalWorldServer、RemoteWorldServerで同じCommand契約を使えるか確認する。
5. 不正Clientが位置・速度・所有権を偽装した場合の影響を評価する。

未解決：Authorityの最小粒度、移譲プロトコル、物理相互作用範囲の再割当て、Client Authorityを許容するデータ分類。