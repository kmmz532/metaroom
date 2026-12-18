# MetAI cognitive architecture

Status: proposed incremental migration; not a description of completed features.

## Principles
- ReAct: alternate decisions, validated execution and observations, not continuous verbose reasoning.
- Generative Agents: retrieve relevant experiences and maintain intentions across interruptions.
- Reflexion: retain verified outcomes and avoid repeated failures. Do not treat generated reasoning as observed fact.
- Small local models (270M–1.2B): bounded context, one decision per inference, no mandatory extra reflection call. Preserve optional thinking.
- Reuse existing navigation, action-plan, body, game adapter and brain worker. No duplicate movement engine.

## Contract
Game adapters expose perceived facts, available actions, current goal and execution outcomes. Never expose hidden key locations or correct unobserved doors. Player statements are attributed claims, not verified facts.
A decision request carries event, goal, state, perception, recent outcomes, allowed actions and a revision. The model selects one allowed action; the executor validates against current state. Distinguish selected, accepted, started, completed, failed, interrupted and stale. A rejected action must not be counted as successful. Rule-based fallback is explicitly identified.

## Decision output experiments

The experimental format setting selects free token, numbered choice or JSON prompting. These are prompt variants, not constrained decoding. The interpreter first accepts exact selections and explicit commitments, then tolerates prose containing exactly one distinct action reference. `survey` is an alias for `search`; explicit door inspection and shelter movement phrases map to their IDs. Use word/token boundaries, reject multiple different candidates, obvious negation/uncertainty, malformed structured replies and unavailable actions. A single textual reference is a heuristic, not proof of intent. Record the actual returned format and any rejection separately from the requested mode. The default decision trace is a compact view of inputs, outputs, interpretations and observed outcomes; full JSON remains separately viewable and copyable.

For danger decisions, record the selected shelter distance and shortest observed distance, without rewriting the model's choice or claiming that Euclidean distance proves reachability. Emergency movement remains rule-driven while inference runs. Night Hotel traces whether a shelter choice changes the target, matches the rule target, retains the rule target instead, becomes unavailable, or reaches an accepted hide interaction. An accepted hide interaction is not proof of survival. Normal exploration execution tracking remains a separate migration step.

## Memory and intentions
Working memory: current goal, current action, recent outcomes. Episodic memory: bounded session-local records with area/run scope, observed facts, action and outcome. Keep relevant records across rooms; invalidate room-specific coordinates on transition. Do not persist player conversations by default. Retrieve by scope, relevance and recency without requiring embeddings. Goals survive ordinary chat interruptions but are invalidated by explicit orders, danger or run reset as appropriate.

## Scheduling
Emergency reflexes never wait for inference. Explicit player messages preempt autonomous planning. Autonomous game inference has an independent fast (default), bounded or deep reasoning policy; urgent shelter selection always uses direct generation. A wall-clock deadline cancels the outstanding worker request without treating it as a GPU failure. Reject expired queued observations before generation and cancel active jobs when their room/run, danger, key state, companion availability or other execution preconditions change. Never apply an obsolete action simply to increase the acceptance count. Night Hotel can request a decision before the rule-based help delay, and a valid search/inspect choice may begin exploration early. Solo play excludes follow and keeps emergency/route handling rule-based. Replan on action completion, failure, meaningful new observations or goal invalidation; use a bounded idle interval for spontaneous interaction. Coalesce duplicate events, reject stale results, avoid starving exploration. Separate autonomous instructions from actual player messages. Keep natural conversation and action execution available together.

## Migration
1. Extract pure decision prompt and parser; test allowed choices and malformed output.
2. Introduce scoped memory and outcome tracking; integrate Night Hotel first.
3. Centralize inference scheduling and cancellation; retain goal across conversation.
4. Integrate Garden with the same contracts and social context.
5. Compare models using fixed scenarios: valid action rate, executed/completed rate, repeated failure rate, task completion, response latency and tokens/s. Include rule-only baseline and thinking on/off. Report actual device and quantization. No claims of improvement without measurements.

## References
- Yao et al., ReAct (ICLR 2023): https://arxiv.org/abs/2210.03629
- Park et al., Generative Agents (UIST 2023): https://arxiv.org/abs/2304.03442
- Shinn et al., Reflexion (NeurIPS 2023): https://arxiv.org/abs/2303.11366

These studies motivate the design; their results do not establish performance on MetAI's small browser models.
