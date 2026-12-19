import { describe, expect, it } from 'vitest';
import { assertH02QaIdentity, readH02QaConfig } from '../../test/support/h02-qa-target.js';

const valid = {
  SMARTDESK_QA_ISOLATED: 'sdtest',
  SMARTDESK_H02_QA_DSN: 'postgresql://sdqa:fixture@127.0.0.1:56291/sdtest',
  SMARTDESK_H02_QA_CLUSTER_ID: '123456789',
  SMARTDESK_H02_QA_SERVER_HOST: '172.30.0.2',
  SMARTDESK_H02_QA_SERVER_PORT: '5432',
};
const expected = { serverHost: '172.30.0.2', serverPort: 5432, clusterId: '123456789' };
const identity = { database: 'sdtest', role: 'sdqa', loginRole: 'sdqa',
  host: '172.30.0.2', port: 5432, clusterId: '123456789', restricted: true, otherDatabaseAccessible: false };

describe('H02 QA isolation (no DB connection)', () => {
  it('requires a dedicated DSN even when the application URL is set', () => {
    expect(() => readH02QaConfig({ ...valid, SMARTDESK_H02_QA_DSN: undefined, DATABASE_URL: valid.SMARTDESK_H02_QA_DSN })).toThrow();
    expect(() => readH02QaConfig({ ...valid, SMARTDESK_H02_QA_CLUSTER_ID: undefined })).toThrow();
    expect(() => readH02QaConfig({ ...valid, SMARTDESK_QA_ISOLATED: undefined })).toThrow();
    expect(readH02QaConfig(valid)).toMatchObject(expected);
  });
  it.each(['postgresql://helpdesk:fixture@127.0.0.1:5432/it_helpdesk',
    'postgresql://sdqa:fixture@172.18.0.2:56291/sdtest',
    'postgresql://sdqa:fixture@127.0.0.1:56291/sdtest?host=elsewhere',
    'postgresql://sdqa:fixture@127.0.0.1:5433/sdtest',
    'postgresql://sdqa:fixture@127.0.0.1:5434/sdtest#override',
    'postgresql://sdqa@127.0.0.1:5434/sdtest',
  ])('rejects an unexpected endpoint or connection override', (dsn) => {
    expect(() => readH02QaConfig({ ...valid, SMARTDESK_H02_QA_DSN: dsn })).toThrow();
  });
  it.each([{ database: 'it_helpdesk' }, { role: 'helpdesk' }, { loginRole: 'helpdesk' },
    { host: '172.18.0.2' }, { port: 56291 }, { clusterId: '987654321' }, { restricted: false },
    { otherDatabaseAccessible: true },
  ])('rejects mismatched server identity or excessive QA role permissions', (override) => {
    expect(() => assertH02QaIdentity({ ...identity, ...override }, expected)).toThrow();
  });
  it('fails closed on missing identity and accepts an exact match', () => {
    expect(() => assertH02QaIdentity(undefined, expected)).toThrow();
    expect(() => assertH02QaIdentity(identity, expected)).not.toThrow();
  });
  it('accepts Docker publishing without equating host and container endpoints', () => {
    const config = readH02QaConfig({ ...valid, SMARTDESK_H02_QA_DSN: 'postgresql://sdqa:fixture@127.0.0.1:5434/sdtest' });
    expect(config.host).toBe('127.0.0.1');
    expect(() => assertH02QaIdentity(identity, config)).not.toThrow();
    expect(() => assertH02QaIdentity({ ...identity, host: config.host }, config)).toThrow();
  });
  it.each([
    { SMARTDESK_H02_QA_SERVER_HOST: undefined },
    { SMARTDESK_H02_QA_SERVER_HOST: 'container-name' },
    { SMARTDESK_H02_QA_SERVER_PORT: undefined },
    { SMARTDESK_H02_QA_SERVER_PORT: '0' },
    { SMARTDESK_H02_QA_SERVER_PORT: '65536' },
    { SMARTDESK_H02_QA_SERVER_PORT: '5432x' },
    { SMARTDESK_H02_QA_CLUSTER_ID: 'not-an-id' },
  ])('requires an explicit valid server identity pin', (override) => {
    expect(() => readH02QaConfig({ ...valid, ...override })).toThrow();
  });
});
