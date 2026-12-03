const { test } = require('node:test');
const assert = require('node:assert/strict');

async function captureHandler() {
  const { default: register } = await import('../electron/permission-gate.mjs');
  let handler;
  register({ on: (name, callback) => { if (name === 'tool_call') handler = callback; } });
  return input => handler(input.event, input.context);
}

test('permission gate pide confirmación y bloquea por defecto una acción destructiva', async () => {
  const check = await captureHandler();
  let shown = '';
  const result = await check({
    event: { toolName: 'bash', input: { command: 'Remove-Item -Recurse C:\\important' } },
    context: { cwd: 'C:\\project', hasUI: true, ui: { confirm: async (title, message) => { shown = `${title}\n${message}`; return false; } } },
  });
  assert.match(shown, /Remove-Item/);
  assert.equal(result.block, true);
});

test('permission gate confirma escrituras fuera del proyecto y no interrumpe comandos normales', async () => {
  const check = await captureHandler();
  let confirmations = 0;
  const context = { cwd: 'C:\\project', hasUI: true, ui: { confirm: async () => { confirmations++; return true; } } };
  const normal = await check({ event: { toolName: 'bash', input: { command: 'git status --short' } }, context });
  assert.equal(normal, undefined);
  const outside = await check({ event: { toolName: 'write', input: { path: '..\\notes.txt' } }, context });
  assert.equal(outside, undefined);
  assert.equal(confirmations, 1);
});

test('sin una interfaz para aprobar, la acción peligrosa se bloquea', async () => {
  const check = await captureHandler();
  const result = await check({ event: { toolName: 'bash', input: { command: 'sudo reboot' } }, context: { cwd: '/project', hasUI: false } });
  assert.equal(result.block, true);
});
