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
- `runtime.md`: interaction execution, lifecycle, scheduling, and runtime responsibilities.
- `architecture.md`: system boundaries and the relationship between Core and Runtime.
- `extensions.md`: plugin-provided behavior and replacement of standard functionality.
- `physics-and-collision.md`: collider and spatial-query design.

This document describes the behavioral design principle; those documents own the detailed contracts for their respective systems.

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
