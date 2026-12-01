import React, { useContext } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { MathGameContext } from '../App.jsx';
import SessionTimer from './ui/SessionTimer.jsx';
import AdminBrand from './admin/AdminBrand.jsx';
import '../styles/Assessment.css';
import '../styles/ClassroomTransitions.css';

export default function AssessmentSelection({ tests = false }) {
  const ctx = useContext(MathGameContext);
  const navigate = useNavigate();
  if (!ctx.isLoggedIn) return <Navigate to="/name" replace />;
  return <main className="assessment-page assessment-selection-page classroom-transition-page">
    <AdminBrand className="classroom-screen-brand assessment-selection-brand" />
    <header className="assessment-toolbar assessment-student-toolbar">
      <button type="button" onClick={ctx.handleQuit}>Sign out</button>
    </header>
    <section className="assessment-card assessment-selection-card">
      <div className={`assessment-choices${tests ? '' : ' assessment-mode-choices'}`}>
        {tests ? [['a-part-1', 'Addition — Part 1'], ['a-part-2', 'Addition — Part 2'], ['b', 'Subtraction'], ['c-part-1', 'Multiplication — Part 1'], ['c-part-2', 'Multiplication — Part 2'], ['c-part-3', 'Multiplication — Part 3'], ['d', 'Division']].map(([type, label]) =>
          <button key={type} onClick={() => navigate(`/legacy-test-${type}`)}>{label}</button>) : <>
          <button onClick={() => navigate('/operations')}>LEARN</button>
          <button onClick={() => navigate('/test-selection')}>TAKE A TEST</button>
        </>}
      </div>
      {tests && <button className="assessment-secondary" onClick={() => navigate('/mode')}>Back</button>}
    </section>
    <aside className="assessment-timer"><SessionTimer accumulatedTime={ctx.totalTimeToday} /></aside>
  </main>;
}
