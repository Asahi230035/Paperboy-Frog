import { describe, expect, it } from 'vitest';
import { buildFeedbackProtocolUrl, parsePaperboyProtocolUrl } from '@shared/protocol';

describe('paperboyfrog:// protocol validation', () => {
  it('parses and builds valid feedback protocol URLs', () => {
    const url = buildFeedbackProtocolUrl({
      edition: 'ed_2026_012',
      item: 'item-a1b2.c3',
      vote: 'up',
    });

    expect(url).toBe('paperboyfrog://feedback?edition=ed_2026_012&item=item-a1b2.c3&vote=up');

    const parsed = parsePaperboyProtocolUrl(url);
    expect(parsed).toEqual({
      ok: true,
      kind: 'feedback',
      feedback: {
        edition: 'ed_2026_012',
        item: 'item-a1b2.c3',
        vote: 'up',
      },
    });
  });

  it('rejects non-paperboyfrog schemes and unknown actions', () => {
    expect(parsePaperboyProtocolUrl('javascript:alert(1)').ok).toBe(false);
    expect(
      parsePaperboyProtocolUrl('https://example.com/feedback?edition=1&item=2&vote=up').ok,
    ).toBe(false);
    expect(parsePaperboyProtocolUrl('paperboyfrog://exec?edition=1&item=2&vote=up').ok).toBe(false);
  });

  it('rejects invalid vote values and unsafe identifiers', () => {
    expect(
      parsePaperboyProtocolUrl('paperboyfrog://feedback?edition=ed1&item=it1&vote=sideways').ok,
    ).toBe(false);
    expect(
      parsePaperboyProtocolUrl('paperboyfrog://feedback?edition=../etc/passwd&item=it1&vote=down')
        .ok,
    ).toBe(false);
    expect(
      parsePaperboyProtocolUrl('paperboyfrog://feedback?edition=ed1&item=<script>&vote=up').ok,
    ).toBe(false);
  });
});
