import { createHash } from 'node:crypto';

export const fixtureVersion = 'h03-v1';
export const epoch = new Date('2026-12-01T00:00:00.000Z');
export function fixtureId(kind, index) {
  const hex = createHash('sha256').update(`${fixtureVersion}:${kind}:${index}`).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
export function fixtureManifest(size) {
  if (![100, 1000, 10000].includes(size)) throw Error('Unsupported fixture size');
  const users = Array.from({ length: 13 }, (_, i) => fixtureId('user', i));
  const tickets = Array.from({ length: size }, (_, i) => fixtureId('ticket', i));
  return { version: fixtureVersion, size, epoch: epoch.toISOString(), users, tickets,
    userRoles: users.map((_, i) => fixtureId('userRole', i)), sessions: [0, 1, 2].map(i => fixtureId('session', i)),
    slas: tickets.map((_, i) => fixtureId('sla', i)) };
}
export const fixtureTables = ['users', 'user_roles', 'sessions', 'tickets', 'ticket_sla'];
export async function assertOwnership(client, manifest) {
  const compareIds = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const ids = { users: manifest.users, user_roles: manifest.userRoles, sessions: manifest.sessions, tickets: manifest.tickets, ticket_sla: manifest.slas };
  for (const table of fixtureTables) {
    const { rows } = await client.query(`SELECT id::text FROM "${table}" ORDER BY id`);
    if (JSON.stringify(rows.map(r => r.id).sort(compareIds)) !== JSON.stringify([...ids[table]].sort(compareIds))) throw Error('Fixture ownership mismatch: ' + table);
  }
  const linked = await client.query('SELECT id::text,code,requester_id::text,assignee_id::text FROM tickets ORDER BY id');
  const index = new Map(manifest.tickets.map((id, i) => [id, i]));
  for (const row of linked.rows) {
    const i = index.get(row.id);
    if (row.code !== `H03-${String(i).padStart(6, '0')}` || !manifest.users.includes(row.requester_id) || row.assignee_id && !manifest.users.includes(row.assignee_id)) throw Error('Fixture link mismatch');
  }
}
export async function seedFixture(client, manifest, tokenHashes) {
  // Caller verifies Docker+SQL identity immediately before this transaction.
  await client.query('BEGIN READ WRITE');
  try {
    for (const table of fixtureTables) if (Number((await client.query(`SELECT count(*) n FROM "${table}"`)).rows[0].n)) throw Error('Fixture target is not empty');
    const roles = (await client.query('SELECT id,code FROM roles')).rows;
    const categories = (await client.query('SELECT id FROM categories ORDER BY name')).rows;
    const policies = (await client.query('SELECT * FROM sla_policies ORDER BY priority')).rows;
    if (categories.length !== 4 || policies.length !== 4 || roles.length !== 4) throw Error('Reference inventory mismatch');
    for (let i = 0; i < manifest.users.length; i++) {
      await client.query('INSERT INTO users(id,email,full_name,password_hash,active,created_at,updated_at) VALUES($1,$2,$3,$4,true,$5,$5)', [manifest.users[i], `h03-${i}@example.invalid`, `H03 synthetic ${i}`, 'disabled-synthetic-no-login', epoch]);
      const code = i === 0 ? 'SUPERVISOR' : i < 3 ? 'TECHNICIAN' : 'REQUESTER';
      await client.query('INSERT INTO user_roles(id,user_id,role_id,created_at) VALUES($1,$2,$3,$4)', [manifest.userRoles[i], manifest.users[i], roles.find(r => r.code === code).id, epoch]);
    }
    const sessionUsers = [0, 1, 3];
    for (const [index, id] of manifest.sessions.entries()) {
      await client.query('INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES($1,$2,$3,$4,$5)', [id, manifest.users[sessionUsers[index]], tokenHashes[index], new Date(Date.now() + 3600000), epoch]);
    }
    const statuses = ['NEW','TRIAGED','ASSIGNED','IN_PROGRESS','WAITING_REQUESTER','RESOLVED','CLOSED','REJECTED'];
    // Batches limit command size and memory without changing deterministic IDs.
    for (let start = 0; start < manifest.size; start += 250) {
      const tickets = [], slas = [];
      for (let i = start; i < Math.min(start + 250, manifest.size); i++) {
        const policy = policies[i % 4], status = statuses[i % 8];
        const created = new Date(epoch.getTime() + i * 60000);
        tickets.push({ id: manifest.tickets[i], code: `H03-${String(i).padStart(6,'0')}`, title: `H03 synthetic ${i}`, description: 'Synthetic benchmark data only. '.repeat(8), priority: policy.priority, status, requester: manifest.users[3 + i % 10], assignee: ['ASSIGNED','IN_PROGRESS','WAITING_REQUESTER','RESOLVED','CLOSED'].includes(status) ? manifest.users[1 + i % 2] : null, category: categories[i % 4].id, created: created.toISOString(), resolved: ['RESOLVED','CLOSED'].includes(status) ? new Date(created.getTime()+3600000).toISOString() : null });
        slas.push({ id: manifest.slas[i], ticket: manifest.tickets[i], policy: policy.id, revision: policy.revision, response: policy.response_minutes, resolution: policy.resolution_minutes, responseDue: new Date(created.getTime()+policy.response_minutes*60000).toISOString(), resolutionDue: new Date(created.getTime()+policy.resolution_minutes*60000).toISOString(), firstResponse: ['ASSIGNED','IN_PROGRESS','WAITING_REQUESTER','RESOLVED','CLOSED'].includes(status) ? new Date(created.getTime()+60000).toISOString() : null });
      }
      await client.query(`INSERT INTO tickets(id,code,title,description,impact,urgency,priority,status,requester_id,assignee_id,category_id,created_at,updated_at,resolved_at) SELECT (x->>'id')::uuid,x->>'code',x->>'title',x->>'description','MEDIUM','MEDIUM',(x->>'priority')::"TicketPriority",(x->>'status')::"TicketStatus",(x->>'requester')::uuid,(x->>'assignee')::uuid,(x->>'category')::uuid,(x->>'created')::timestamp,(x->>'created')::timestamp,(x->>'resolved')::timestamp FROM jsonb_array_elements($1::jsonb) x`, [JSON.stringify(tickets)]);
      await client.query(`INSERT INTO ticket_sla(id,ticket_id,sla_policy_id,policy_revision,response_target_minutes,resolution_target_minutes,response_due_at,resolution_due_at,first_response_at,computed_at) SELECT (x->>'id')::uuid,(x->>'ticket')::uuid,(x->>'policy')::uuid,(x->>'revision')::int,(x->>'response')::int,(x->>'resolution')::int,(x->>'responseDue')::timestamp,(x->>'resolutionDue')::timestamp,(x->>'firstResponse')::timestamp,$2 FROM jsonb_array_elements($1::jsonb) x`, [JSON.stringify(slas), epoch]);
    }
    await assertOwnership(client, manifest);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}
export async function cleanupFixture(client, manifest) {
  await client.query('BEGIN READ WRITE');
  try {
    await assertOwnership(client, manifest);
    for (const table of ['sla_events','notifications','ticket_activities','audit_logs','remote_support_sessions']) {
      if (Number((await client.query(`SELECT count(*) n FROM "${table}"`)).rows[0].n)) throw Error('Unexpected dependent rows: ' + table);
    }
    for (const [table, ids] of [['ticket_sla', manifest.slas], ['tickets', manifest.tickets], ['sessions', manifest.sessions], ['user_roles', manifest.userRoles], ['users', manifest.users]]) {
      const result = await client.query(`DELETE FROM "${table}" WHERE id=ANY($1::uuid[])`, [ids]);
      if (result.rowCount !== ids.length) throw Error('Cleanup count mismatch');
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}
