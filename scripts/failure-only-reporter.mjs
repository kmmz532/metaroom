import { inspect } from 'node:util';

export default async function* failureOnlyReporter(source) {
  const failures = [];

  for await (const event of source) {
    if (event.type === 'test:fail') failures.push(event.data);
  }

  for (const failure of failures) {
    yield `FAIL ${failure.name ?? 'Unnamed test'}\n`;
    const error = failure.details?.error;
    if (error?.stack) yield `${error.stack}\n`;
    else yield `${inspect(error ?? failure.details ?? failure, { depth: 8, colors: false })}\n`;
  }

  if (failures.length) yield `\n${failures.length} failing test(s)\n`;
}
