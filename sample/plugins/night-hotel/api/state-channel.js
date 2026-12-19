// Sends the host's game state to the guests in order. Messages can arrive late or twice.
//
//   const channel = createStateChannel((message) => send('state', message))
//   channel.publish(state): host only
//   channel.accept(message, host, apply): guest only. Runs apply(state) for a newer state and returns
//     whether it was applied. An apply that returns false leaves the next message acceptable
//   channel.host(): the host whose messages were last received, or null
export function createStateChannel(send) {
  let sent = 0;
  let received = -1;
  let source = null;
  const reset = () => { received = -1; source = null; };
  return {
    publish(state) { send({ seq: ++sent, s: state }); },
    accept(message, host, apply) {
      // Another host counts from its own start.
      if (source !== host) { source = host; received = -1; }
      if (!Number.isSafeInteger(message?.seq) || message.seq <= received || message.s === undefined) return false;
      if (apply(message.s) === false) return false;
      received = message.seq;
      return true;
    },
    host: () => source,
    reset
  };
}
