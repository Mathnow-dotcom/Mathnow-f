import './styles/AdminTheme.css';
import './styles/ClassroomTransitions.css';
import CorrectionTransition from './components/CorrectionTransition.jsx';
import React, { useEffect, createContext, lazy, Suspense, useMemo, useRef } from 'react'; 
import useMathGame from './hooks/useMathGame.jsx';
import DailyStreakAnimation from './components/DailyStreakAnimation.jsx';
import GetReadyScreen from './components/GetReadyScreen.jsx';

// NEW: Lazy loading imports for Code Splitting
import SiblingCheckModal from './components/SiblingCheckModal.jsx';
const StartScreen = lazy(() => import('./components/StartScreen.jsx'));
const AssessmentScreen = lazy(() => import('./components/AssessmentScreen.jsx'));
const ProgramLearningGate = lazy(() => import('./components/ProgramLearningGate.jsx'));
const AssessmentReports = lazy(() => import('./components/AssessmentReports.jsx'));
const AssessmentReportDetail = lazy(() => import('./components/AssessmentReportDetail.jsx'));
const NameForm = lazy(() => import('./components/NameForm.jsx'));
const ThemePicker = lazy(() => import('./components/ThemePicker.jsx'));
const OperationPicker = lazy(() => import('./components/OperationPicker.jsx'));
const AssessmentSelection = lazy(() => import('./components/AssessmentSelection.jsx'));
const TablePicker = lazy(() => import('./components/TablePicker.jsx'));
const DifficultyPicker = lazy(() => import('./components/DifficultyPicker.jsx'));
const WordProblemCompletion = lazy(() => import('./components/WordProblemCompletion.jsx'));
const WordProblemBelt = lazy(() => import('./components/WordProblemBelt.jsx'));
const BlackBeltPicker = lazy(() => import('./components/BlackBeltPicker.jsx')); 
const QuizScreen = lazy(() => import('./components/QuizScreen.jsx'));
const ResultsScreen = lazy(() => import('./components/ResultsScreen.jsx'));
const WayToGoScreen = lazy(() => import('./components/WayToGoScreen.jsx'));
const LearningModule = lazy(() => import('./components/LearningModule.jsx'));
const MainLayout = lazy(() => import('./components/MainLayout.jsx'));
const VideoPlayerScreen = lazy(() => import('./components/VideoPlayerScreen.jsx'));
const GameModeIntroScreen = lazy(() => import('./components/GameModeIntroScreen.jsx'));
const GameModeScreen = lazy(() => import('./components/GameModeScreen.jsx'));
const GameModeExitScreen = lazy(() => import('./components/GameModeExitScreen.jsx'));
const GameModeVideoScreen = lazy(() => import('./components/GameModeVideoScreen.jsx'));
const GameModeVideoPlayer = lazy(() => import('./components/GameModeVideoPlayer.jsx'));
const GameModeVideoSelectScreen = lazy(() => import('./components/GameModeVideoSelectScreen.jsx'));
const GameModeSurfVideoScreen = lazy(() => import('./components/GameModeSurfVideoScreen.jsx'));
const GameModeSurfIntroScreen = lazy(() => import('./components/GameModeSurfIntroScreen.jsx'));
const GameModeSurfCompleteScreen = lazy(() => import('./components/GameModeSurfCompleteScreen.jsx'));
const GameModeLightningCompleteScreen = lazy(() => import('./components/GameModeLightningCompleteScreen.jsx'));
const GameModeRocketVideoScreen = lazy(() => import('./components/GameModeRocketVideoScreen.jsx'));
const GameModeRocketIntroScreen = lazy(() => import('./components/GameModeRocketIntroScreen.jsx'));
const GameModeRocketCompleteScreen = lazy(() => import('./components/GameModeRocketCompleteScreen.jsx'));
const GameModeBonusVideoIntroScreen = lazy(() => import('./components/GameModeBonusVideoIntroScreen.jsx'));
const GameModeBonusIntroScreen = lazy(() => import('./components/GameModeBonusIntroScreen.jsx'));
const UserQuestionStats = lazy(() => import('./components/UserQuestionStats.jsx'));
const AnalyticsScreen = lazy(() => import('./components/AnalyticsScreen.jsx'));
const AdminErrorLogs = lazy(() => import('./components/AdminErrorLogs.jsx'));
const AdminSettings = lazy(() => import('./components/AdminSettings.jsx'));

