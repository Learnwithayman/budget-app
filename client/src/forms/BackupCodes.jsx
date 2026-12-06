// Phase 4 (6 Dec 2026): the 10 backup codes, shown once (after the first-time "Set your password", and in Settings
// after "Make new backup codes"). Each works once, when the WhatsApp code cannot come.
import React, { useState } from 'react';
import { Button } from '../ui';

export default function BackupCodes({ codes }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
    } catch (e) {
      setCopied(false);
    }
  };
  return (
    <div className="b-backup">
      <div className="b-backup-grid">
        {codes.map((c) => (
          <code key={c}>{c}</code>
        ))}
      </div>
      <div className="b-actions">
        <Button small onClick={copy}>
          {copied ? 'Copied' : 'Copy all'}
        </Button>
      </div>
    </div>
  );
}
