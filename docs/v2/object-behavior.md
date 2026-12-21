# Object Behavior

> Status: Design direction for MetaRoom v2. This document describes intended architecture and illustrative API shapes; it does not define an implemented or stable public API.

## Goal

An object's properties and object-specific behavior should be discoverable together.

A developer inspecting an object definition should be able to understand, without searching through a central collection of type checks:

- what shape and collision behavior the object has;
- what state it owns;
- how an actor can interact with it;
- which conditions enable or prevent that interaction;
- how the object responds to relevant lifecycle or state events.

MetaRoom should take inspiration from Minecraft's block behavior model: a block type can define behavior such as use handling and selection shape, while the game engine provides the shared execution environment.

The goal is not to copy Minecraft's API or class hierarchy. The useful principle is to keep object-specific behavior close to the object definition and keep generic execution in the runtime.

## Core principle

**Keep definitions and behavior close; keep shared execution in the runtime.**

Object definitions describe object-specific properties and behavior. The World Runtime provides common mechanisms for detecting, validating, executing, storing, and synchronizing that behavior.

This avoids two extremes:

- A central runtime filled with branches such as `if (object.type === "switch")`, `if (object.type === "door")`, and so on.
- Every object independently implementing input handling, collision queries, authority checks, persistence, or network synchronization.

## Object definition

An object definition may describe both declarative properties and behavior.

For example, the following is an illustrative design sketch, not a current MetaRoom API:

```js
const switchType = {
  collider: box(0.2, 0.2, 0.1),

  initialState: {
    powered: false
  },

  onInteract({ state, actor }) {
    state.powered = !state.powered;
  }
};
```

The definition keeps the switch's physical shape, initial state, and interaction behavior together. A developer can understand the switch by reading one definition.

A door or chair could follow the same pattern while defining different behavior:

```js
const doorType = {
  initialState: {
    opened: false
  },

  onInteract({ state, actor }) {
    state.opened = !state.opened;
  }
};

const chairType = {
  onInteract({ actor }) {
    actor.sit();
  }
};
```

These examples only communicate the design direction. Exact callback arguments, state mutation rules, and actor APIs remain undecided.

## Interaction model

For 3D objects, prefer a semantic interaction concept such as `onInteract` over an input-device-specific callback such as `onClick`.

An interaction represents the intent to use an object, not the physical input that produced that intent. The same object behavior should be reusable across:

- mouse and pointer input;
- touch input;
- keyboard or gamepad input;
- VR controllers and other tracked input;
- AI-controlled actors;
- authorized scripts or gameplay systems.

Input adapters translate device-specific input into a common interaction request. The object should not need separate behavior for each device.

### Interaction eligibility

Whether an interaction is allowed should be distinguishable from what happens after it is accepted.

An optional predicate could express object-specific conditions:

```js
const chestType = {
  canInteract({ actor, state }) {
    return !state.locked;
  },

  onInteract({ actor, state }) {
    state.opened = !state.opened;
  }
};
```

Here, `canInteract` is an illustrative name, not a finalized API. Runtime-level checks such as reachability, line of sight, permissions, and authority must still be enforced by the runtime. An object callback must not be able to bypass those checks.

## Responsibilities

### Object definition

An object definition is responsible for describing object-specific information, as needed:

- geometry, collider, and interaction shape;
- initial state and object-specific state;
- interaction eligibility;
- interaction behavior;
- object-specific lifecycle or state-change behavior;
- optional presentation hints or other object-specific metadata.

Not every object needs every hook. Prefer a small set of meaningful capabilities over requiring boilerplate methods on every object.

### World Runtime

The runtime owns the shared execution pipeline:

- detecting interaction targets;
- applying distance, reachability, and occlusion checks;
- normalizing input from different devices and actors;
- checking permissions and execution authority;
- validating and applying state changes;
- persisting state where applicable;
- replicating authoritative changes to other clients;
- managing object lifecycle and callback execution.

The runtime should define when and under what authority callbacks execute. Object callbacks describe game-specific behavior; they should not independently reimplement the runtime's security, networking, or spatial rules.

## State and synchronization

Object state is logically owned by the object, but its authoritative storage and synchronization are runtime responsibilities.

The illustrative direct mutation in the examples (`state.powered = !state.powered`) must not be interpreted as a decision that arbitrary local mutation is safe or that it automatically synchronizes.

The eventual API must define:

- whether callbacks receive mutable state, an immutable snapshot, or a transaction/context;
- how state changes are validated and committed;
- which side is authoritative for each kind of object;
- how concurrent interactions and stale state are handled;
- how changes are persisted and replicated;
- how failed or rejected changes are reported.

These details should be designed together with the World Runtime and networking/authority model, rather than hidden inside each object implementation.

## Object-oriented organization without unnecessary abstraction

Keeping behavior on an object does not require every object to become a large class, nor does it require every capability to become a component or interface.

A class-based definition can make available behavior discoverable through methods and inheritance. A plain object or registration-based definition can provide similar locality with less ceremony. MetaRoom should choose the simplest representation that fits the actual runtime and extension model.

The design should avoid:

- central type switches for object-specific behavior;
- duplicated implementations of common runtime services;
- deep inheritance hierarchies used only to share a few callbacks;
- mandatory interfaces or components that add no meaningful capability;
- turning every small behavior into a separate plugin or subsystem.

Use composition or separate systems when they represent genuinely independent capabilities or lifecycle boundaries, not as a default rule.

