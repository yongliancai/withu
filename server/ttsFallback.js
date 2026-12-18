// Only explicit model unavailability opens the in-memory circuit, never a timeout/429/5xx.
export function permanentTtsError(e) {
  const code = e?.code || e?.error?.code;
  if (e?.status === 403) return false;
  return ['model_not_found', 'model_deprecated', 'model_retired', 'model_decommissioned'].includes(code)
    || ([400, 404, 410].includes(e?.status)
      && !/voice|parameter|argument/i.test(e?.message || '')
      && /\b(?:the\s+)?model(?:\s+[`"']?[\w.-]+[`"']?)?\s+(?:is|was|has been)\s+(?:retired|decommissioned|deprecated|shut down|no longer available)\b/i.test(e?.message || ''));
}

export function createTtsCircuit({ log, request, now = Date.now }) {
  const blocked = new Map(), probes = new Set();
  const synthesize = async options => {
    if (!options.enabled || synthesize.status(options.model) === 'retired' || probes.has(options.model)) return null;
    const retry = blocked.has(options.model);
    if (retry) probes.add(options.model);
    try { return await request(options); }
    catch (e) {
      if (permanentTtsError(e)) {
        // Concurrent requests may already be in flight; only the first logs the error.
        if (!blocked.has(options.model) || retry) {
          blocked.set(options.model, now() + 6 * 3600000);
          log(e, options, true);
        }
        return null;
      }
      log(e, options, false);
      throw e;
    } finally { if (retry) { probes.delete(options.model); if (blocked.get(options.model) <= now()) blocked.delete(options.model); } }
  };
  synthesize.status = model => blocked.get(model) > now() ? 'retired' : 'ready';
  return synthesize;
}
