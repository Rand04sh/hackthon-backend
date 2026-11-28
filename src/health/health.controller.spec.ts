import { toMongoStatus } from './health.controller.js';

describe('toMongoStatus', () => {
  it('reports up only when mongoose is connected (readyState 1)', () => {
    expect(toMongoStatus(1)).toBe('up');
  });

  it.each([0, 2, 3])(
    'reports down for readyState %i (disconnected/connecting/disconnecting)',
    (readyState) => {
      expect(toMongoStatus(readyState)).toBe('down');
    },
  );
});
