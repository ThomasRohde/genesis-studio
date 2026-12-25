import { problemIn, READS_TOOL, type Watch } from './work-live.ts';

/**
 * One reader for the stream of each program. A line that a reader does not know counts as a sign of life and nothing more, so a
 * new version of a program can never stop a run.
 */
export type Reader = (line: Record<string, any>, w: Watch) => void;
const textOf = (x: any): string => (typeof x === 'string' ? x : Array.isArray(x) ? x.map((y) => (typeof y?.text === 'string' ? y.text : '')).join('\n') : x === undefined || x === null ? '' : JSON.stringify(x));

/** `claude -p --output-format stream-json --verbose --include-partial-messages`. The input of a tool arrives in small parts. */
export function readClaude(): Reader {
  const blocks = new Map<number, { id: string; tool: string }>();
  return (m, w) => {
    // Lines with a parent come from a helper of the agent, which it does not have here.
    if (m.parent_tool_use_id) { w.pulse(); return; }
    const e = m.type === 'stream_event' ? m.event : undefined;
    if (m.type === 'system' && m.subtype === 'init') w.ready();
    else if (m.type === 'system' && m.subtype === 'api_retry') w.retry(`The service of Claude does not answer. Trying again${m.attempt ? `, ${m.attempt} of ${m.max_retries}` : ''}`);
    // It keeps its thoughts to itself, but it says how long they are.
    else if (m.type === 'system' && m.subtype === 'thinking_tokens' && typeof m.estimated_tokens === 'number') w.thought(m.estimated_tokens);
    else if (e?.type === 'message_start') blocks.clear();
    else if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use') { const { id, name } = e.content_block; blocks.set(e.index, { id, tool: name }); w.call(id, name); }
    else if (e?.type === 'content_block_start' && e.content_block?.type === 'thinking') w.think('');
    else if (e?.type === 'content_block_delta') {
      const d = e.delta, b = blocks.get(e.index);
      if (d?.type === 'input_json_delta' && b) w.type(b.id, String(d.partial_json ?? ''));
      else if (d?.type === 'thinking_delta') w.think(String(d.thinking ?? ''));
      else if (d?.type === 'text_delta') w.talk(String(d.text ?? ''));
      else w.pulse();
    } else if (m.type === 'assistant') { for (const b of m.message?.content ?? []) if (b.type === 'tool_use') w.run(b.id, b.name, b.input); }
    else if (m.type === 'user') { for (const b of Array.isArray(m.message?.content) ? m.message.content : []) if (b.type === 'tool_result') w.end(b.tool_use_id, problemIn(textOf(b.content), b.is_error === true)); }
    else w.pulse();
  };
}

/** `codex exec --json`. It names each thing when it begins and when it ends, and shows the input of a tool only as a whole. */
export function readCodex(): Reader {
  return (m, w) => {
    const i = m.item;
    if (m.type === 'thread.started' || m.type === 'turn.started') w.ready();
    else if (m.type === 'error') w.retry(`Codex reports: ${problemIn(String(m.message ?? ''), true)}`);
    else if (i?.type === 'mcp_tool_call') {
      const input = typeof i.arguments === 'object' && i.arguments ? i.arguments : undefined;
      if (m.type !== 'item.completed') w.run(i.id, String(i.tool), input);
      else { w.run(i.id, String(i.tool), input); w.end(i.id, problemIn(i.error ? String(i.error.message ?? '') : textOf(i.result?.content), i.status === 'failed' || !!i.error)); }
    } else if (i?.type === 'reasoning') w.think(`${String(i.text ?? '')}\n`);
    else if (i?.type === 'agent_message') w.talk(String(i.text ?? ''));
    else w.pulse();
  };
}

/** Updates of the Agent Client Protocol, from Antigravity. The input of a tool comes as a whole. */
export function readAcp(ours: string): Reader {
  return (m, w) => {
    const u = m.params?.update;
    if (m.method !== 'session/update' || !u) { w.pulse(); return; }
    if (u.sessionUpdate === 'agent_thought_chunk') w.think(textOf(u.content?.text));
    else if (u.sessionUpdate === 'agent_message_chunk') w.talk(textOf(u.content?.text));
    else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      const input = u.rawInput ?? {}, own = input.ServerName === ours, tool = own ? String(input.ToolName) : u.kind === 'read' ? READS_TOOL : '@other';
      // An update may leave out what did not change.
      if (u.rawInput !== undefined || u.sessionUpdate === 'tool_call') w.run(u.toolCallId, tool, own ? input.Arguments ?? {} : {});
      if (u.status === 'completed' || u.status === 'failed') w.end(u.toolCallId, own || u.status === 'failed' ? problemIn(textOf(u.rawOutput ?? u.content?.map?.((c: any) => c.content)), u.status === 'failed') : undefined);
    } else w.pulse();
  };
}
