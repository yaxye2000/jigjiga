import { useEffect, useState, type ReactNode } from 'react';

const KEY = 'jigjiga.briefing.access.v1';
/** Simple briefing gate — not a substitute for Netlify Identity in production. */
const BRIEFING_CODE = 'jigjiga-brief';

type Props = { children: ReactNode };

export function AccessGate({ children }: Props) {
  const [ok, setOk] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    try {
      if (sessionStorage.getItem(KEY) === '1') setOk(true);
    } catch {
      /* ignore */
    }
  }, []);

  if (ok) return <>{children}</>;

  return (
    <div className="boot">
      <div className="boot-card">
        <div className="boot-brand">JIGJIGA</div>
        <h1>Briefing access</h1>
        <p>
          Registry includes owner names and phone numbers. Enter the briefing code to continue.
        </p>
        <form
          className="access-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().toLowerCase() === BRIEFING_CODE) {
              try {
                sessionStorage.setItem(KEY, '1');
              } catch {
                /* ignore */
              }
              setOk(true);
              return;
            }
            setErr('Incorrect code');
          }}
        >
          <input
            type="password"
            autoComplete="off"
            placeholder="Briefing code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setErr('');
            }}
            aria-label="Briefing access code"
          />
          <button type="submit" className="btn primary">
            Enter
          </button>
        </form>
        {err ? <p className="boot-hint" style={{ color: '#fde2e4' }}>{err}</p> : null}
        <p className="boot-hint">Ask the project owner for the briefing code.</p>
      </div>
    </div>
  );
}
