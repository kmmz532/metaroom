import { inspect } from 'node:util';

export default async function* failureOnlyReporter(source) {
  const failures = [];
  const pending = [];
  const resolved = [];

  for await (const event of source) {
    if (event.type === 'test:fail') (event.data.todo ? pending : failures).push(event.data);
    if (event.type === 'test:pass' && event.data.todo) resolved.push(event.data);
  }

  for (const failure of failures) {
    yield `FAIL ${failure.name ?? 'Unnamed test'}\n`;
    const error = failure.details?.error;
    if (error?.stack) yield `${error.stack}\n`;
    else yield `${inspect(error ?? failure.details ?? failure, { depth: 8, colors: false })}\n`;
  }

  if (failures.length) yield `\n${failures.length} failing test(s)\n`;
  for (const item of pending) yield `TODO (not passing): ${item.name}: ${item.todo}\n`;
  for (const item of resolved) yield `TODO (passed, review designation): ${item.name}\n`;
}
