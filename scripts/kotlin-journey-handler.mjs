import { createInterface } from 'node:readline';
import { createLocalApp } from '../backend/src/local.ts';

const tokens = { first: 'synthetic-participant-one-test-fixture', second: 'synthetic-participant-two-test-fixture' };
const handle = createLocalApp({ participantToken: tokens.first, secondParticipantToken: tokens.second });

for await (const line of createInterface({ input: process.stdin })) {
  try {
    const { path, body, actor } = JSON.parse(line);
    const headers = { authorization: `Bearer ${tokens[actor] ?? 'invalid-test-token'}` };
    if (body !== null) headers['content-type'] = 'application/json';
    const response = await handle(new Request(`http://127.0.0.1:4321/${path}`, {
      method: body === null ? 'GET' : 'POST', headers, body,
    }));
    process.stdout.write(JSON.stringify({ status: response.status, data: await response.json() }) + '\n');
  } catch {
    process.stdout.write(JSON.stringify({ status: 500, data: { code: 'fixture_failed' } }) + '\n');
  }
}