## Extensibility

The standard object behavior model should be extensible. Plugins and game-specific systems may need to add or replace behavior, including replacing standard interaction presentation or handling.

However, extension points must preserve runtime invariants. A custom behavior or UI must not silently bypass authority checks, spatial validation, state consistency, or replication rules.

The boundary between replaceable behavior and non-bypassable runtime responsibilities should be specified in the plugin and runtime designs.

## Relationship to other v2 documents

- `object-model.md`: object identity, structure, ownership, and object definitions.
- [`architecture.md`](architecture.md): World Runtime, WorldAction execution, authority and system boundaries.
- [`interaction.md`](interaction.md): interaction selection and execution.
- [`presentation-lifecycle.md`](presentation-lifecycle.md) / [`rendering.md`](rendering.md): presentation lifecycle and scheduling.
- `extensions.md`: plugin-provided behavior and replacement of standard functionality.
- `physics-and-collision.md`: collider and spatial-query design.

This document describes the behavioral design principle; those documents own the detailed contracts for their respective systems.


## Abstraction guidelines

Interfaces, classes, components, and other abstractions should be introduced to express a real contract or a real variation point—not simply because a concept can be named.

### When an interface is useful

An interface is a good candidate when multiple kinds of objects expose the same capability and a consumer, usually the runtime or an extension, needs to treat them uniformly.

For example, an interaction contract could be expressed as:

```ts
interface Interactable {
  canInteract?(context: InteractionContext): boolean;
  onInteract(context: InteractionContext): void;
}
```

An object definition could then satisfy that contract without requiring a particular class hierarchy:

```ts
const switchType: Interactable = {
  onInteract({ state }) {
    state.powered = !state.powered;
  }
};
```

These are TypeScript design sketches, not finalized MetaRoom APIs. The important distinction is that the interface defines the contract, while the object definition owns the object-specific implementation.

An interface is especially justified when:

- multiple unrelated object types implement the same capability;
- runtime code or plugins consume that capability through a shared contract;
- compile-time checking prevents meaningful integration mistakes;
- there may be multiple valid implementations behind the same contract.

An interface is less useful when there is only one implementation and no independent consumer that needs the abstraction. In that case, a direct object definition or function may be clearer. The design can be generalized later when a second real use case appears.

### Optional capabilities should remain optional

Not every object is interactable, serializable, animated, or otherwise capable in the same way. Do not create one large mandatory object interface that requires every object to provide unrelated methods.

Prefer small, capability-oriented contracts where there is a real shared need. An object should only declare or implement the capabilities it actually supports. Avoid splitting a single coherent behavior into many tiny interfaces when doing so makes the implementation harder to understand.

### Compile-time contracts are not runtime discovery

TypeScript interfaces are erased at runtime. An interface such as `Interactable` can help validate code during development, but it does not by itself let the runtime discover whether an arbitrary loaded object supports interaction.

If runtime capability discovery is required—for example, for dynamically registered plugins—the design must provide an explicit runtime mechanism such as registration metadata, a definition schema, or validated capability descriptors. Do not assume a TypeScript interface alone provides runtime information.

The runtime mechanism should be chosen based on actual loading and extension requirements; it should not be added pre-emptively if static definitions are sufficient.

### A practical decision test

Before introducing an abstraction, ask:

1. **Who consumes this contract?** Identify the runtime, plugin, or other code that needs to use it.
2. **What is genuinely shared?** Look for behavior or data that multiple implementations must expose, not merely similar names.
3. **Is uniform treatment needed?** If no consumer needs to handle the implementations uniformly, a shared interface may add little value.
4. **Does the abstraction preserve locality?** Object-specific behavior should remain close to the object definition even when it satisfies a shared contract.
5. **Does it reduce complexity overall?** Consider implementation, registration, testing, and extension costs—not just the number of duplicated lines.
6. **Can it be introduced when needed?** If there is no current use case, keep the design simple and leave room to extract a contract later.

A useful rule is: **create an abstraction when there is a real shared contract and a consumer for it, not merely because two pieces of code look similar.**

### Keep the abstraction reversible

The initial design should avoid locking MetaRoom into a broad class hierarchy or a large set of mandatory interfaces. Start with the smallest representation that supports the current use cases. Extract shared contracts when repeated implementations and their consumers make the boundary clear.

This is not a ban on interfaces or components. It is a requirement that each abstraction have a clear purpose, owner, and consumer.

## Open questions

The following are intentionally not finalized:

1. Should object definitions be classes, plain objects, registered factories, or support more than one form?
2. What is the minimal stable callback set beyond `onInteract`?
3. Should eligibility be expressed by `canInteract`, declarative conditions, or both?
4. What state mutation/transaction model makes authority and replication reliable?
5. How should asynchronous callbacks, cancellation, errors, and timeouts work?
6. How can plugins replace standard behavior while preserving runtime invariants?
7. Which behaviors belong directly to an object definition, and which should be separate reusable capabilities?

These questions should be resolved through the object model and runtime design, not by treating the examples in this document as a finalized API.

## Design summary

MetaRoom should make object-specific behavior discoverable where the object is defined. A semantic interaction such as `onInteract` should be independent of mouse, touch, keyboard, VR, or AI input. The World Runtime should provide the common detection, validation, authority, state, lifecycle, and synchronization machinery.

**Object definitions describe what an object is and how it behaves; the runtime determines how that behavior is safely executed.**
