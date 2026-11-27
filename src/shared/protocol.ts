import { ProtocolFeedbackSchema, type ProtocolFeedback } from './types';

export const PAPERBOY_PROTOCOL_SCHEME = 'paperboyfrog';

export type ProtocolParseResult =
  { ok: true; kind: 'feedback'; feedback: ProtocolFeedback } | { ok: false; error: string };

/**
 * Strictly validates custom protocol links embedded inside generated PDFs:
 *   paperboyfrog://feedback?edition={editionId}&item={itemUid}&vote={up|down}
 */
export function parsePaperboyProtocolUrl(rawUrl: string): ProtocolParseResult {
  if (!rawUrl || rawUrl.length > 512) {
    return { ok: false, error: 'Protocol URL is empty or exceeds maximum length' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Malformed URL' };
  }

  if (parsed.protocol !== `${PAPERBOY_PROTOCOL_SCHEME}:`) {
    return { ok: false, error: `Unsupported protocol: ${parsed.protocol}` };
  }

  if (parsed.hostname !== 'feedback') {
    return { ok: false, error: `Unsupported protocol action: ${parsed.hostname}` };
  }

  const candidate = {
    edition: parsed.searchParams.get('edition') ?? '',
    item: parsed.searchParams.get('item') ?? '',
    vote: parsed.searchParams.get('vote') ?? '',
  };

  const validated = ProtocolFeedbackSchema.safeParse(candidate);
  if (!validated.success) {
    return {
      ok: false,
      error: validated.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; '),
    };
  }

  return {
    ok: true,
    kind: 'feedback',
    feedback: validated.data,
  };
}

export function buildFeedbackProtocolUrl(feedback: ProtocolFeedback): string {
  const validated = ProtocolFeedbackSchema.parse(feedback);
  const params = new URLSearchParams({
    edition: validated.edition,
    item: validated.item,
    vote: validated.vote,
  });
  return `${PAPERBOY_PROTOCOL_SCHEME}://feedback?${params.toString()}`;
}
