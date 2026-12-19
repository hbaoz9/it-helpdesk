import { describe, expect, it } from 'vitest';
import { formatHardwareGiB } from './hardwareCapacity';

describe('hardware byte presentation', () => {
  it.each([
    ['1073741824', '1 GiB'], ['1000000000', '0,93 GiB'], ['1610612736', '1,5 GiB'],
    ['536870912000', '500 GiB'], ['0', '0 GiB'], ['1', '<0,01 GiB'],
    [null, 'Không có dữ liệu'], [undefined, 'Không có dữ liệu'], ['-1', 'Không có dữ liệu'],
    ['', 'Không có dữ liệu'], ['0x10000', 'Không có dữ liệu'],
  ])('formats bytes %s as %s', (raw, expected) => {
    expect(formatHardwareGiB(raw)).toBe(expected);
  });
});
