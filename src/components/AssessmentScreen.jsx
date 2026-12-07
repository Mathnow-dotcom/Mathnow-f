import React, { useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { MathGameContext } from '../App.jsx';
import { assessmentStart, assessmentUpdate, programProgress } from '../api/mathApi.js';
import SessionTimer from './ui/SessionTimer.jsx';
import '../styles/Assessment.css';
import '../styles/ClassroomTransitions.css';
import '../styles/ActiveRun.css';

const READINESS_CODE = '123';

export default function AssessmentScreen({ flow = 'learning', type, part = null }) {
  const ctx = useContext(MathGameContext);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const testType = type || (pathname === '/test-d' ? 'D' : pathname === '/test-c' ? 'C' : pathname === '/test-b' ? 'B' : 'A');
  const legacy = flow === 'legacy';
  const returnPath = legacy ? '/test-selection' : '/operations';
  const [attempt, setAttempt] = useState(null);
  const [additionPart, setAdditionPart] = useState(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingNext, setSavingNext] = useState(false);
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState('');
  const [readinessCode, setReadinessCode] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const session = useRef(crypto.randomUUID());
  const current = useRef(null);
  const alive = useRef(true);
  const locked = useRef(false);
  const queue = useRef(Promise.resolve());
  const pin = ctx.childPin;
  const beginKey = useRef(crypto.randomUUID());
  const ended = useRef(false);
  const draftKey = (a) => `math-assessment-draft-${pin}-${a.id}-${a.position}`;

  const apply = (a) => {
    if (!alive.current) return;
    current.current = a;
    setAttempt(a);
    setAnswer(a && !a.completed ? sessionStorage.getItem(draftKey(a)) || '' : '');
    if (a?.abandoned) { ended.current = true; setRunning(false); setError("This test has ended. Start a new test."); beginKey.current = crypto.randomUUID(); }
  };
  // Serialize heartbeat/end/answer traffic so a delayed response cannot replace a newer question.
  const enqueue = (work) => {
    const next = queue.current.catch(() => {}).then(work);
    queue.current = next;
    return next;
  };
  const update = (action, value) => enqueue(async () => {
    const a = current.current;
    if (!a || a.completed || a.abandoned) return;
    const next = await assessmentUpdate(pin, a.id, { session: session.current, position: a.position, action, answer: value });
    if (action === 'answer' || next.abandoned) {
      sessionStorage.removeItem(draftKey(a));
      apply(next);
    }
  });

  useEffect(() => {
    alive.current = true;
    if (!ctx.isLoggedIn) return;
    let cancelled = false;
    if (testType === 'A' && !legacy) programProgress(pin).then(p => {
      if (!cancelled && p.subject === 'add') setAdditionPart(p.part || null);
    }).catch(() => {}); // Label only; eligibility remains enforced by Start.
    setLoaded(true);
    return () => { cancelled = true; alive.current = false; };
  }, [pin, ctx.isLoggedIn, testType, flow, part]);

  // Send immediately on navigation/unload; do not wait for queued heartbeats.
  const endOnExit = () => {
    const a = current.current;
    if (!a || a.completed || a.abandoned || ended.current) return;
    ended.current = true;
    assessmentUpdate(pin, a.id, { session: session.current, position:a.position, action:'end' }).catch(() => {});
  };
  useEffect(() => {
    const hide = () => { endOnExit(); };
    const restore = event => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
      endOnExit();
    };
  }, [pin]);
  useEffect(() => {
    if (!running || attempt?.completed) return;
    const interval = window.setInterval(() => {
      if (!document.hidden && !ended.current) update('heartbeat').catch(e => { if (alive.current) setError(e.message); });
    }, 5000);
    return () => clearInterval(interval);
  }, [running, attempt?.completed, pin]);

  useEffect(() => {
    if (!attempt?.completed || !running) return;
    const timeout = setTimeout(() => navigate(returnPath, { replace: true }), 5000);
    return () => clearTimeout(timeout);
  }, [attempt?.completed, running, navigate, returnPath]);

  // Navigation leaves the attempt ended rather than resumable.
  useEffect(() => {
    if (!['/test-a', '/test-b', '/test-c', '/test-d', '/legacy-test-a', '/legacy-test-a-part-1', '/legacy-test-a-part-2', '/legacy-test-b', '/legacy-test-c-part-1', '/legacy-test-c-part-2', '/legacy-test-c-part-3', '/legacy-test-c-part-4', '/legacy-test-d-part-1', '/legacy-test-d-part-2', '/legacy-test-e'].includes(pathname) && running) {
      setRunning(false);
      if (current.current?.completed) apply(null);
    }
  }, [pathname, running]);

  const begin = async (event) => {
    event.preventDefault();
    if (!loaded || locked.current) return;
    if (readinessCode !== READINESS_CODE) {
      setError(`Enter ${READINESS_CODE} to start the test.`);
      return;
    }
    locked.current = true; setBusy(true); setError('');
    const key = beginKey.current;
    ended.current = false;
    try {
      const a = await enqueue(() => assessmentStart(pin, key, session.current, testType, flow, part));
      if (!alive.current || ended.current) {
        await assessmentUpdate(pin, a.id, {session:session.current, position:a.position, action:'end'});
        return;
      }
      apply(a);
      setReadinessCode(null);
      if (!a.abandoned) setRunning(true);
    } catch (e) { setError(e.message); }
    finally { locked.current = false; setBusy(false); }
  };
  const edit = (value) => {
    const next = value.replace(/[^0-9]/g, '').slice(0, 10);
    setAnswer(next);
    if (attempt) sessionStorage.setItem(draftKey(attempt), next);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (locked.current || !answer || document.hidden) return;
    locked.current = true; setBusy(true); setError('');
    const submitted = current.current;
    // Keep current.current at the confirmed position for ordered API traffic.
    // Only the display moves ahead; another answer cannot be submitted until this save is acknowledged.
    if (submitted?.nextProblem && submitted.position + 1 < submitted.count) {
      const preview = { ...submitted, position: submitted.position + 1, problem: submitted.nextProblem, nextProblem: null };
      // Commit the question and input reset during the click itself, before starting network work.
      flushSync(() => {
        setAttempt(preview);
        setAnswer(sessionStorage.getItem(draftKey(preview)) || '');
        setSavingNext(true);
      });
    }
    try { await update('answer', answer); }
    catch (e) { apply(submitted); setError(e.message); }
    finally { locked.current = false; setBusy(false); setSavingNext(false); }
  };
  const quitTest = async () => {
    if (locked.current) return;
    locked.current = true; setBusy(true);
    try { await update('end'); ended.current = true; }
    catch { endOnExit(); }
    finally {
      locked.current = false;
      setBusy(false);
      setRunning(false);
      navigate('/mode');
    }
  };

  if (!ctx.isLoggedIn) return <Navigate to={ctx.isQuittingRef?.current ? '/' : '/name'} replace />;
  const complete = running && attempt?.completed;
  const practicing = !running && readinessCode !== null;
  const showQuestion = practicing || (running && !complete);
  const showClassroomIntro = legacy && !running && !practicing;
  const keypadAnswer = practicing ? readinessCode : answer;
  const editKeypadAnswer = (value) => {
    if (!practicing) return edit(value);
    setReadinessCode(value.replace(/[^0-9]/g, '').slice(0, READINESS_CODE.length));
    setError('');
  };
  const goBackToInstructions = () => {
    setError('');
    setReadinessCode(null);
  };
  const displayPart = legacy ? part : testType === 'A' ? (attempt ? attempt.part : additionPart) : null;
  return (
    <main className={`assessment-page${showClassroomIntro ? ' assessment-page--classroom-intro' : ''}${running || practicing ? ' classroom-active-page' : ''}`}>
      <header className="assessment-toolbar assessment-student-toolbar">
        {running && !complete
          ? <button type="button" className="assessment-quit-button" disabled={busy} onClick={quitTest}>Quit test</button>
          : <button type="button" onClick={ctx.handleQuit}>Sign out</button>}
      </header>
      <section className={`assessment-card${showQuestion ? ' assessment-question-card' : !running ? ' assessment-start-card' : ''}`} aria-busy={busy}>
        {complete ? <>
          <h1 role="status">Test complete</h1><p>{legacy ? 'Returning to tests…' : 'Returning to your subjects…'}</p>
        </> : !showQuestion ? <>
          <h1>{{ A: 'Addition', B: 'Subtraction', C: 'Multiplication', D: 'Division', E: 'Squares & Roots' }[testType]}{displayPart ? ` — Part ${displayPart}` : ''}</h1>
          <p><strong>This is a timed test.</strong><br />Enter {READINESS_CODE} on the next screen to start the test.</p>
          <div className="assessment-card-actions">
            <button type="button" disabled={busy || !loaded} onClick={() => {
              setError('');
              setReadinessCode('');
            }}>I'm Ready</button>
            <button type="button" className="assessment-secondary" disabled={busy} onClick={() => navigate(returnPath)}>Back</button>
          </div>
        </> : <>
          <h1 className="assessment-problem">{practicing ? READINESS_CODE : attempt.problem}</h1>
          <form onSubmit={practicing ? begin : submit}>
            <label className="sr-only" htmlFor="test-answer">
              {practicing ? `Enter ${READINESS_CODE} to start the test` : 'Your answer'}
            </label>
            <input key={practicing ? 'readiness' : attempt.position} id="test-answer" autoFocus inputMode="none" pattern="[0-9]*" autoComplete="off"
              value={keypadAnswer} onChange={(event) => editKeypadAnswer(event.target.value)}
              disabled={busy && !savingNext} placeholder="Type answer" />
            <div className="assessment-keypad">
              {[1,2,3,4,5,6,7,8,9,'Clear',0].map(key => <button type="button" key={key} className={key === 'Clear' ? 'assessment-clear' : undefined} disabled={busy && !savingNext}
                onClick={() => editKeypadAnswer(key === 'Clear' ? '' : keypadAnswer + key)}>{key}</button>)}
              <button type="submit" className={keypadAnswer ? 'assessment-submit' : 'assessment-submit assessment-submit--empty'}
                disabled={busy || !keypadAnswer}>{practicing && busy ? 'Loading…' : 'Submit'}</button>
            </div>
          </form>
          {practicing && <button type="button" className="assessment-secondary" disabled={busy}
            onClick={goBackToInstructions}>Back</button>}
        </>}
        {error && <div role="alert" className="assessment-error">{error}</div>}
      </section>
      {ctx.showLearningTime && <aside className="assessment-timer"><SessionTimer accumulatedTime={ctx.totalTimeToday} /></aside>}
    </main>
  );
}
