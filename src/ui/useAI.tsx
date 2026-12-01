import { useState } from 'react';
import { ask, getAIConfig, HandoffRequired, type ChatMsg } from '../ai/providers';
import type { AIConfig, AITask } from '../db/types';
import { Handoff, Modal } from './kit';

/**
 * Hook für KI-Anfragen mit automatischem Fallback auf den Übergabe-Workflow.
 * run() liefert die Antwort – egal ob per API oder per Kopieren/Einfügen.
 */
export function useAI() {
  const [pending, setPending] = useState<{ prompt: string; note?: string; cfg: AIConfig; resolve: (t: string | null) => void } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (messages: ChatMsg[], task?: AITask, opts?: { json?: { schema: Record<string, unknown> }; onDelta?: (textSoFar: string) => void }): Promise<{ text: string; provider: string } | null> => {
    setBusy(true);
    try {
      const r = await ask({ messages, task, ...opts });
      return { text: r.text, provider: `${r.provider}/${r.model}` };
    } catch (e) {
      if (e instanceof HandoffRequired) {
        const cfg = await getAIConfig();
        const note = e.message !== 'Externe KI erforderlich' ? e.message : undefined;
        const text = await new Promise<string | null>((resolve) => setPending({ prompt: e.prompt, note, cfg, resolve }));
        setPending(null);
        return text ? { text, provider: `extern/${cfg.externalTarget}` } : null;
      }
      throw e;
    } finally { setBusy(false); }
  };

  const ui = (
    <Modal open={!!pending} onClose={() => pending?.resolve(null)} title="An externe KI übergeben">
      {pending && <Handoff prompt={pending.prompt} cfg={pending.cfg} note={pending.note} onAnswer={(t) => pending.resolve(t)} onCancel={() => pending.resolve(null)} />}
    </Modal>
  );
  return { run, busy, ui };
}
