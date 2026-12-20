import 'reflect-metadata';
import { batch, checkResponse, sqlMeter } from './h03-window.mjs';
import { fixtureId } from './h03-fixture.mjs';
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { PrismaClient } from '../../dist/generated/prisma/client.js';
import { PrismaService } from '../../dist/prisma/prisma.service.js';
import { TicketsService } from '../../dist/tickets/tickets.service.js';
import { TicketsController } from '../../dist/tickets/tickets.controller.js';
import { CategoriesService } from '../../dist/categories/categories.service.js';
import { AuthGuard } from '../../dist/auth/auth.guard.js';
import { RolesGuard } from '../../dist/auth/roles.guard.js';
import { AuthService } from '../../dist/auth/auth.service.js';
import { SessionService } from '../../dist/auth/session.service.js';

export const percentile = (values, fraction) => [...values].sort((a,b) => a-b)[Math.max(0, Math.ceil(values.length*fraction)-1)];
export async function measure(url, tokens, size, concurrencies) {
  const meter = sqlMeter(pg.Client);
  const pool = new pg.Pool({ Client: meter.Client, connectionString: url, max: 10, connectionTimeoutMillis: 5000, statement_timeout: 15000, query_timeout: 17000, options: '-c default_transaction_read_only=on' });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  let app;
  try {
    class BenchmarkModule {}
    Module({ controllers: [TicketsController], providers: [
      { provide: PrismaService, useValue: prisma }, CategoriesService,
      // No bootstrap lifecycle: no auto-close sweep. No SLA worker/AI/Remote modules.
      { provide: TicketsService, useFactory: (p,c) => new TicketsService(p,c), inject: [PrismaService, CategoriesService] },
      SessionService, AuthService, AuthGuard, RolesGuard,
    ] })(BenchmarkModule);
    app = await NestFactory.create(BenchmarkModule, { logger: false });
    // Nest still discovers lifecycle methods on factory instances; shadow before init.
    const tickets = app.get(TicketsService);
    tickets.onApplicationBootstrap = () => {};
    app.use((request, response, next) => {
      response.setHeader('x-h03-request', request.headers['x-h03-request']);
      next();
    });
    await app.listen(0, '127.0.0.1');
    const address = await app.getUrl();
    const paths = {
      dashboard: '/api/v1/tickets/supervisor/dashboard',
      queue: '/api/v1/tickets?scope=supervisor&supervisorView=QUEUE&page=1&limit=20',
      sla: '/api/v1/tickets?scope=supervisor&slaStatus=ATTENTION&page=1&limit=20',
    };
    if (concurrencies.length > 1) Object.assign(paths, {
      search: '/api/v1/tickets?scope=supervisor&supervisorView=QUEUE&search=H03-0000&page=1&limit=20',
      deep: '/api/v1/tickets?scope=supervisor&page=' + Math.ceil(size / 40) + '&limit=20',
      requester: '/api/v1/tickets?scope=requested&page=1&limit=20',
      technician: '/api/v1/tickets?scope=assigned&page=1&limit=20',
      activity: '/api/v1/tickets/' + fixtureId('ticket', 0) + '/activity',
      assignments: '/api/v1/tickets/supervisor/technicians',
    });
    const cases = [];
    let sequence = 0;
    const memory = () => ({ rss: process.memoryUsage().rss, heapUsed: process.memoryUsage().heapUsed, cgroup: Number(readFileSync('/sys/fs/cgroup/memory.current', 'utf8')) });
    const request = async (path, route) => {
      const id = String(++sequence);
      const token = route === 'requester' || route === 'activity' ? tokens[2] : route === 'technician' ? tokens[1] : tokens[0];
      const start = performance.now();
      const response = await fetch(address + path, { headers: { cookie: 'it_helpdesk_session=' + token, 'x-h03-request': id }, signal: AbortSignal.timeout(25000) });
      const payload = Buffer.from(await response.arrayBuffer());
      checkResponse(id, response.headers.get('x-h03-request'), response.status, payload);
      return { id, latencyMs: performance.now()-start, bytes: payload.length, status: response.status };
    };
    let gated = false;
    for (const concurrency of concurrencies) {
      if (gated) {
        cases.push({ size, concurrency, result: 'NOT RUN', reason: 'capacity gate' }); continue;
      }
      for (const [route, path] of Object.entries(paths)) {
        // First request per route is application-first-use only, not a cold DB cache.
        const first = await meter.record(() => request(path, route));
        await meter.record(() => batch(3, 1, () => request(path, route)));
        const before = memory(), peaks = [before];
        const sampleCount = Math.max(30, concurrency * 3);
        const start = performance.now();
        const { result: samples, sqlCount, rowsReturned } = await meter.record(() => batch(sampleCount, concurrency, async () => {
          const sample = await request(path, route);
          peaks.push(memory());
          return sample;
        }));
        const elapsed = performance.now()-start;
        const peakMemory = Object.fromEntries(Object.keys(before).map(k => [k, Math.max(...peaks.map(p => p[k]))]));
        const result = { result: 'PASS', size, concurrency, route, worker: 'off', first: { ...first, limitation: concurrency === 1 ? 'route first-use; shared DB cache' : 'case lead-in; route already used' }, warmups: 3, sampleCount, elapsedMs: elapsed, rps: sampleCount*1000/elapsed, p50Ms: percentile(samples.map(s=>s.latencyMs), .5), p95Ms: percentile(samples.map(s=>s.latencyMs), .95), maxMs: Math.max(...samples.map(s=>s.latencyMs)), sqlCount, rowsReturned, payloadBytes: samples.reduce((a,s)=>a+s.bytes,0), errors: 0, beforeMemory: before, peakMemory, afterMemory: memory(), samples };
        cases.push(result); gated ||= result.p95Ms > 3000 || peakMemory.cgroup > 400*1024*1024;
        if (peakMemory.cgroup > 450*1024*1024) throw Error('Runtime capacity safety threshold exceeded');
      }
    }
    return { result: cases.some(c => c.result !== 'PASS') ? 'PARTIAL' : 'PASS', cases, workerOn: 'NOT RUN: worker write isolation not implemented', instrumentation: 'Dedicated pg pool calls and returned rows aggregated over each warm window, including authorization; not request-attributed or rows scanned', limitations: ['No frontend/render timings','DB cache not flushed','Fixed deterministic data timestamps, dashboard clock is live'] };
  } finally {
    await app?.close(); await prisma.$disconnect(); await pool.end();
  }
}