const SpeedTestScreen = lazy(() => import('./components/ui/SpeedTestScreen.jsx'));

import PreTestScreen from './components/PreTestScreen.jsx';
import PretestIntroScreen from './components/PretestIntroScreen.jsx';
import PretestResultScreen from './components/PretestResultScreen.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import StatusModal from './components/StatusModal.jsx';
import ScreenStatsDock from './components/ui/ScreenStatsDock.jsx';
import InactivityLogout from './components/InactivityLogout.jsx';

import { clearShootingStars } from './utils/mathGameLogic.js';
import audioManager from './utils/audioUtils.js';
import { syncMathGameBridgeStore } from './store/mathGameBridgeStore.js';

import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
const AdminDashboard = lazy(() => import('./components/AdminDashboard.jsx'));

export const MathGameContext = createContext({});

const InitialLoadingScreen = () => (
    <div 
            className="classroom-selection-page classroom-loading-screen fixed inset-0 z-[99] flex flex-col items-center justify-center px-4"
    >
        <svg className="animate-spin h-12 w-12 text-blue-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p className="classroom-selection-status mt-4 text-2xl font-semibold">Loading...</p>
    </div>
);

const App = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const ctx = useMathGame();
  const guardedPathRef = useRef(location.pathname);
  const isGuardedFlowPath =
    location.pathname.startsWith('/game-mode') ||
    location.pathname === '/quiz' ||
    location.pathname === '/learning' ||
    location.pathname === '/pretest' ||
    location.pathname === '/video' ||
    location.pathname === '/results' ||
    location.pathname === '/way-to-go' ||
    location.pathname === '/pretest-intro' ||
    location.pathname === '/pretest-result';
  const shouldGuardBrowserBack = isGuardedFlowPath;

    const { showSiblingCheck } = ctx;

  useEffect(() => () => clearShootingStars(), []);

  // stop sounds when leaving interactive screens
  useEffect(() => {
    if (location.pathname !== '/quiz' && location.pathname !== '/learning') {
      audioManager.stopAll?.();
    }
  }, [location.pathname]);

  // Keep game-mode timer aligned with backend timing:
  // run only on the question screen, pause on all other game-mode routes.
  useEffect(() => {
    const isGameMode = Boolean(ctx.isGameMode);
    if (!isGameMode) return;

    const isQuestionScreen =
      location.pathname === '/game-mode' &&
      Boolean(ctx.currentQuestion) &&
      !Boolean(ctx.isAwaitingInactivityResponse);

    if (isQuestionScreen) {
      if (Boolean(ctx.isTimerPaused)) {
        const pausedAt = Number(ctx.pausedTime);
        if (Number.isFinite(pausedAt) && pausedAt > 0) {
          ctx.setQuizStartTime?.((prev) => (prev ? prev + (Date.now() - pausedAt) : prev));
        }
        ctx.setPausedTime?.(0);
        ctx.setIsTimerPaused?.(false);
      }
      return;
    }

    if (!Boolean(ctx.isTimerPaused)) {
      ctx.setPausedTime?.(Date.now());
      ctx.setIsTimerPaused?.(true);
    }
  }, [
    location.pathname,
    ctx.isGameMode,
    ctx.currentQuestion,
    ctx.isAwaitingInactivityResponse,
    ctx.isTimerPaused,
    ctx.pausedTime,
    ctx.setIsTimerPaused,
    ctx.setPausedTime,
    ctx.setQuizStartTime,
  ]);

  // Route guards for stateful screens.
  useEffect(() => {
    if (ctx.isQuittingRef?.current || ctx.showQuitModal) return;

    const path = location.pathname;
    const hasQuestion = Boolean(ctx.currentQuestion);

    if (path === '/quiz') {
      if (!ctx.isQuizStarting && (!ctx.quizRunId || !hasQuestion)) {
        navigate('/belts', { replace: true });
      }
      return;
    }

    if (path === '/pretest') {
      if (!ctx.isQuizStarting && (!ctx.isPretest || !ctx.quizRunId || !hasQuestion)) {
        navigate('/levels', { replace: true });
      }
      return;
    }

    if (path === '/learning') {
      const hasLearningState =
        Boolean(ctx.showLearningModule) ||
        Boolean(ctx.interventionQuestion) ||
        (Array.isArray(ctx.preQuizPracticeItems) && ctx.preQuizPracticeItems.length > 0) ||
        Boolean(ctx.pendingSurfPractice) ||
        Boolean(ctx.pendingRocketPractice);

      if (ctx.isQuizStarting) return;

      if (!hasLearningState) {
        // Resume active run instead of dropping to belts during learning->quiz/game transition.
        if (ctx.quizRunId && hasQuestion) {
          if (ctx.isGameMode) {
            navigate('/game-mode', { replace: true });
          } else if (ctx.isPretest) {
            navigate('/pretest', { replace: true });
          } else {
            navigate('/quiz', { replace: true });
          }
        } else {
          navigate('/belts', { replace: true });
        }
      }
      return;
    }
  }, [
    location.pathname,
    ctx.quizRunId,
    ctx.currentQuestion,
    ctx.isQuizStarting,
    ctx.isPretest,
    ctx.isGameMode,
    ctx.interventionQuestion,
    ctx.preQuizPracticeItems,
    ctx.pendingSurfPractice,
    ctx.pendingRocketPractice,
    ctx.showQuitModal,
    ctx.isQuittingRef,
    navigate,
  ]);

  // Block browser back during quiz/game flow and reuse the existing quit modal.
  useEffect(() => {
    if (!shouldGuardBrowserBack) return;

    guardedPathRef.current = location.pathname;

    const pushBackGuardState = (targetPath = guardedPathRef.current) => {
      window.history.pushState({ mathBackGuard: true }, '', targetPath);
    };

    pushBackGuardState();

    const handlePopState = () => {
      const guardedPath = guardedPathRef.current || '/';
      if (window.location.pathname !== guardedPath) {
        navigate(guardedPath, { replace: true });
      }
      ctx.setShowQuitModal?.(true);
      pushBackGuardState(guardedPath);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [shouldGuardBrowserBack, location.pathname, ctx.setShowQuitModal]);

  const providerValue = useMemo(() => ({ ...ctx, navigate }), [ctx, navigate]);
  const showScreenStatsDock = useMemo(() => {
    const routesWithStats = new Set([
      '/game-mode',
      '/game-mode-intro',
      '/game-mode-exit',
      '/game-mode-lightning-complete',
      '/game-mode-surf-intro',
      '/game-mode-surf-complete',
      '/game-mode-rocket-intro',
      '/game-mode-rocket-complete',
      '/game-mode-bonus-intro',
      '/learning',
      '/pretest-intro',
      '/pretest-result',
    ]);
    return routesWithStats.has(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    syncMathGameBridgeStore(providerValue);
  }, [providerValue]);

  return (
    <MathGameContext.Provider value={providerValue}>
      {/* NEW: Use Suspense to show a fallback while waiting for code to load */}
      <Suspense fallback={location.pathname === "/learning" || ctx.interventionQuestion ? <CorrectionTransition /> : <InitialLoadingScreen />}>
      <Routes>
        <Route path="/mode" element={<AssessmentSelection />} />
        <Route path="/test-selection" element={<AssessmentSelection tests />} />
        {['A', 'B', 'E'].map(type => <Route key={type} path={`/legacy-test-${type.toLowerCase()}`}
          element={<AssessmentScreen key={`legacy-${type}`} type={type} flow="legacy" />} />)}
        {[1, 2].map(part => <Route key={part} path={`/legacy-test-a-part-${part}`}
          element={<AssessmentScreen key={`legacy-add-${part}`} type="A" flow="legacy" part={part} />} />)}
        <Route path="/legacy-test-c" element={<Navigate to="/test-selection" replace />} />
        {[1, 2, 3, 4].map(part => <Route key={part} path={`/legacy-test-c-part-${part}`}
          element={<AssessmentScreen key={`legacy-mul-${part}`} type="C" flow="legacy" part={part} />} />)}
        <Route path="/legacy-test-d" element={<Navigate to="/test-selection" replace />} />
        {[1, 2].map(part => <Route key={`legacy-div-${part}`} path={`/legacy-test-d-part-${part}`}
          element={<AssessmentScreen key={`legacy-div-${part}`} type="D" flow="legacy" part={part} />} />)}
        <Route path="/test-a" element={<AssessmentScreen />} />
        <Route path="/test-b" element={<AssessmentScreen key="subtraction-test" />} />
        <Route path="/test-c" element={<AssessmentScreen key="multiplication-test" />} />
        <Route path="/test-d" element={<AssessmentScreen key="division-test" />} />
        <Route path="/admin/error-logs" element={<AdminErrorLogs />} />
        <Route path="/admin/tests" element={<AssessmentReports />} />
        <Route path="/admin/tests/:attemptId" element={<AssessmentReportDetail />} />
        <Route path="/" element={<StartScreen />} />
        <Route path="/name" element={<NameForm />} />
        
        <Route path="/admin-dashboard" element={<AdminDashboard />} />
        <Route path="/admin-settings" element={<AdminSettings />} />
        <Route path="/admin/user-stats/:pin/:name" element={<UserQuestionStats />} />
        <Route
            path="/admin/students/:pin/analytics"
            element={<AnalyticsScreen />}
          />

        {/* <Route path="/pretest" element={<PreTestScreen />} /> */}
        <Route path="/pretest-intro" element={<PretestIntroScreen />} />
        <Route path="/pretest-result" element={<PretestResultScreen />} />

        <Route path="/video" element={<VideoPlayerScreen />} />
        <Route path="/game-mode-video" element={<GameModeVideoScreen />} />  
        <Route path="/game-mode-video-select" element={<GameModeVideoSelectScreen />} /> 
        {/* Update this route to use the new path for the player */}
        <Route path="/game-mode-video-play/:videoName" element={<GameModeVideoPlayer />} />
        <Route path="/game-mode-lightning-complete" element={<GameModeLightningCompleteScreen />} />
        <Route path="/game-mode-surf-intro" element={<GameModeSurfIntroScreen />} />
        <Route path="/game-mode-surf-video/:kind" element={<GameModeSurfVideoScreen />} />
        <Route path="/game-mode-surf-complete" element={<GameModeSurfCompleteScreen />} />
        <Route path="/game-mode-rocket-intro" element={<GameModeRocketIntroScreen />} />
        <Route path="/game-mode-rocket-video/:kind" element={<GameModeRocketVideoScreen />} />
        <Route path="/game-mode-rocket-complete" element={<GameModeRocketCompleteScreen />} />
        <Route path="/game-mode-bonus-video-intro" element={<GameModeBonusVideoIntroScreen />} />
        <Route path="/game-mode-bonus-intro" element={<GameModeBonusIntroScreen />} />


        <Route path="/game-mode-intro" element={<GameModeIntroScreen />} />
        <Route path="/game-mode-exit" element={<GameModeExitScreen />} />
         <Route path="/game-mode" element={<GameModeScreen />} />
        <Route path="/learning" element={<LearningModule />} />



        <Route element={<MainLayout hideStats={showSiblingCheck || ctx.hideStatsUI} />}> 
          <Route path="/levels" element={<ProgramLearningGate><TablePicker /></ProgramLearningGate>} />
          <Route path="/belts" element={<DifficultyPicker />} />
          <Route path="/word-problems-complete" element={<WordProblemCompletion />} />
          <Route path="/word-problems" element={<WordProblemBelt />} />
          <Route path="/black" element={<BlackBeltPicker />} /> {/* ✅ BLACK ROUTE */}
          <Route path="/quiz" element={<QuizScreen />} />
          <Route path="/way-to-go" element={<WayToGoScreen />} />
          <Route path="/results" element={<ResultsScreen />} />
          <Route path="/theme" element={<ThemePicker />} />
          <Route path="/pretest" element={<PreTestScreen />} />
          <Route path="/operations" element={<OperationPicker />} />

        </Route>
      </Routes>
      </Suspense>

      {showScreenStatsDock && <ScreenStatsDock />}

      {(ctx.isInitialPrepLoading || ctx.isQuizStarting) && (
        ctx.isQuizStarting && location.pathname === '/learning'
          ? <CorrectionTransition foreground />
          : <GetReadyScreen />
      )}


     {/* --- DAILY STREAK ANIMATION OVERLAY (NEW COMPONENT) --- */}
      {ctx.showDailyStreakAnimation && ctx.streakCountToDisplay > 0 && (
        <DailyStreakAnimation
          streakCount={ctx.streakCountToDisplay}
        />
      )}
      
      {showSiblingCheck && <SiblingCheckModal />}


      {/* Optional overlays kept here if you use them */}
      {ctx.showQuitModal && (
        <div className="classroom-selection-page classroom-modal-screen fixed inset-0 z-50 p-4 animate-fade-in">
          <div className="classroom-modal-content relative flex items-center justify-center">
          <div className="relative w-full max-w-[520px] animate-pop-in">
            <div className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full bg-blue-400/30 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-12 -left-12 h-32 w-32 rounded-full bg-sky-400/20 blur-3xl" />
            <div className="rounded-[28px] bg-[linear-gradient(145deg,rgba(116,211,255,0.45),rgba(44,108,255,0.24),rgba(8,18,58,0.72))] p-[1.5px] shadow-[0_18px_48px_rgba(4,12,20,0.6),0_0_26px_rgba(44,108,255,0.18)]">
              <div className="relative overflow-hidden rounded-[26px] border border-[#bfe2ff]/15 bg-[radial-gradient(circle_at_top_left,_rgba(88,148,255,0.18),_rgba(16,36,101,0.94)_36%,_rgba(8,18,58,0.98)_100%)] backdrop-blur-md">
                <div className="pointer-events-none absolute -top-16 -right-12 h-32 w-32 rounded-full bg-blue-300/15 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-16 -left-12 h-32 w-32 rounded-full bg-sky-300/12 blur-3xl" />
                <div className="pointer-events-none absolute inset-y-6 right-4 w-24 rounded-full bg-[radial-gradient(circle,_rgba(99,179,255,0.16),_transparent_72%)] blur-2xl" />
                <div className="relative p-5 sm:p-6">
                  <div className="mx-auto mb-5 w-full rounded-2xl border border-[#bfe2ff]/12 bg-[linear-gradient(180deg,rgba(41,82,180,0.36),rgba(15,34,92,0.28))] px-4 py-4 text-center shadow-[inset_0_1px_0_rgba(194,225,255,0.16),inset_0_0_24px_rgba(44,108,255,0.14)]">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-white" style={{ fontFamily: 'Baloo 2, Comic Neue, cursive' }}>
                      Confirm To Quit ?
                    </h2>
                  </div>
                  <div className="flex w-full gap-3 sm:gap-4">
                    <button
                      className="h-14 flex-1 rounded-xl border border-[#bfe2ff]/20 bg-[linear-gradient(135deg,#2d74ff_0%,#1747c8_55%,#0f2a75_100%)] text-base font-black tracking-wide text-white shadow-[0_12px_24px_rgba(7,20,71,0.34),0_0_14px_rgba(44,108,255,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0 sm:text-lg"
                      onClick={ctx.handleConfirmQuit}
                    >
                      YES
                    </button>
                    <button
                      className="h-14 flex-1 rounded-xl border border-[#bfe2ff]/16 bg-[linear-gradient(180deg,rgba(255,255,255,0.96),rgba(214,235,255,0.92))] text-base font-black tracking-wide text-[#243c66] shadow-[0_12px_24px_rgba(7,20,71,0.2)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0 sm:text-lg"
                      onClick={ctx.handleCancelQuit}
                    >
                      NO
                    </button>
                  </div>
                </div>
                <div className="h-[2px] w-full bg-gradient-to-r from-[#74d3ff]/75 via-[#2d74ff]/70 to-[#74d3ff]/75" />
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

      {ctx.showResetModal && (
        <div className="fixed inset-0 z-50 p-4 animate-fade-in">
          <div
            className="absolute inset-0 bg-black"
            style={{
              backgroundImage: "url('/night_sky_landscape.jpg')",
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
            }}
          />
          <div className="absolute inset-0 bg-black/30" />
          <div className="relative flex h-full items-center justify-center">
          <div className="relative w-full max-w-[520px] animate-pop-in">
            <div className="pointer-events-none absolute -top-8 -right-8 h-24 w-24 rounded-full bg-cyan-300/30 blur-2xl" />
            <div className="pointer-events-none absolute -bottom-10 -left-10 h-28 w-28 rounded-full bg-sky-300/20 blur-2xl" />
            <div className="rounded-[28px] bg-gradient-to-br from-cyan-300/70 via-teal-300/56 to-sky-300/62 p-[1.5px] shadow-[0_18px_48px_rgba(4,12,20,0.6)]">
              <div className="relative overflow-hidden rounded-[26px] border border-white/15 bg-slate-900/62 backdrop-blur-md">
                <div className="pointer-events-none absolute -top-14 -right-12 h-28 w-28 rounded-full bg-cyan-300/18 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-16 -left-12 h-32 w-32 rounded-full bg-sky-300/12 blur-2xl" />
                <div className="relative p-5 sm:p-6">
                  <div className="mx-auto mb-5 w-full rounded-2xl border border-cyan-100/15 bg-slate-950/48 px-4 py-4 text-center shadow-[inset_0_0_24px_rgba(34,211,238,0.12)]">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-white" style={{ fontFamily: 'Baloo 2, Comic Neue, cursive' }}>
                      Confirm Reset Progress ?
                    </h2>
                  </div>
                  <div className="flex w-full gap-3 sm:gap-4">
                    <button
                      className="h-14 flex-1 rounded-xl border border-red-200/45 bg-red-600 text-base sm:text-lg font-black tracking-wide text-white shadow-lg shadow-red-900/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-500 active:translate-y-0"
                      onClick={ctx.handleConfirmReset}
                    >
                      Yes
                    </button>
                    <button
                      className="h-14 flex-1 rounded-xl border border-white/25 bg-slate-100 text-base sm:text-lg font-black tracking-wide text-slate-700 shadow-lg shadow-slate-900/20 transition-all duration-200 hover:-translate-y-0.5 hover:bg-white active:translate-y-0"
                      onClick={ctx.handleCancelReset}
                    >
                      No
                    </button>
                  </div>
                </div>
                <div className="h-[2px] w-full bg-gradient-to-r from-cyan-300/72 via-teal-300/66 to-sky-300/72" />
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

      {ctx.uiMessage && (
        <StatusModal
          type={ctx.uiMessage.type}
          title={ctx.uiMessage.title}
          message={ctx.uiMessage.message}
          enableAutoClose={ctx.uiMessage.type === 'error' || Boolean(ctx.uiMessage.navigateTo)}
          autoCloseMs={5000}
          primaryLabel={
            ctx.uiMessage.primaryLabel || (ctx.uiMessage.navigateTo ? 'Back' : 'OK')
          }
          secondaryLabel={ctx.uiMessage.secondaryLabel}
          onPrimary={() => {
            const target = ctx.uiMessage.navigateTo;
            ctx.clearUiMessage();
            if (target) {
              ctx.navigate(target);
            }
          }}
          onSecondary={() => ctx.clearUiMessage()}
        />
      )}
      <InactivityLogout active={ctx.isLoggedIn} pin={ctx.childPin} onLogout={ctx.handleConfirmQuit} />
    </MathGameContext.Provider>
  );
};

export default App;
