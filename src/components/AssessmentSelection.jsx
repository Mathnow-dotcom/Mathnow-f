import React, { useContext, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { MathGameContext } from '../App.jsx';
import { standaloneTestAvailability } from '../api/mathApi.js';
import SessionTimer from './ui/SessionTimer.jsx';
import '../styles/Assessment.css';
import '../styles/ClassroomTransitions.css';

const standaloneTests = [
  ['A', 1, 'Addition — Part 1'],
  ['A', 2, 'Addition — Part 2'],
  ['B', null, 'Subtraction'],
  ['C', 1, 'Multiplication — Part 1'],
  ['C', 2, 'Multiplication — Part 2'],
  ['C', 3, 'Multiplication — Part 3'],
  ['C', 4, 'Multiplication — Part 4'],
  ['D', 1, 'Division — Part 1'],
  ['D', 2, 'Division — Part 2'],
  ['E', null, 'Squares & Roots'],
];

export default function AssessmentSelection({ tests = false }) {
  const ctx = useContext(MathGameContext);
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState(null);
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), [tests, ctx.childPin]);

  const selectTest = async (type, part, path) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setNotice(null);
    try {
      const { blockReason } = await standaloneTestAvailability(ctx.childPin, type, part, controller.signal);
      if (controller.signal.aborted) return;
      if (blockReason) setNotice({ path, message: blockReason });
      else navigate(path);
    } catch {
      if (!controller.signal.aborted) {
        setNotice({ path, message: 'Could not check this test. Please try again.' });
      }
    } finally {
      request.current = null;
      setChecking(false);
    }
  };

  if (!ctx.isLoggedIn) return <Navigate to="/name" replace />;
  return <main className="assessment-page assessment-selection-page classroom-transition-page">
    <header className="assessment-toolbar assessment-student-toolbar">
      <button type="button" onClick={ctx.handleQuit}>Sign out</button>
    </header>
    <section className="assessment-card assessment-selection-card">
      <div className={`assessment-choices${tests ? '' : ' assessment-mode-choices'}`}>
        {tests ? standaloneTests.map(([type, part, label]) => {
          const path = `/legacy-test-${type.toLowerCase()}${part ? `-part-${part}` : ''}`;
          return <React.Fragment key={path}>
            <button type="button" disabled={checking} onClick={() => selectTest(type, part, path)}>{label}</button>
            {notice?.path === path && <div role="alert" className="assessment-error"
              ref={element => element?.scrollIntoView({ block: 'nearest' })}>{notice.message}</div>}
          </React.Fragment>;
        }) : <>
          <button onClick={() => navigate('/operations')}>LEARN</button>
          <button onClick={() => navigate('/test-selection')}>TAKE A TEST</button>
        </>}
      </div>
      {tests && <button className="assessment-secondary" onClick={() => {
        request.current?.abort();
        navigate('/mode');
      }}>Back</button>}
    </section>
    <aside className="assessment-timer"><SessionTimer accumulatedTime={ctx.totalTimeToday} /></aside>
  </main>;
}
