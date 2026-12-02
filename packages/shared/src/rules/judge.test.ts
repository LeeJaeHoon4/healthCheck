import { describe, expect, it } from 'vitest';
import { DEFAULT_TARGETS } from '../constants';
import { inTarget, judge, needsRangeConfirm } from './judge';

const t = DEFAULT_TARGETS;

describe('judge', () => {
  it('공복은 목표 + 허용 폭(100)을 넘어야 고혈당', () => {
    expect(judge(100, 'FASTING', t)).toBe('OK');
    expect(judge(101, 'FASTING', t)).toBe('HIGH');
  });

  it('식후는 목표 + 허용 폭(140)을 넘어야 고혈당', () => {
    expect(judge(140, 'LUNCH_POST', t)).toBe('OK');
    expect(judge(141, 'DINNER_POST', t)).toBe('HIGH');
  });

  it('기타 시점은 식후 기준을 쓴다', () => {
    expect(judge(141, 'OTHER', t)).toBe('HIGH');
  });

  it('저혈당 기준(70) 미만은 시점과 관계없이 저혈당', () => {
    expect(judge(69, 'FASTING', t)).toBe('LOW');
    expect(judge(70, 'LUNCH_POST', t)).toBe('OK');
  });
});

describe('inTarget', () => {
  it('공복은 60~100 안이면 달성', () => {
    expect(inTarget(60, 'FASTING', t)).toBe(true);
    expect(inTarget(59, 'FASTING', t)).toBe(false);
    expect(inTarget(101, 'FASTING', t)).toBe(false);
  });

  it('식후는 70~140 안이면 달성', () => {
    expect(inTarget(70, 'LUNCH_POST', t)).toBe(true);
    expect(inTarget(69, 'LUNCH_POST', t)).toBe(false);
    expect(inTarget(141, 'DINNER_POST', t)).toBe(false);
  });
});

describe('needsRangeConfirm', () => {
  it('20 미만, 600 초과만 확인', () => {
    expect(needsRangeConfirm(19)).toBe(true);
    expect(needsRangeConfirm(20)).toBe(false);
    expect(needsRangeConfirm(600)).toBe(false);
    expect(needsRangeConfirm(650)).toBe(true);
  });
});
