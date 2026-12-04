// src/hooks/useMathGame.jsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import audioManager from '../utils/audioUtils.js';
import { themeConfigs } from '../utils/mathGameLogic.js';

// Import API functions
import {
  authLogin,
  authDemoLogin,
  mapQuestionToFrontend,
  quizHandleInactivity,
  quizPracticeAnswer,
  quizPrepare,
  quizStart,
  quizComplete,
  quizSubmitAnswer,
  userGetOperations,
  userGetProgress,
  userResetProgress,
  userUpdateTheme,
  userUsageHeartbeat,
  userUsageStart,
  userUsageStop,
} from '../api/mathApi.js';
import {
  DEFAULT_OPERATION,
  normalizeOperation,
} from '../config/modulesConfig.js';
import { useConfigProgressDomain } from './domains/useConfigProgressDomain.js';
import { buildGameModeSlice } from './slices/gameModeSlice.js';
import { buildPretestSlice } from './slices/pretestSlice.js';
import { buildQuizSlice } from './slices/quizSlice.js';
import { buildUiSlice } from './slices/uiSlice.js';
import {
  resolveInactivityThresholdMs,
  readStoredNumber,
  resolvePretestInactivityThresholdMs,
} from './helpers/mathGameHelpers.js';
import { useInactivityTimerEffect } from './effects/useInactivityTimerEffect.js';
import { usePretestCountdownEffect } from './effects/usePretestCountdownEffect.js';
import { useQuizTimerEffect } from './effects/useQuizTimerEffect.js';

// Auto-import all game mode videos and thumbnails from public/game-videos
const videoModules = import.meta.glob('/public/game-videos/*.mp4', { as: 'url' });
const thumbJpgModules = import.meta.glob('/public/game-videos/*.jpg', { as: 'url' });
const thumbPngModules = import.meta.glob('/public/game-videos/*.png', { as: 'url' });
const surfVideoModules = import.meta.glob('/public/surf-videos/*.mp4', { as: 'url' });
const surfThumbJpgModules = import.meta.glob('/public/surf-videos/*.jpg', { as: 'url' });
const surfThumbPngModules = import.meta.glob('/public/surf-videos/*.png', { as: 'url' });
const rocketVideoModules = import.meta.glob('/public/rocket-videos/*.mp4', { as: 'url' });
const rocketThumbJpgModules = import.meta.glob('/public/rocket-videos/*.jpg', { as: 'url' });
const rocketThumbPngModules = import.meta.glob('/public/rocket-videos/*.png', { as: 'url' });
const bonusVideoModules = import.meta.glob('/public/bonus-videos/*.mp4', { as: 'url' });
const bonusThumbJpgModules = import.meta.glob('/public/bonus-videos/*.jpg', { as: 'url' });
const bonusThumbPngModules = import.meta.glob('/public/bonus-videos/*.png', { as: 'url' });

// Default config values used before backend config is loaded.
const DEFAULT_INACTIVITY_TIMEOUT_MS = 5000;
const DEFAULT_PRETEST_INACTIVITY_TIMEOUT_MS = 3000;
const DEFAULT_LIGHTNING_TARGET = 100;
const DEFAULT_LIGHTNING_FAST_MS = 2000;
const DEFAULT_PRETEST_QUESTION_COUNT = 20;
const DEFAULT_PRETEST_TIME_LIMIT_MS = 50000;
const DEFAULT_BONUS_VIDEO_INTERVAL_CORRECT = 4;
// A background tab may be throttled or suspended. Short tab switches are part
// of the same authenticated session; a longer gap is not safe to credit.
// Keep this aligned with the five-minute application inactivity logout, with a
// small allowance for browser timer scheduling.
const MAX_BACKGROUND_USAGE_GAP_MS = 5 * 60_000 + 15_000;
const GAME_MODE_PRE_REWARD_PREVIEW_MS = 250;
const ROCKET_VIDEO_FALLBACKS = [
  {
    name: 'Jetpack',
    url: '/rocket-videos/Jetpack.mp4',
    thumbnailUrl: '/rocket-videos/Jetpack.png',
  },
  {
    name: 'Concert',
    url: '/rocket-videos/Concert.mp4',
    thumbnailUrl: '/rocket-videos/Concert.png',
  },
];
const BONUS_VIDEO_FALLBACKS = [
  {
    name: 'Drums',
    url: '/bonus-videos/Drums.mp4',
    thumbnailUrl: '/bonus-videos/Drums.png',
  },
  {
    name: 'IceSkating',
    url: '/bonus-videos/IceSkating.mp4',
    thumbnailUrl: '/bonus-videos/IceSkating.png',
  },
];
// Rocket flow should be on by default once Surf is completed.
// Opt-out switches:
// - VITE_ENABLE_ROCKET_MODE=false
// - localStorage.setItem('math-enable-rocket-mode', '0')
const ENABLE_ROCKET_MODE =
  import.meta.env.VITE_ENABLE_ROCKET_MODE !== 'false' &&
  localStorage.getItem('math-enable-rocket-mode') !== '0';
const INACTIVITY_TIMEOUT_STORAGE_KEY = 'math-inactivity-ms';
const PRETEST_INACTIVITY_TIMEOUT_STORAGE_KEY = 'math-pretest-inactivity-ms';
const LIGHTNING_TARGET_STORAGE_KEY = 'math-lightning-target';
const LIGHTNING_FAST_MS_STORAGE_KEY = 'math-lightning-fast-ms';
const GAME_MODE_STORAGE_KEYS = [
  'game-mode-belt',
  'game-mode-table',
  'game-mode-operation',
  'game-mode-pin',
];

const shouldStartWithEmptyIdentity = () =>
  typeof window !== 'undefined' && window.location.pathname === '/name';

const LEARNING_ROUTES = new Set([
  '/operations', '/levels', '/belts', '/black', '/learning', '/quiz',
  '/word-problems', '/word-problems-complete',
  '/pretest', '/pretest-intro', '/pretest-result', '/way-to-go', '/results', '/video',
  '/test-a', '/test-b', '/test-c', '/test-d',
  '/game-mode',
]);

const useMathGame = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname.toLowerCase().replace(/\/+$/, '');

  // ---------- global nav/state ----------
  const [selectedTable, setSelectedTable] = useState(null); // level (1..6)
  const [selectedDifficulty, setSelectedDifficulty] = useState(null); // belt or black-x
  const [quizRunId, setQuizRunId] = useState(null); // Backend quiz run ID
  const [playFactVideoAfterStreak, setPlayFactVideoAfterStreak] = useState(false);
  const [hideStatsUI, setHideStatsUI] = useState(false);

  // Learning module/Practice state
  const [showLearningModule, setShowLearningModule] = useState(false);
  const [learningModuleContent, setLearningModuleContent] = useState('');
  const [pendingDifficulty, setPendingDifficulty] = useState(null);
  const [interventionQuestion, setInterventionQuestion] = useState(null); // Question object for intervention
  const [preQuizPracticeItems, setPreQuizPracticeItems] = useState([]); // Questions array from /prepare

  // Quiz/result UI
  const [isAnimating, setIsAnimating] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [quizProgress, setQuizProgress] = useState(0);
  const [correctCount, setCorrectCount] = useState(0); // Daily total score
  const [sessionCorrectCount, setSessionCorrectCount] = useState(0); // Session Score
  const [grandTotalCorrect, setGrandTotalCorrect] = useState(0); // New Grand Total Score
  const [wrongCount, setWrongCount] = useState(0);
  const [questionTimes, setQuestionTimes] = useState([]);
  const [answerSymbols, setAnswerSymbols] = useState([]);
  const [currentQuestion, setCurrentQuestion] = useState(null); // Full question object
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [maxQuestions, setMaxQuestions] = useState(10);
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [lightningTargetCorrect, setLightningTargetCorrect] = useState(() =>
    readStoredNumber(LIGHTNING_TARGET_STORAGE_KEY, DEFAULT_LIGHTNING_TARGET)
  );
  const [lightningFastThresholdMs, setLightningFastThresholdMs] = useState(() =>
    readStoredNumber(LIGHTNING_FAST_MS_STORAGE_KEY, DEFAULT_LIGHTNING_FAST_MS)
  );
  const [inactivityTimeoutMs, setInactivityTimeoutMs] = useState(() => {
    return readStoredNumber(INACTIVITY_TIMEOUT_STORAGE_KEY, DEFAULT_INACTIVITY_TIMEOUT_MS);
  });
  const [pretestInactivityTimeoutMs, setPretestInactivityTimeoutMs] = useState(() =>
    readStoredNumber(
      PRETEST_INACTIVITY_TIMEOUT_STORAGE_KEY,
      DEFAULT_PRETEST_INACTIVITY_TIMEOUT_MS
    )
  );

  // --- GAME MODE STATE ---
  const [isGameMode, setIsGameMode] = useState(false);
  const [gameModeType, setGameModeType] = useState(null); // 'lightning' | 'surf' | 'rocket' | 'bonus'
  const [lightningCount, setLightningCount] = useState(0);
  const [lightningCycleStart, setLightningCycleStart] = useState(0);
  const [showWayToGoAfterFailure, setShowWayToGoAfterFailure] = useState(false);
  const [gameModeLevel, setGameModeLevel] = useState(1);
  const [shouldExitAfterVideo, setShouldExitAfterVideo] = useState(false);
  const [pendingSurfPractice, setPendingSurfPractice] = useState(false);
  const [pendingRocketPractice, setPendingRocketPractice] = useState(false);
  const [rocketPracticeFact, setRocketPracticeFact] = useState(null);
  const [rocketPracticeReverse, setRocketPracticeReverse] = useState(null);
  const [surfResumeAfterVideo, setSurfResumeAfterVideo] = useState(false);
  const [rocketResumeAfterVideo, setRocketResumeAfterVideo] = useState(false);
  const [bonusResumeAfterVideo, setBonusResumeAfterVideo] = useState(false);
  const [videoOptions, setVideoOptions] = useState(null); // { option1, option2 }
  const [videoList, setVideoList] = useState([]);
  const [surfVideoList, setSurfVideoList] = useState([]);
  const [rocketVideoList, setRocketVideoList] = useState([]);
  const [bonusVideoList, setBonusVideoList] = useState([]);
  const [lastAnswerMeta, setLastAnswerMeta] = useState(null);
  const [shouldGoToLightningCompleteAfterVideo, setShouldGoToLightningCompleteAfterVideo] = useState(false);
  const [shouldGoToRocketIntroAfterVideo, setShouldGoToRocketIntroAfterVideo] = useState(false);
  const [shouldGoToSurfCompleteAfterVideo, setShouldGoToSurfCompleteAfterVideo] = useState(false);
  const [shouldGoToRocketCompleteAfterVideo, setShouldGoToRocketCompleteAfterVideo] = useState(false);

// { isCorrect, isFast }

  // Surf mode progress (backend-driven)
  const [surfQuizNumber, setSurfQuizNumber] = useState(1);
  const [surfCorrectStreak, setSurfCorrectStreak] = useState(0);
  const [completedSurfQuizzes, setCompletedSurfQuizzes] = useState(0);
  const [surfQuizzesRequired, setSurfQuizzesRequired] = useState(5);
  const [questionsPerQuiz, setQuestionsPerQuiz] = useState(4);
  const [rocketQuizNumber, setRocketQuizNumber] = useState(1);
  const [rocketCorrectStreak, setRocketCorrectStreak] = useState(0);
  const [completedRocketQuizzes, setCompletedRocketQuizzes] = useState(0);
  const [rocketQuizzesRequired, setRocketQuizzesRequired] = useState(5);
  const [rocketQuestionsPerQuiz, setRocketQuestionsPerQuiz] = useState(5);
  const [bonusCorrectStreak, setBonusCorrectStreak] = useState(0);
  const [bonusLightningCount, setBonusLightningCount] = useState(0);
  const [bonusStarCount, setBonusStarCount] = useState(0);
  const [bonusBadgeSequence, setBonusBadgeSequence] = useState([]);
  const [bonusVideoIntervalCorrect, setBonusVideoIntervalCorrect] = useState(
    DEFAULT_BONUS_VIDEO_INTERVAL_CORRECT
  );


  // { symbol: '⚡' | '✓' | '✗', isCorrect: boolean }
  const [currentAnswerSymbol, setCurrentAnswerSymbol] = useState(null);

  // These are kept for minimal UI breakage. We now let backend decide "practice" needs.
  const [isGameModePractice, setIsGameModePractice] = useState(false);
  const [gameModeInterventionIndex, setGameModeInterventionIndex] = useState(null);

  // --- STREAK STATE ---
  const [currentQuizStreak, setCurrentQuizStreak] = useState(0);
  const [transientStreakMessage, setTransientStreakMessage] = useState(null);
  const [streakPosition, setStreakPosition] = useState(0);

  // Timers
  const [quizStartTime, setQuizStartTime] = useState(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [wordProblemRemainingAtStartMs, setWordProblemRemainingAtStartMs] = useState(1200000);
  const [dailyTotalMs, setDailyTotalMs] = useState(0);
  const [totalTimeToday, setTotalTimeToday] = useState(0);
  const [pausedTime, setPausedTime] = useState(0);
  const [isTimerPaused, setIsTimerPaused] = useState(false);

  const updateDailyTotalMs = useCallback((nextMs, { force = false } = {}) => {
    if (!Number.isFinite(nextMs)) return;
    setDailyTotalMs((prev) => (force ? nextMs : Math.max(prev, nextMs)));
  }, []);

  const applyDailyStatsTotalMs = useCallback(
    (totalActiveMs, { force = false, skipSessionAdjust = false } = {}) => {
      if (!Number.isFinite(totalActiveMs)) return;
      let nextBase = totalActiveMs;
      if (!skipSessionAdjust && quizStartTime && !isTimerPaused) {
        const sessionElapsedMs = Date.now() - quizStartTime;
        nextBase = Math.max(0, totalActiveMs - sessionElapsedMs);
      }
      updateDailyTotalMs(nextBase, { force });
    },
    [quizStartTime, isTimerPaused, updateDailyTotalMs]
  );

  // Identity and Progress
  const [selectedTheme, setSelectedTheme] = useState(null);
  const [userThemeKey, setUserThemeKey] = useState(null);
  const [childName, setChildName] = useState(() => {
    if (shouldStartWithEmptyIdentity()) return '';
    return localStorage.getItem('math-child-name') || '';
  });
  const [childAge, setChildAge] = useState(() => localStorage.getItem('math-child-age') || '');
  const [childPin, setChildPin] = useState(() => {
    if (shouldStartWithEmptyIdentity()) return '';
    return localStorage.getItem('math-child-pin') || '';
  });
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const showLearningTime = isLoggedIn && (
    LEARNING_ROUTES.has(pathname) ||
    pathname.startsWith('/game-mode-') ||
    (pathname === '/theme' && Boolean(location.state?.programEntry))
  );
  const usageSessionRef = useRef(null);
  const usageLifecycleRef = useRef(Promise.resolve());
  const usageBaseMsRef = useRef(0);
  const usageSyncedAtRef = useRef(0);
  const usageDateRef = useRef(null);

  const applyAppUsage = useCallback((usage) => {
    const todayUsageMs = Number(usage?.todayUsageMs);
    if (!Number.isFinite(todayUsageMs)) return;
    usageBaseMsRef.current = Math.max(0, todayUsageMs);
    usageSyncedAtRef.current = Date.now();
    usageDateRef.current = usage?.date || null;
    setTotalTimeToday(Math.floor(usageBaseMsRef.current / 1000));
  }, []);

  const stopAppUsage = useCallback((inactiveDurationMs = null) => {
    const sessionId = usageSessionRef.current;
    if (!sessionId || !childPin) return;
    usageSessionRef.current = null;
    usageLifecycleRef.current = usageLifecycleRef.current.then(() =>
      userUsageStop(sessionId, childPin, inactiveDurationMs)
    ).catch((error) => {
      console.warn('Failed to stop learning time:', error?.message || error);
    });
  }, [childPin]);
  const {
    selectedOperation,
    setSelectedOperation,
    tableProgress,
    setTableProgress,
    progressByOperation,
    setProgressByOperation,
    operationsMeta,
    flowMode,
    applyOperationMeta,
    applyProgressPayload,
    refreshOperationAndProgress,
    syncConfigFromStorage,
  } = useConfigProgressDomain({
    childPin,
    userGetOperations,
    userGetProgress,
    lightningTargetStorageKey: LIGHTNING_TARGET_STORAGE_KEY,
    lightningFastMsStorageKey: LIGHTNING_FAST_MS_STORAGE_KEY,
    inactivityTimeoutStorageKey: INACTIVITY_TIMEOUT_STORAGE_KEY,
    pretestInactivityTimeoutStorageKey: PRETEST_INACTIVITY_TIMEOUT_STORAGE_KEY,
    defaultLightningTarget: DEFAULT_LIGHTNING_TARGET,
    defaultLightningFastMs: DEFAULT_LIGHTNING_FAST_MS,
    defaultInactivityTimeoutMs: DEFAULT_INACTIVITY_TIMEOUT_MS,
    defaultPretestInactivityTimeoutMs: DEFAULT_PRETEST_INACTIVITY_TIMEOUT_MS,
    setLightningTargetCorrect,
    setLightningFastThresholdMs,
    setInactivityTimeoutMs,
    setPretestInactivityTimeoutMs,
  });

  const [currentStreak, setCurrentStreak] = useState(0);
  const [showDailyStreakAnimation, setShowDailyStreakAnimation] = useState(false);
  const [streakCountToDisplay, setStreakCountToDisplay] = useState(0);

  const [tempNextRoute, setTempNextRoute] = useState(null);

  // Misc UI
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [uiMessage, setUiMessage] = useState(null);

  // LOGIN & SIBLING CHECK STATE
  const [isLoginLoading, setIsLoginLoading] = useState(false);
  const [showSiblingCheck, setShowSiblingCheck] = useState(false);
  const [loginPendingName, setLoginPendingName] = useState(null);
  const [loginPendingResponse, setLoginPendingResponse] = useState(null);

  const [isQuizStarting, setIsQuizStarting] = useState(false);
  const [isAwaitingInactivityResponse, setIsAwaitingInactivityResponse] = useState(false);

  const [isInitialPrepLoading, setIsInitialPrepLoading] = useState(false);

  // --- PRE-TEST STATE (unchanged) ---
  const [preTestSection, setPreTestSection] = useState('addition');
  const [preTestQuestions, setPreTestQuestions] = useState([]);
  const [preTestCurrentQuestion, setPreTestCurrentQuestion] = useState(0);
  const [preTestScore, setPreTestScore] = useState(0);
  const [preTestTimerActive, setPreTestTimerActive] = useState(false);
  const [preTestTimer, setPreTestTimer] = useState(0);
  const [preTestResults, setPreTestResults] = useState(null);
  const [completedSections, setCompletedSections] = useState({});
  const [showPreTestPopup, setShowPreTestPopup] = useState(false);

  // --- PRETEST STATE (backend-driven) ---
  const [isPretest, setIsPretest] = useState(false);
  const [pretestQuestionCount, setPretestQuestionCount] = useState(DEFAULT_PRETEST_QUESTION_COUNT);
  const [pretestTimeLimitMs, setPretestTimeLimitMs] = useState(DEFAULT_PRETEST_TIME_LIMIT_MS);
  const [pretestRemainingMs, setPretestRemainingMs] = useState(null);
  const [pretestResult, setPretestResult] = useState(null);
  const [pretestTimerRunning, setPretestTimerRunning] = useState(false);
  const [isPretestIntroVisible, setIsPretestIntroVisible] = useState(false);

  const [showSpeedTest] = useState(false);
  const [speedTestPopupVisible] = useState(false);
  const [speedTestPopupAnimation] = useState('animate-pop-in');
  const [speedTestNumbers] = useState([]);
  const [currentSpeedTestIndex] = useState(-1);
  const [speedTestStartTime] = useState(null);
  const [speedTestTimes] = useState([]);
  const [speedTestComplete] = useState(false);
  const [speedTestStarted] = useState(false);
  const [speedTestCorrectCount] = useState(0);
  const [speedTestShowTick] = useState(false);
  const [studentReactionSpeed] = useState(1.0);
  const [lastQuestion, setLastQuestion] = useState('');

  // Internal state for timer/network
  const questionStartTimestamp = useRef(null);
  const pretestTimerStartRef = useRef(null);
  const pretestTimerInitialRef = useRef(null);
  const pretestIntroGoResolverRef = useRef(null);
  const inactivityTimeoutId = useRef(null);
  const isQuittingRef = useRef(false);
  const startQuizLockRef = useRef(false);
  const quizDisruptionStreakRef = useRef(0);

  // --- CLIENT-SIDE HELPERS ---
  const determineMaxQuestions = useCallback((difficulty) => {
    if (difficulty === 'word-problems' || (difficulty && difficulty.startsWith('black'))) return 20;
    return 10;
  }, []);

  const symbolTimeoutRef = useRef(null);

const showAnswerSymbolFor300ms = useCallback((payload) => {
  // clear any previous timeout (prevents overlap)
  if (symbolTimeoutRef.current) {
    clearTimeout(symbolTimeoutRef.current);
  }

  setCurrentAnswerSymbol(payload);

  symbolTimeoutRef.current = setTimeout(() => {
    setCurrentAnswerSymbol(null);
    symbolTimeoutRef.current = null;
  }, 500);
}, []);

  const rebuildBonusBadgeSequence = useCallback((lightningCount, starCount, latestBadge) => {
    const safeLightningCount = Math.max(0, Number.isFinite(lightningCount) ? lightningCount : 0);
    const safeStarCount = Math.max(0, Number.isFinite(starCount) ? starCount : 0);
    const total = safeLightningCount + safeStarCount;

    if (total === 0) {
      setBonusBadgeSequence([]);
      return;
    }

    setBonusBadgeSequence((prev) => {
      const kept = [];
      let usedLightning = 0;
      let usedStar = 0;

      (Array.isArray(prev) ? prev : []).forEach((badge) => {
        if (badge === 'lightning' && usedLightning < safeLightningCount) {
          kept.push(badge);
          usedLightning += 1;
        } else if (badge === 'star' && usedStar < safeStarCount) {
          kept.push(badge);
          usedStar += 1;
        }
      });

      while (usedLightning < safeLightningCount) {
        kept.push('lightning');
        usedLightning += 1;
      }
      while (usedStar < safeStarCount) {
        kept.push('star');
        usedStar += 1;
      }

      if (
        (latestBadge === 'lightning' || latestBadge === 'star') &&
        kept.length > 0 &&
        kept[kept.length - 1] !== latestBadge
      ) {
        const latestIndex = kept.lastIndexOf(latestBadge);
        if (latestIndex >= 0) {
          const [latest] = kept.splice(latestIndex, 1);
          kept.push(latest);
        }
      }

      return kept.slice(-total);
    });
  }, []);

  const registerQuizDisruption = useCallback(() => {
    quizDisruptionStreakRef.current += 1;
  }, []);

  const resetQuizDisruptionStreak = useCallback(() => {
    quizDisruptionStreakRef.current = 0;
  }, []);

  const applySurfState = useCallback((payload) => {
    if (!payload) return;
    if (typeof payload.surfQuizNumber === 'number') setSurfQuizNumber(payload.surfQuizNumber);
    if (typeof payload.surfCorrectStreak === 'number') setSurfCorrectStreak(payload.surfCorrectStreak);
    if (typeof payload.completedSurfQuizzes === 'number') setCompletedSurfQuizzes(payload.completedSurfQuizzes);
    if (typeof payload.surfQuizzesRequired === 'number') setSurfQuizzesRequired(payload.surfQuizzesRequired);
    if (typeof payload.questionsPerQuiz === 'number') setQuestionsPerQuiz(payload.questionsPerQuiz);
  }, []);

  const applyRocketState = useCallback((payload) => {
    if (!payload) return;
    if (typeof payload.rocketQuizNumber === 'number') setRocketQuizNumber(payload.rocketQuizNumber);
    if (typeof payload.rocketCorrectStreak === 'number') setRocketCorrectStreak(payload.rocketCorrectStreak);
    if (typeof payload.completedRocketQuizzes === 'number') setCompletedRocketQuizzes(payload.completedRocketQuizzes);
    if (typeof payload.rocketQuizzesRequired === 'number') setRocketQuizzesRequired(payload.rocketQuizzesRequired);
    // Rocket start responses use the shared `questionsPerQuiz` field, while
    // some Rocket-specific responses use `rocketQuestionsPerQuiz`.
    // Accept both so the displayed rockets always follow admin configuration.
    const configuredQuestions =
      typeof payload.rocketQuestionsPerQuiz === 'number'
        ? payload.rocketQuestionsPerQuiz
        : payload.questionsPerQuiz;
    if (typeof configuredQuestions === 'number') setRocketQuestionsPerQuiz(configuredQuestions);
  }, []);

  const normalizeBonusDisplayStreak = useCallback((rawStreak, rawInterval) => {
    const safeInterval =
      Number.isFinite(rawInterval) && rawInterval > 0
        ? rawInterval
        : DEFAULT_BONUS_VIDEO_INTERVAL_CORRECT;
    const safeStreak = Number.isFinite(rawStreak) ? Math.max(0, rawStreak) : 0;
    if (safeStreak === 0) return 0;
    const remainder = safeStreak % safeInterval;
    return remainder === 0 ? 0 : remainder;
  }, []);

  const applyBonusState = useCallback((payload) => {
    if (!payload) return;

    const bonusSources = [
      payload,
      payload.run,
      payload.bonusMode,
      payload.gameMode,
      payload.run?.bonusMode,
      payload.run?.gameMode,
    ].filter(Boolean);

    const pickNumber = (...keys) => {
      for (const source of bonusSources) {
        for (const key of keys) {
          if (typeof source?.[key] === 'number' && Number.isFinite(source[key])) {
            return source[key];
          }
        }
      }
      return null;
    };

    const pickString = (...keys) => {
      for (const source of bonusSources) {
        for (const key of keys) {
          if (typeof source?.[key] === 'string' && source[key].trim()) {
            return source[key];
          }
        }
      }
      return null;
    };

    const nextBonusLightningCount = pickNumber('bonusLightningCount', 'lightningCount');
    const nextBonusStarCount = pickNumber('bonusStarCount', 'starCount');
    const nextBonusAnswerBadge = pickString('bonusAnswerBadge', 'answerBadge');

    if (typeof nextBonusLightningCount === 'number') {
      setBonusLightningCount(Math.max(0, nextBonusLightningCount));
    }
    if (typeof nextBonusStarCount === 'number') {
      setBonusStarCount(Math.max(0, nextBonusStarCount));
    }
    if (
      typeof nextBonusLightningCount === 'number' ||
      typeof nextBonusStarCount === 'number'
    ) {
      rebuildBonusBadgeSequence(
        typeof nextBonusLightningCount === 'number'
          ? Math.max(0, nextBonusLightningCount)
          : bonusLightningCount,
        typeof nextBonusStarCount === 'number'
          ? Math.max(0, nextBonusStarCount)
          : bonusStarCount,
        nextBonusAnswerBadge
      );
    }
    if (
      nextBonusAnswerBadge !== 'lightning' &&
      nextBonusAnswerBadge !== 'star' &&
      payload.showBonusVideo === true ||
      payload.correct === false ||
      payload.isCorrect === false ||
      payload.practice
    ) {
      setCurrentAnswerSymbol(null);
    }

    const nextBonusCorrectStreak = pickNumber('bonusCorrectStreak', 'bonusStreak', 'correctStreak');
    const nextBonusVideoIntervalCorrect = pickNumber(
      'bonusVideoIntervalCorrect',
      'videoIntervalCorrect'
    );
    const resolvedBonusVideoIntervalCorrect =
      typeof nextBonusVideoIntervalCorrect === 'number' &&
      Number.isFinite(nextBonusVideoIntervalCorrect) &&
      nextBonusVideoIntervalCorrect > 0
        ? nextBonusVideoIntervalCorrect
        : Number.isFinite(bonusVideoIntervalCorrect) && bonusVideoIntervalCorrect > 0
          ? bonusVideoIntervalCorrect
          : DEFAULT_BONUS_VIDEO_INTERVAL_CORRECT;

    if (
      typeof nextBonusVideoIntervalCorrect === 'number' &&
      Number.isFinite(nextBonusVideoIntervalCorrect) &&
      nextBonusVideoIntervalCorrect > 0
    ) {
      setBonusVideoIntervalCorrect(nextBonusVideoIntervalCorrect);
    }
    if (typeof nextBonusCorrectStreak === 'number') {
      setBonusCorrectStreak(
        normalizeBonusDisplayStreak(nextBonusCorrectStreak, resolvedBonusVideoIntervalCorrect)
      );
    }
  }, [
    bonusLightningCount,
    bonusStarCount,
    bonusVideoIntervalCorrect,
    normalizeBonusDisplayStreak,
    rebuildBonusBadgeSequence,
  ]);

  const applyLightningTarget = useCallback((payload) => {
    if (!payload) return;
    const nextTarget =
      typeof payload.lightningTargetCorrect === 'number'
        ? payload.lightningTargetCorrect
        : typeof payload.targetCorrect === 'number'
          ? payload.targetCorrect
          : typeof payload.lightningMode?.targetCorrect === 'number'
            ? payload.lightningMode.targetCorrect
            : typeof payload.gameMode?.targetCorrect === 'number'
              ? payload.gameMode.targetCorrect
              : null;

    if (typeof nextTarget === 'number') {
      setLightningTargetCorrect(nextTarget);
    }
    const nextFastThreshold = Number(payload?.lightningFastThresholdMs);
    if (Number.isFinite(nextFastThreshold) && nextFastThreshold > 0) {
      setLightningFastThresholdMs(nextFastThreshold);
      localStorage.setItem(LIGHTNING_FAST_MS_STORAGE_KEY, String(nextFastThreshold));
    }
  }, []);

  const applyInactivityTimeout = useCallback((...sources) => {
    const nextInactivityTimeoutMs = resolveInactivityThresholdMs(...sources);
    if (
      Number.isFinite(nextInactivityTimeoutMs) &&
      nextInactivityTimeoutMs >= 0
    ) {
      setInactivityTimeoutMs(nextInactivityTimeoutMs);
      localStorage.setItem(INACTIVITY_TIMEOUT_STORAGE_KEY, String(nextInactivityTimeoutMs));
    }
  }, []);

  const showUiMessage = useCallback((payload = {}) => {
    const nextType = payload.type || 'error';
    setUiMessage({
      type: nextType,
      title: payload.title || (nextType === 'info' ? 'Heads up' : 'Something went wrong'),
      message: payload.message || 'Please try again.',
      details: payload.details || null,
      navigateTo: payload.navigateTo || null,
      primaryLabel: payload.primaryLabel || null,
      secondaryLabel: payload.secondaryLabel || null,
    });
  }, []);

  const clearUiMessage = useCallback(() => {
    setUiMessage(null);
  }, []);

  const clearStoredGameModeContext = useCallback(() => {
    GAME_MODE_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
  }, []);

  const logClientError = useCallback((label, error, meta = {}) => {
    console.error(label, {
      message: error?.message || String(error || ''),
      ...meta,
    });
  }, []);

  const getRecoveryRoute = useCallback(
    (beltOrDegree = selectedDifficulty, level = selectedTable) => {
      if (beltOrDegree === 'word-problems') return '/word-problems';
      if (beltOrDegree && String(beltOrDegree).startsWith('black')) return '/black';
      if (level != null) return '/belts';
      return '/levels';
    },
    [selectedDifficulty, selectedTable]
  );

  const stopPretestTimer = useCallback(() => {
    pretestTimerStartRef.current = null;
    pretestTimerInitialRef.current = null;
    setPretestTimerRunning(false);
    setPretestRemainingMs(null);
  }, []);

  const startPretestTimer = useCallback((limitMs, remainingMs) => {
    const safeLimit = Number.isFinite(limitMs) ? limitMs : DEFAULT_PRETEST_TIME_LIMIT_MS;
    const safeRemaining = Number.isFinite(remainingMs) ? remainingMs : safeLimit;

    pretestTimerInitialRef.current = safeRemaining;
    pretestTimerStartRef.current = Date.now();
    setPretestTimeLimitMs(safeLimit);
    setPretestRemainingMs(safeRemaining);
    setPretestTimerRunning(true);
  }, []);


  const hardResetQuizState = useCallback(({ preserveGameModeContext = false } = {}) => {
    if (inactivityTimeoutId.current) {
      clearTimeout(inactivityTimeoutId.current);
      inactivityTimeoutId.current = null;
    }

    stopPretestTimer();
    setIsPretest(false);
    setIsPretestIntroVisible(false);
    setPretestInactivityTimeoutMs(
      readStoredNumber(
        PRETEST_INACTIVITY_TIMEOUT_STORAGE_KEY,
        DEFAULT_PRETEST_INACTIVITY_TIMEOUT_MS
      )
    );

    setQuizQuestions([]);
    setQuizRunId(null);
    setPreQuizPracticeItems([]);
    setQuizProgress(0);
    setAnswerSymbols([]);
    setSessionCorrectCount(0);
    setWrongCount(0);
    setQuestionTimes([]);
    setCurrentQuestion(null);
    setCurrentQuestionIndex(0);
    setLastQuestion('');
    setQuizStartTime(null);
    setElapsedTime(0);
    setPausedTime(0);
    setIsTimerPaused(false);
    setShowResult(false);
    setIsAnimating(false);
    setInterventionQuestion(null);

    setCurrentQuizStreak(0);
    setStreakPosition(0);

    setIsLoginLoading(false);
    setShowSiblingCheck(false);
    setLoginPendingName(null);
    setLoginPendingResponse(null);
    setTransientStreakMessage(null);

    // Reset Game Mode state
    setIsGameMode(false);
    setGameModeType(null);
    setLightningCount(0);
    setLightningCycleStart(0);
    setCurrentAnswerSymbol(null);
    setIsGameModePractice(false);
    setGameModeInterventionIndex(null);
    setSurfQuizNumber(1);
    setSurfCorrectStreak(0);
    setCompletedSurfQuizzes(0);
    setSurfQuizzesRequired(5);
    setQuestionsPerQuiz(4);

    setVideoOptions(null);
    setShouldExitAfterVideo(false);
    setPendingSurfPractice(false);
    setPendingRocketPractice(false);
    setRocketPracticeFact(null);
    setRocketPracticeReverse(null);
    setSurfResumeAfterVideo(false);
    setRocketResumeAfterVideo(false);
    setBonusResumeAfterVideo(false);
    setShouldGoToRocketIntroAfterVideo(false);
    setShouldGoToSurfCompleteAfterVideo(false);
    setShouldGoToRocketCompleteAfterVideo(false);
    setGameModeLevel(1);
    setRocketQuizNumber(1);
    setRocketCorrectStreak(0);
    setCompletedRocketQuizzes(0);
    setRocketQuizzesRequired(5);
    setRocketQuestionsPerQuiz(4);
    setBonusCorrectStreak(0);
    setBonusLightningCount(0);
    setBonusStarCount(0);
    setBonusBadgeSequence([]);
    setBonusVideoIntervalCorrect(DEFAULT_BONUS_VIDEO_INTERVAL_CORRECT);
    if (!preserveGameModeContext) {
      clearStoredGameModeContext();
    }
  }, [clearStoredGameModeContext]);

  // Keep one usage session across Learning routes. Test attempts and quizzes use
  // their own timing independently.
  useEffect(() => {
    if (!showLearningTime || !childPin) return undefined;

    let cancelled = false;
    let pageHidden = false;
    let syncing = false;
    let resetPending = false;
    const pacificDate = () => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date());
      const value = Object.fromEntries(parts.filter(({ type }) => type !== 'literal').map(({ type, value }) => [type, value]));
      return `${value.year}-${value.month}-${value.day}`;
    };
    const sync = async (resetElapsed = false) => {
      if (cancelled || pageHidden) return;
      if (syncing) {
        resetPending ||= resetElapsed;
        return;
      }
      syncing = true;
      try {
        const sessionId = usageSessionRef.current;
        if (sessionId) {
          const usage = await userUsageHeartbeat(sessionId, childPin, resetElapsed);
          if (!cancelled && usageSessionRef.current === sessionId) applyAppUsage(usage);
        } else {
          const start = usageLifecycleRef.current.then(async () => {
            if (cancelled || pageHidden) return;
            const usage = await userUsageStart(childPin);
            if (!usage.sessionId) return;
            if (cancelled || pageHidden) {
              await userUsageStop(usage.sessionId, childPin);
              return;
            }
            usageSessionRef.current = usage.sessionId;
            applyAppUsage(usage);
          });
          usageLifecycleRef.current = start.catch(() => {});
          await start;
        }
      } catch (error) {
        // A later heartbeat retries; never let usage telemetry interrupt play.
        console.warn('Failed to sync app usage:', error?.message || error);
      } finally {
        syncing = false;
        if (resetPending && !cancelled) {
          resetPending = false;
          void sync(true);
        }
      }
    };
    const tick = () => {
      if (!usageSessionRef.current || document.visibilityState !== 'visible') return;
      if (usageDateRef.current && usageDateRef.current !== pacificDate()) {
        usageBaseMsRef.current = 0;
        usageSyncedAtRef.current = Date.now();
        setTotalTimeToday(0);
        void sync();
        return;
      }
      setTotalTimeToday(Math.floor((usageBaseMsRef.current + Math.max(0, Date.now() - usageSyncedAtRef.current)) / 1000));
    };
    const freezeVisibleTime = () => {
      usageBaseMsRef.current += Math.max(0, Date.now() - usageSyncedAtRef.current);
      usageSyncedAtRef.current = Date.now();
      setTotalTimeToday(Math.floor(usageBaseMsRef.current / 1000));
    };
    const onVisibilityChange = () => {
      if (!usageSessionRef.current) {
        if (document.visibilityState === 'visible') void sync();
        return;
      }
      if (document.visibilityState === 'hidden') {
        // Checkpoint the session before the browser throttles this tab. A short
        // switch away can be retained if the user returns and continues.
        freezeVisibleTime();
        void sync();
        return;
      }

      const hiddenGapMs = Math.max(0, Date.now() - usageSyncedAtRef.current);
      if (hiddenGapMs > MAX_BACKGROUND_USAGE_GAP_MS) {
        // Never bridge a long suspended/background period. This is the guard
        // that prevents stale timestamps from producing multi-hour jumps.
        usageSyncedAtRef.current = Date.now();
        void sync(true);
      } else {
        // Retain a short tab switch. If the user remains inactive, the normal
        // five-minute auto-logout subsequently removes that idle window.
        tick();
        void sync();
      }
    };
    const onPageHide = () => {
      pageHidden = true;
      stopAppUsage();
    };
    const onPageShow = () => {
      if (!pageHidden) return;
      pageHidden = false;
      void sync();
    };

    const displayTimer = window.setInterval(tick, 1000);
    const checkpointTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void sync();
    }, 15000);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    void sync();
    return () => {
      cancelled = true;
      window.clearInterval(displayTimer);
      window.clearInterval(checkpointTimer);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopAppUsage();
    };
  }, [applyAppUsage, childPin, showLearningTime, stopAppUsage]);

  // Calculate Streak Position whenever quizProgress changes
  useEffect(() => {
    setStreakPosition(quizProgress);
  }, [quizProgress]);

  // --- FINAL step of login (unchanged) ---
  const processLoginFinal = useCallback(
    (loginResponse) => {
      hardResetQuizState({
        preserveGameModeContext: loginResponse?.preserveGameModeContext === true,
      });
      setChildName(loginResponse.user.name);

      const themeKeyFromBackend = loginResponse.user.theme || null;
      setUserThemeKey(themeKeyFromBackend);

      if (themeKeyFromBackend && themeKeyFromBackend.length > 0) {
        const config = themeConfigs[themeKeyFromBackend];
        if (config) setSelectedTheme({ key: themeKeyFromBackend, ...config });
      } else {
        setSelectedTheme(null);
      }

      const progressResponse = loginResponse.user.progress || {};
      const stats = loginResponse.user.dailyStats || {};

      applyProgressPayload(progressResponse, selectedOperation);
      applyOperationMeta(loginResponse?.operationsMeta || loginResponse?.operations || {});

      const unlockedOperations = Object.entries(loginResponse?.operationsMeta || loginResponse?.operations || {})
        .filter(([, meta]) => meta?.unlocked !== false)
        .map(([op]) => normalizeOperation(op));
      if (unlockedOperations.length > 0 && !unlockedOperations.includes(selectedOperation)) {
        setSelectedOperation(unlockedOperations[0]);
      }

      applyDailyStatsTotalMs(stats?.totalActiveMs || 0, { force: true });
      setCorrectCount(stats?.correctCount || 0);
      setGrandTotalCorrect(stats?.grandTotal || 0);

      const newStreak = loginResponse.user.currentStreak || 0;
      setCurrentStreak(newStreak);

      if (newStreak > 0) {
        setStreakCountToDisplay(newStreak);
        setShowDailyStreakAnimation(true);
      }

      // Confirmation and the streak overlay precede theme onboarding. Returning
      // students retain their saved theme and choose learning or independent tests.
      navigate(themeConfigs[themeKeyFromBackend] ? '/mode' : '/theme');
    },
    [
      navigate,
      applyDailyStatsTotalMs,
      applyProgressPayload,
      applyOperationMeta,
      selectedOperation,
      hardResetQuizState,
    ]
  );

  const handleDailyStreakNext = useCallback(() => {
    setShowDailyStreakAnimation(false);
  }, []);

  const handleSiblingCheck = useCallback(
    async (isConfirmed) => {
      setShowSiblingCheck(false);

      if (isConfirmed && loginPendingResponse) {
        processLoginFinal(loginPendingResponse);
      } else {
        void stopAppUsage();
        localStorage.removeItem('math-child-pin');
        setChildPin('');
        setIsLoggedIn(false);
        setChildName('');
        navigate('/');
      }
      setLoginPendingName(null);
      setLoginPendingResponse(null);
    },
    [navigate, processLoginFinal, loginPendingResponse, stopAppUsage]
  );

  // Load videos/thumbs (lightning + surf)
  useEffect(() => {
    const loadVideoSet = async (modules, jpgModules, pngModules) => {
      const videoEntries = Object.entries(modules);
      if (videoEntries.length === 0) return [];

      const videoUrls = await Promise.all(videoEntries.map(([_, loader]) => loader()));

      const jpgEntries = Object.entries(jpgModules);
      const jpgUrls = await Promise.all(jpgEntries.map(([_, loader]) => loader()));
      const jpgMap = new Map();
      jpgEntries.forEach(([path], idx) => {
        const base = path.split('/').pop().replace('.jpg', '');
        jpgMap.set(base, jpgUrls[idx]);
      });

      const pngEntries = Object.entries(pngModules);
      const pngUrls = await Promise.all(pngEntries.map(([_, loader]) => loader()));
      const pngMap = new Map();
      pngEntries.forEach(([path], idx) => {
        const base = path.split('/').pop().replace('.png', '');
        pngMap.set(base, pngUrls[idx]);
      });

      return videoEntries.map(([path], idx) => {
        const name = path.split('/').pop().replace('.mp4', '');
        const url = videoUrls[idx];
        const thumbUrl = jpgMap.get(name) || pngMap.get(name) || null;
        return { name, url, thumbnailUrl: thumbUrl };
      });
    };

    const loadVideosAndThumbs = async () => {
      const [lightningVideos, surfVideos, rocketVideos, bonusVideos] = await Promise.all([
        loadVideoSet(videoModules, thumbJpgModules, thumbPngModules),
        loadVideoSet(surfVideoModules, surfThumbJpgModules, surfThumbPngModules),
        loadVideoSet(rocketVideoModules, rocketThumbJpgModules, rocketThumbPngModules),
        loadVideoSet(bonusVideoModules, bonusThumbJpgModules, bonusThumbPngModules),
      ]);

      setVideoList(lightningVideos);
      setSurfVideoList(surfVideos);
      setRocketVideoList(
        rocketVideos && rocketVideos.length > 0 ? rocketVideos : ROCKET_VIDEO_FALLBACKS
      );
      setBonusVideoList(
        bonusVideos && bonusVideos.length > 0 ? bonusVideos : BONUS_VIDEO_FALLBACKS
      );

      console.log('[GameMode] Detected lightning videos:', lightningVideos);
      console.log('[GameMode] Detected surf videos:', surfVideos);
      console.log('[GameMode] Detected rocket videos:', rocketVideos);
      console.log('[GameMode] Detected bonus videos:', bonusVideos);
    };

    loadVideosAndThumbs();
  }, []);

  const generateRandomVideoOptions = (list = videoList) => {
    if (!list || list.length === 0) return null;
    if (list.length === 1) {
      return { option1: list[0], option2: list[0] };
    }
    const shuffled = [...list].sort(() => Math.random() - 0.5);
    return { option1: shuffled[0], option2: shuffled[1] };
  };

  const handleVideoSelection = useCallback(
    (videoObject) => {
      navigate(`/game-mode-video-play/${videoObject.name}`, {
        replace: true,
        state: { videoUrl: videoObject.url },
      });
    },
    [navigate]
  );

  // ---------------- LOGIN ----------------
  const handleLogin = useCallback(
    async (requestLogin) => {
      const oldPin = localStorage.getItem('math-child-pin');
      const storedGameModePin = localStorage.getItem('game-mode-pin');
      try {
        setIsLoginLoading(true);

        const loginResponse = await requestLogin();
        const pinValue = loginResponse.user.pin;
        const shouldPreserveGameModeContext =
          oldPin === pinValue || storedGameModePin === pinValue;
        localStorage.setItem('math-child-pin', pinValue);
        setChildPin(pinValue);
        applyAppUsage(loginResponse?.user?.appUsage);
        setIsLoggedIn(true);
        loginResponse.preserveGameModeContext = shouldPreserveGameModeContext;
        try {
          const operationsPayload = await userGetOperations(pinValue);
          loginResponse.operationsMeta = operationsPayload?.operations || {};
        } catch (opsErr) {
          console.warn('Failed to fetch operation availability:', opsErr?.message || opsErr);
        }

        hardResetQuizState({
          preserveGameModeContext: shouldPreserveGameModeContext,
        });
        setLoginPendingName(loginResponse.user.name);
        setLoginPendingResponse(loginResponse);
        setShowSiblingCheck(true);
        setIsLoginLoading(false);

        setChildName(loginResponse.user.name);

        const themeKeyFromBackend = loginResponse.user.theme || null;
        setUserThemeKey(themeKeyFromBackend);

        if (themeKeyFromBackend && themeKeyFromBackend.length > 0) {
          const config = themeConfigs[themeKeyFromBackend];
          if (config) setSelectedTheme({ key: themeKeyFromBackend, ...config });
        } else {
          setSelectedTheme(null);
        }

        const progressResponse = loginResponse.user.progress || {};
        const stats = loginResponse.user.dailyStats || {};

        applyProgressPayload(progressResponse, selectedOperation);
        applyOperationMeta(loginResponse?.operationsMeta || loginResponse?.operations || {});
        applyDailyStatsTotalMs(stats?.totalActiveMs || 0, { force: true });
        setCorrectCount(stats?.correctCount || 0);
        setGrandTotalCorrect(stats?.grandTotal || 0);
        setCurrentStreak(loginResponse.user.currentStreak || 0);

        navigate(themeConfigs[themeKeyFromBackend] ? '/mode' : '/theme');
      } catch (e) {
        setIsLoginLoading(false);
        localStorage.removeItem('math-child-pin');
        setChildPin('');
        setIsLoggedIn(false);
        setChildName('');
        throw new Error(e.message || 'Login failed.');
      }
    },
    [
      navigate,
      applyDailyStatsTotalMs,
      applyProgressPayload,
      applyOperationMeta,
      selectedOperation,
      hardResetQuizState,
      applyAppUsage,
    ]
  );

  const handlePinSubmit = useCallback((pin, name, school, grade) =>
    handleLogin(() => authLogin(pin, name.trim(), school, grade)), [handleLogin]);

  const handleDemoLogin = useCallback((account) => {
    return handleLogin(() => authDemoLogin(account)).catch((err) => {
      console.error('Demo Login failed:', err.message);
      showUiMessage({
        type: 'error',
        title: 'Login failed',
        message: 'We could not sign you in. Please try again.',
        details: err.message,
      });
    });
  }, [handleLogin, showUiMessage]);

  // Persist theme
  const updateThemeAndNavigate = useCallback(
    async (themeObject) => {
      const themeKey = themeObject?.key;
      if (!themeKey) return;

      try {
        await userUpdateTheme(themeKey, childPin);
        setUserThemeKey(themeKey);
        setSelectedTheme(themeObject);
        navigate('/mode');
      } catch (e) {
        console.error('Failed to save theme:', e.message);
        setSelectedTheme(themeObject);
        navigate('/mode');
      }
    },
    [childPin, navigate]
  );

  // ---------------- NORMAL QUIZ START ----------------
  const resumeCorrectionRun = useCallback(async (runId) => {
    const started = await quizStart(runId, childPin);
    if (!started.practice) return;
    const questions = (started.questions || []).map(mapQuestionToFrontend);
    const index = started.currentIndex || 0;
    setQuizRunId(runId);
    setSelectedOperation(started.operation);
    setSelectedTable(started.level);
    setSelectedDifficulty(started.beltOrDegree);
    setPendingDifficulty(started.beltOrDegree);
    setIsPretest(!!started.pretestMode);
    setIsPretestIntroVisible(false);
    setIsGameMode(!!started.gameMode);
    setGameModeType(started.gameModeType || null);
    setIsGameModePractice(!!started.gameMode);
    setGameModeInterventionIndex(index);
    setQuizQuestions(questions); setCurrentQuestionIndex(index); setCurrentQuestion(questions[index]);
    setMaxQuestions(started.pretestQuestionCount || questions.length);
    setSessionCorrectCount(started.mainFlowCorrect || 0);
    setWrongCount(started.wrong || 0);
    setLightningCount(started.totalCorrect || 0);
    applyLightningTarget(started);
    if (started.pretestMode) {
      setPretestQuestionCount(started.pretestQuestionCount);
      startPretestTimer(started.pretestTimeLimitMs, started.timer?.remainingMs);
    }
    applySurfState(started); applyRocketState(started); applyBonusState(started);
    applyInactivityTimeout(started);
    if (started.gameMode) {
      localStorage.setItem('game-mode-belt', started.beltOrDegree);
      localStorage.setItem('game-mode-table', String(started.level));
      localStorage.setItem('game-mode-operation', started.operation);
      localStorage.setItem('game-mode-pin', childPin);
    }
    setQuizStartTime(Date.now()); setPausedTime(Date.now()); setIsTimerPaused(true);
    setIsQuizStarting(false); setIsInitialPrepLoading(false); setIsAnimating(false);
    setInterventionQuestion(mapQuestionToFrontend(started.practice)); setShowLearningModule(true);
    navigate('/learning', { replace:true });
  }, [childPin,navigate,startPretestTimer,applySurfState,applyRocketState,applyBonusState,applyInactivityTimeout,applyLightningTarget]);

  const startActualQuiz = useCallback(
    async (runId) => {
      if (startQuizLockRef.current) return;
      startQuizLockRef.current = true;
      try {
        const idToUse = runId || quizRunId;
        if (!idToUse) {
          console.error('Cannot start quiz: quizRunId is missing.');
          setIsQuizStarting(false);
          navigate('/belts');
          return;
        }

        const started = await quizStart(idToUse, childPin);
        if (started.practice) { await resumeCorrectionRun(idToUse); return; }
        applyInactivityTimeout(started);
        if (started?.questions?.[0]?.beltOrDegree === 'word-problems') setWordProblemRemainingAtStartMs(started?.timer?.remainingMs ?? started?.timer?.limitMs ?? 1200000);
        const { questions: backendQuestions, resumed = false, currentIndex, mainFlowCorrect, wrong } =
          started;

        if (!backendQuestions || backendQuestions.length === 0) {
          throw new Error('No questions returned from quiz start.');
        }

        const mappedQuestions = backendQuestions.map(mapQuestionToFrontend);
        setQuizQuestions(mappedQuestions);

        let startIndex = 0;

        if (resumed && typeof currentIndex === 'number') {
          startIndex = Math.min(Math.max(currentIndex, 0), mappedQuestions.length - 1);

          const safeCorrect = typeof mainFlowCorrect === 'number' ? mainFlowCorrect : 0;
          const safeWrong = typeof wrong === 'number' ? wrong : 0;

          setSessionCorrectCount(safeCorrect);
          setWrongCount(safeWrong);

          const answeredSoFar = safeCorrect + safeWrong;

          const totalForProgress =
            maxQuestions || mappedQuestions.length || determineMaxQuestions(selectedDifficulty);

          if (totalForProgress > 0) {
            const restoredProgress = Math.min((answeredSoFar / totalForProgress) * 100, 100);
            setQuizProgress(restoredProgress);
          }
        }

        setCurrentQuestionIndex(startIndex);
        setCurrentQuestion(mappedQuestions[startIndex]);

        const now = Date.now();
        setQuizStartTime(now);
        questionStartTimestamp.current = now;
        setIsTimerPaused(false);
        setElapsedTime(0);
        setPausedTime(0);

        setIsQuizStarting(false);
        navigate('/quiz');
      } catch (e) {
        console.error('Quiz Start failed:', e.message);
        showUiMessage({
          type: 'error',
          title: 'Something went wrong',
          message: 'Please try again.',
          details: e.message,
          navigateTo: '/belts',
          primaryLabel: 'Back to Belts',
        });
        setIsQuizStarting(false);
        navigate('/belts');
      } finally {
        startQuizLockRef.current = false;
      }
    },
    [
      navigate,
      childPin,
      quizRunId,
      maxQuestions,
      selectedDifficulty,
      determineMaxQuestions,
      showUiMessage,
      applyInactivityTimeout,
      resumeCorrectionRun,
    ]
  );

  /**
    Backend-driven Game Mode starter/resumer
   * - If backend has an active Game Mode run, /quiz/prepare returns it.
   * - Then /quiz/start returns questions + currentIndex to resume.
   * - We set lightningCount from backend totalCorrect.
   */
  const startOrResumeGameModeRun = useCallback(
    async ({
      level,
      beltOrDegree,
      operation = selectedOperation,
      navigateToGameMode = false,
      navigateToIntro = false,
      gameModeType: requestedGameModeType = 'lightning',
      suppressStartError = false,
      preparedRun = null,
    } = {}) => {
      syncConfigFromStorage();

      const reqLevel =
        level != null
          ? level
          : selectedTable != null
            ? selectedTable
            : (() => {
                const v = localStorage.getItem('game-mode-table');
                return v != null ? Number(v) : null;
              })();

      const reqBelt =
        beltOrDegree != null
          ? beltOrDegree
          : selectedDifficulty || localStorage.getItem('game-mode-belt') || null;
      const reqOperation = normalizeOperation(
        operation || localStorage.getItem('game-mode-operation') || selectedOperation
      );

      if (!childPin || reqLevel == null || !reqBelt) {
        console.warn('[GameMode] Missing childPin/level/beltOrDegree – cannot start/resume.', {
          childPin,
          reqLevel,
          reqBelt,
        });
        return;
      }

      // Clear question UI before we load the backend state
      setQuizQuestions([]);
      setCurrentQuestion(null);
      setCurrentQuestionIndex(0);
      setQuizRunId(null);
      setCurrentQuizStreak(0);
      setStreakPosition(0);
      setAnswerSymbols([]);
      setTransientStreakMessage(null);
      setSurfResumeAfterVideo(false);
      setRocketResumeAfterVideo(false);
      setBonusResumeAfterVideo(false);

      // Enter game mode state
      setIsGameMode(true);
      setGameModeType(requestedGameModeType || 'lightning');
      setIsGameModePractice(false);
      setInterventionQuestion(null);
      setGameModeInterventionIndex(null);

      // Persist settings so resume works after reload
      localStorage.setItem('game-mode-belt', reqBelt);
      localStorage.setItem('game-mode-table', String(reqLevel));
      localStorage.setItem('game-mode-operation', reqOperation);
      localStorage.setItem('game-mode-pin', childPin);
      setSelectedOperation(reqOperation);

      try {
        const targetCorrect = null;
        const prep = preparedRun?.quizRunId
          ? preparedRun
          : await quizPrepare(
              reqLevel,
              reqBelt,
              childPin,
              reqOperation,
              true,
              targetCorrect,
              requestedGameModeType
            );
        if (prep?.correctionPending) { await resumeCorrectionRun(prep.quizRunId); return; }
        applyInactivityTimeout(prep);

        const activeLevel = prep?.level ?? reqLevel;
        const activeBelt = prep?.beltOrDegree || reqBelt;
        const activeOperation = normalizeOperation(prep?.operation || reqOperation);
        const activeGameModeType = prep?.gameModeType || requestedGameModeType || 'lightning';
        setSelectedTable(activeLevel);
        setSelectedDifficulty(activeBelt);
        setPendingDifficulty(activeBelt);
        setSelectedOperation(activeOperation);
        setGameModeType(activeGameModeType);
        localStorage.setItem('game-mode-belt', activeBelt);
        localStorage.setItem('game-mode-table', String(activeLevel));
        localStorage.setItem('game-mode-operation', activeOperation);
        localStorage.setItem('game-mode-pin', childPin);

        setQuizRunId(prep.quizRunId);
        const totalCorrect = typeof prep.totalCorrect === 'number' ? prep.totalCorrect : 0;
        setLightningCount(totalCorrect);
        setLightningCycleStart(Math.floor(totalCorrect / 5) * 5);
        if (prep?.gameModeType) setGameModeType(prep.gameModeType);
        applyLightningTarget(prep);
        applySurfState(prep);
        applyRocketState(prep);
        applyBonusState(prep);

        const started = await quizStart(prep.quizRunId, childPin);
        applyInactivityTimeout(started, prep);

        const backendQuestions = started?.questions || started?.run?.questions || [];
        if (started?.practice) {
          setInterventionQuestion(mapQuestionToFrontend(started.practice));
          setShowLearningModule(true);
          setIsGameModePractice(true);
          setGameModeInterventionIndex(
            typeof started?.currentIndex === 'number' ? started.currentIndex : 0
          );
          setIsTimerPaused(true);
          setPausedTime(Date.now());
          navigate('/learning', { replace: true });
          return true;
        }

        if (!backendQuestions || backendQuestions.length === 0) {
          throw new Error('No questions returned from quizStart for Game Mode.');
        }

        const mapped = backendQuestions.map(mapQuestionToFrontend);
        if (started?.gameModeType) setGameModeType(started.gameModeType);
        applyLightningTarget(started);
        applySurfState(started);
        applyRocketState(started);
        applyBonusState(started);

        const startIndex =
          typeof started?.currentIndex === 'number'
            ? started.currentIndex
            : typeof started?.run?.currentIndex === 'number'
              ? started.run.currentIndex
              : 0;

        const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);

        setQuizQuestions(mapped);
        setCurrentQuestionIndex(safeIndex);
        setCurrentQuestion(mapped[safeIndex]);
        const now = Date.now();
        setQuizStartTime(now);
        setIsTimerPaused(false);
        setElapsedTime(0);
        setPausedTime(0);
        questionStartTimestamp.current = now;

        if (navigateToIntro) {
          navigate('/game-mode-intro', { replace: true });
        } else if (navigateToGameMode) {
          // Requirement: user should directly start where they left off
          navigate('/game-mode', { replace: true });
        }
        return true;
      } catch (e) {
        const fallbackRoute = getRecoveryRoute(reqBelt, reqLevel);
        logClientError('[GameMode] Failed to start/resume', e, {
          gameModeType: requestedGameModeType,
          level: reqLevel,
          beltOrDegree: reqBelt,
        });
        setIsGameMode(false);
        setGameModeType(null);
        setQuizRunId(null);
        setQuizQuestions([]);
        setCurrentQuestion(null);
        if (!suppressStartError) {
          showUiMessage({
            type: 'error',
            title: "Something went wrong ",
            message: 'Please try again.',
          });
          navigate(fallbackRoute, { replace: true });
        }
        return false;
      }
    },
    [
      childPin,
      selectedTable,
      selectedDifficulty,
      selectedOperation,
      navigate,
      applyInactivityTimeout,
      applySurfState,
      applyRocketState,
      applyBonusState,
      applyLightningTarget,
      syncConfigFromStorage,
      getRecoveryRoute,
      logClientError,
      showUiMessage,
      resumeCorrectionRun,
    ]
  );

  const startSurfNextQuiz = useCallback(
    async ({ navigateToGameMode = true } = {}) => {
      if (!quizRunId || !childPin) return;

      try {
        const started = await quizStart(quizRunId, childPin);
        applyInactivityTimeout(started);
        const backendQuestions = started?.questions || started?.run?.questions || [];

        if (!backendQuestions || backendQuestions.length === 0) {
          throw new Error('No questions returned from quizStart for Surf Mode.');
        }

        const mapped = backendQuestions.map(mapQuestionToFrontend);
        if (started?.gameModeType) setGameModeType(started.gameModeType);
        applySurfState(started);

        setQuizQuestions(mapped);
        setCurrentQuestionIndex(0);
        setCurrentQuestion(mapped[0]);
        questionStartTimestamp.current = Date.now();

        if (navigateToGameMode) navigate('/game-mode', { replace: true });
      } catch (e) {
        const fallbackRoute = getRecoveryRoute();
        logClientError('[SurfMode] Failed to start next quiz', e, {
          quizRunId,
          gameModeType: 'surf',
        });
        setIsGameMode(false);
        setGameModeType(null);
        setQuizRunId(null);
        setQuizQuestions([]);
        setCurrentQuestion(null);
        showUiMessage({
          type: 'error',
          title: "Something went wrong ",
          message: 'Please try again.',
        });
        navigate(fallbackRoute, { replace: true });
      }
    },
    [
      quizRunId,
      childPin,
      navigate,
      applyInactivityTimeout,
      applySurfState,
      getRecoveryRoute,
      logClientError,
      showUiMessage,
    ]
  );

  const startRocketNextQuiz = useCallback(
    async ({ navigateToGameMode = true } = {}) => {
      if (!quizRunId || !childPin) return;

      try {
        const started = await quizStart(quizRunId, childPin);
        applyInactivityTimeout(started);
        const backendQuestions = started?.questions || started?.run?.questions || [];

        if (!backendQuestions || backendQuestions.length === 0) {
          throw new Error('No questions returned from quizStart for Rocket Mode.');
        }

        const mapped = backendQuestions.map(mapQuestionToFrontend);
        if (started?.gameModeType) setGameModeType(started.gameModeType);
        applyRocketState(started);

        const startIndex =
          typeof started?.currentIndex === 'number'
            ? started.currentIndex
            : typeof started?.run?.currentIndex === 'number'
              ? started.run.currentIndex
              : 0;
        const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);

        setQuizQuestions(mapped);
        setCurrentQuestionIndex(safeIndex);
        setCurrentQuestion(mapped[safeIndex]);
        questionStartTimestamp.current = Date.now();

        if (navigateToGameMode) navigate('/game-mode', { replace: true });
      } catch (e) {
        const fallbackRoute = getRecoveryRoute();
        logClientError('[RocketMode] Failed to start next quiz', e, {
          quizRunId,
          gameModeType: 'rocket',
        });
        setIsGameMode(false);
        setGameModeType(null);
        setQuizRunId(null);
        setQuizQuestions([]);
        setCurrentQuestion(null);
        showUiMessage({
          type: 'error',
          title: "Something went wrong ",
          message: 'Please try again.',
        });
        navigate(fallbackRoute, { replace: true });
      }
    },
    [
      quizRunId,
      childPin,
      navigate,
      applyInactivityTimeout,
      applyRocketState,
      getRecoveryRoute,
      logClientError,
      showUiMessage,
    ]
  );

  const startBonusNextQuiz = useCallback(
    async ({ navigateToGameMode = true } = {}) => {
      if (!quizRunId || !childPin) return;

      try {
        const started = await quizStart(quizRunId, childPin);
        applyInactivityTimeout(started);
        const backendQuestions = started?.questions || started?.run?.questions || [];

        if (!backendQuestions || backendQuestions.length === 0) {
          throw new Error('No questions returned from quizStart for Bonus Mode.');
        }

        const mapped = backendQuestions.map(mapQuestionToFrontend);
        if (started?.gameModeType) setGameModeType(started.gameModeType);
        applyBonusState(started);

        const startIndex =
          typeof started?.currentIndex === 'number'
            ? started.currentIndex
            : typeof started?.run?.currentIndex === 'number'
              ? started.run.currentIndex
              : 0;
        const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);

        setQuizQuestions(mapped);
        setCurrentQuestionIndex(safeIndex);
        setCurrentQuestion(mapped[safeIndex]);
        questionStartTimestamp.current = Date.now();

        if (navigateToGameMode) navigate('/game-mode', { replace: true });
      } catch (e) {
        const fallbackRoute = getRecoveryRoute();
        logClientError('[BonusMode] Failed to start next quiz', e, {
          quizRunId,
          gameModeType: 'bonus',
        });
        setIsGameMode(false);
        setGameModeType(null);
        setQuizRunId(null);
        setQuizQuestions([]);
        setCurrentQuestion(null);
        showUiMessage({
          type: 'error',
          title: "Something went wrong ",
          message: 'Please try again.',
        });
        navigate(fallbackRoute, { replace: true });
      }
    },
    [
      quizRunId,
      childPin,
      navigate,
      applyInactivityTimeout,
      applyBonusState,
      getRecoveryRoute,
      logClientError,
      showUiMessage,
    ]
  );

  const beginPretestFromIntro = useCallback(() => {
    const release = pretestIntroGoResolverRef.current;
    if (typeof release !== 'function') return false;
    pretestIntroGoResolverRef.current = null;
    release();
    return true;
  }, []);

  const startPretestRun = useCallback(
    async ({ prep, level, operation } = {}) => {
      const runId = prep?.quizRunId;
      if (!runId || !childPin) {
        console.error('Cannot start pretest: missing quizRunId or childPin.');
        setIsInitialPrepLoading(false);
        navigate('/levels');
        return;
      }

      setIsPretest(true);
      setPretestResult(null);
      setIsPretestIntroVisible(true);
      setSelectedOperation(operation || selectedOperation);
      if (level != null) setSelectedTable(level);
      setSelectedDifficulty('pretest');
      setIsGameMode(false);
      setGameModeType(null);
      setQuizRunId(runId);
      setIsInitialPrepLoading(false);

      const countFromPrep =
        typeof prep?.pretestQuestionCount === 'number'
          ? prep.pretestQuestionCount
          : DEFAULT_PRETEST_QUESTION_COUNT;
      setPretestQuestionCount(countFromPrep);
      setMaxQuestions(countFromPrep);
      const pretestInactivityFromPrep = resolvePretestInactivityThresholdMs(prep);
      if (Number.isFinite(pretestInactivityFromPrep) && pretestInactivityFromPrep >= 0) {
        setPretestInactivityTimeoutMs(pretestInactivityFromPrep);
      }

      try {
        navigate('/pretest-intro', { replace: true });
        await new Promise((resolve) => {
          pretestIntroGoResolverRef.current = resolve;
        });
        const started = await quizStart(runId, childPin);
        if (started.practice) { await resumeCorrectionRun(runId); return; }
        const backendQuestions = started?.questions || started?.run?.questions || [];
        if (!backendQuestions || backendQuestions.length === 0) {
          throw new Error('No questions returned from pretest start.');
        }

        const mapped = backendQuestions.map(mapQuestionToFrontend);
        const countFromStart =
          typeof started?.pretestQuestionCount === 'number' ? started.pretestQuestionCount : countFromPrep;
        const safeCount =
          Number.isFinite(countFromStart) && countFromStart > 0 ? countFromStart : mapped.length;
        const limitedQuestions = mapped.slice(0, safeCount);
        setPretestQuestionCount(safeCount);
        setMaxQuestions(safeCount);
        setQuizQuestions(limitedQuestions);

        const resumedIndex =
          typeof started?.currentIndex === 'number'
            ? started.currentIndex
            : typeof prep?.currentIndex === 'number'
              ? prep.currentIndex
              : 0;

        let startIndex = 0;
        if ((started?.resumed || prep?.resumed) && typeof resumedIndex === 'number') {
          startIndex = Math.min(Math.max(resumedIndex, 0), limitedQuestions.length - 1);

          const safeCorrect =
            typeof prep?.mainFlowCorrect === 'number'
              ? prep.mainFlowCorrect
              : typeof started?.mainFlowCorrect === 'number'
                ? started.mainFlowCorrect
                : 0;
          const safeWrong =
            typeof prep?.wrong === 'number' ? prep.wrong : typeof started?.wrong === 'number' ? started.wrong : 0;

          setSessionCorrectCount(safeCorrect);
          setWrongCount(safeWrong);

          const totalForProgress = safeCount || limitedQuestions.length;

          if (totalForProgress > 0) {
            // On pretest resume, progress must follow backend pointer (currentIndex),
            // not cumulative attempts, otherwise wrong/inactivity retries can overfill.
            const restoredProgress = Math.min((Math.max(0, startIndex) / totalForProgress) * 100, 100);
            setQuizProgress(restoredProgress);
          }
        } else {
          setQuizProgress(0);
          setSessionCorrectCount(0);
          setWrongCount(0);
        }

        setCurrentQuestionIndex(startIndex);
        setCurrentQuestion(mapped[startIndex]);

        const now = Date.now();
        setQuizStartTime(now);
        questionStartTimestamp.current = now;
        setIsTimerPaused(false);
        setElapsedTime(0);
        setPausedTime(0);

        const limitFromStart =
          typeof started?.pretestTimeLimitMs === 'number'
            ? started.pretestTimeLimitMs
            : typeof prep?.pretestTimeLimitMs === 'number'
              ? prep.pretestTimeLimitMs
              : started?.timer?.limitMs;

        const remainingFromStart =
          typeof started?.timer?.remainingMs === 'number'
            ? started.timer.remainingMs
            : limitFromStart;

        const pretestInactivityFromStart = resolvePretestInactivityThresholdMs(started, prep);
        if (Number.isFinite(pretestInactivityFromStart) && pretestInactivityFromStart >= 0) {
          setPretestInactivityTimeoutMs(pretestInactivityFromStart);
        }
        startPretestTimer(limitFromStart, remainingFromStart);

        setIsInitialPrepLoading(false);
        setIsPretestIntroVisible(false);
        navigate('/pretest', { replace: true });
      } catch (e) {
        console.error('Pretest start failed:', e.message);
        setIsInitialPrepLoading(false);
        stopPretestTimer();
        setIsPretest(false);
        setIsPretestIntroVisible(false);
        showUiMessage({
          type: 'error',
          title: 'Something went wrong',
          message: 'Please try again.',
          details: e.message || 'Unknown error',
          navigateTo: '/levels',
          primaryLabel: 'Back to Levels',
        });
        navigate('/levels');
      }
    },
    [
      childPin,
      navigate,
      showUiMessage,
      selectedOperation,
      setSelectedTable,
      setSelectedOperation,
      startPretestTimer,
      resumeCorrectionRun,
      stopPretestTimer,
    ]
  );

  const startLevelEntry = useCallback(
    async (level, { isBlackBeltUnlocked = false, operation = selectedOperation } = {}) => {
      if (!childPin || level == null) {
        console.warn('Missing childPin/level; cannot start level entry.');
        navigate('/');
        return;
      }

      syncConfigFromStorage();
      hardResetQuizState();
      setSelectedTable(level);
      setSelectedDifficulty(null);
      setPendingDifficulty(null);
      setSelectedOperation(operation);
      setIsInitialPrepLoading(true);

      try {
        const levelKey = `L${level}`;
        const op = normalizeOperation(operation || selectedOperation);
        let progressSnapshot = tableProgress;

        try {
          const latestProgress = await userGetProgress(childPin);
          if (latestProgress && typeof latestProgress === 'object') {
            progressSnapshot = applyProgressPayload(latestProgress, op);
          }
        } catch (err) {
          console.warn('Could not refresh progress before pretest check:', err?.message || err);
        }

        const pretestNode = progressSnapshot?.[levelKey]?.pretest;
        const pretestStatus =
          pretestNode && typeof pretestNode === 'object' && !Array.isArray(pretestNode)
            ? pretestNode?.[op] && typeof pretestNode?.[op] === 'object'
              ? pretestNode[op]
              : pretestNode
            : null;
        const pretestAlreadyTaken = pretestStatus?.taken === true;
        const levelCompleted = !!progressSnapshot?.[levelKey]?.completed;

        if (pretestAlreadyTaken || levelCompleted) {
          setIsInitialPrepLoading(false);
          if (isBlackBeltUnlocked) {
            navigate('/black');
          } else {
            navigate('/belts');
          }
          return;
        }

        const prep = await quizPrepare(level, 'white', childPin, op);
        if (prep?.pretestMode || prep?.gameModeType === 'pretest') {
          await startPretestRun({ prep, level, operation: op });
          return;
        }

        setIsInitialPrepLoading(false);
        if (isBlackBeltUnlocked) {
          navigate('/black');
        } else {
          navigate('/belts');
        }
      } catch (e) {
        console.error('Level entry prepare failed:', e.message);
        setIsInitialPrepLoading(false);
        showUiMessage({
          type: 'error',
          title: 'Something went wrong',
          message: 'Please try again.',
          details: e.message || 'Unknown error',
          navigateTo: '/levels',
          primaryLabel: 'Back to Levels',
        });
        navigate('/levels');
      }
    },
    [
      childPin,
      navigate,
      hardResetQuizState,
      selectedOperation,
      setSelectedOperation,
      startPretestRun,
      syncConfigFromStorage,
      tableProgress,
      applyProgressPayload,
      showUiMessage,
    ]
  );

  /**
   * Prepare called from belt/black picker
   * if backend returns an active Game Mode run, jump straight into Game Mode resume
   */
  const startQuizWithDifficulty = useCallback(
    async (difficulty, table) => {
      syncConfigFromStorage();
      // Keep the last Game Mode context until the backend confirms whether a
      // persisted run exists. Clearing it first can turn a relogin into a new
      // belt quiz instead of resuming Surf/Rocket/Bonus mode.
      hardResetQuizState({ preserveGameModeContext: true });
      setSelectedDifficulty(difficulty);
      setSelectedTable(table);
      setPendingDifficulty(difficulty);
      setMaxQuestions(determineMaxQuestions(difficulty));

      setIsInitialPrepLoading(true);
      if (difficulty === 'word-problems' || String(difficulty).startsWith('black')) {
        setIsInitialPrepLoading(false);
      }

      try {
        const prep = await quizPrepare(table, difficulty, childPin, selectedOperation);
        if (prep?.correctionPending) { await resumeCorrectionRun(prep.quizRunId); return; }
        applyInactivityTimeout(prep);

        if (prep?.pretestMode || prep?.gameModeType === 'pretest') {
          setIsInitialPrepLoading(false);
          showUiMessage({
            type: 'info',
            title: 'Something went wrong',
            message: 'Please try again.',
            navigateTo: '/levels',
            primaryLabel: 'Go to Levels',
          });
          navigate('/levels');
          return;
        }

        //  If backend says "gameMode", resume it immediately (no new quiz client-side)
        if (prep?.gameMode === true) {
          setIsInitialPrepLoading(false);
          // direct resume into game mode question screen
          await startOrResumeGameModeRun({
            level: prep?.level ?? table,
            beltOrDegree: prep?.beltOrDegree || difficulty,
            operation: prep?.operation || selectedOperation,
            gameModeType: prep?.gameModeType || 'lightning',
            preparedRun: prep,
            navigateToGameMode: true,
          });
          return;
        }

        clearStoredGameModeContext();

        const { quizRunId: newRunId, practice: practiceItems, resumed = false } = prep;

        setQuizRunId(newRunId);
        setPreQuizPracticeItems(practiceItems || []);

        const content = `${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} Belt Quiz at Level ${table}.`;
        setLearningModuleContent(content);

        setIsInitialPrepLoading(false);

        const isBlackBelt = difficulty === 'word-problems' || String(difficulty).startsWith('black');

        if (!isBlackBelt && !resumed && practiceItems && practiceItems.length > 0) {
          setShowLearningModule(true);
          setIsQuizStarting(false);
          navigate('/learning');
        } else {
          setIsQuizStarting(true);
          startActualQuiz(newRunId);
        }
      } catch (e) {
        console.error('Quiz Prepare failed:', e.message);
        showUiMessage({
          type: 'error',
          title: 'Something went wrong',
          message: 'Please try again.',
          details: e.message,
          navigateTo: '/belts',
          primaryLabel: 'Back to Belts',
        });
        setIsQuizStarting(false);
        navigate('/belts');
      }
    },
    [
      navigate,
      childPin,
      hardResetQuizState,
      determineMaxQuestions,
      startActualQuiz,
      startOrResumeGameModeRun,
      resumeCorrectionRun,
      syncConfigFromStorage,
      selectedOperation,
      showUiMessage,
      applyInactivityTimeout,
      clearStoredGameModeContext,
    ]
  );

  // ---------------- ANSWER HANDLER ----------------
  const handleAnswer = useCallback(
    async (selectedAnswer) => {
      if (
        isAnimating ||
        showResult ||
        isTimerPaused ||
        !currentQuestion ||
        !quizRunId // blocks until backend run exists (both quiz and game mode)
      ) {
        return;
      }

      setIsAnimating(true);
      setTransientStreakMessage(null);

      const now = Date.now();
      const responseMs =
        questionStartTimestamp.current != null ? now - questionStartTimestamp.current : 0;

      if (inactivityTimeoutId.current) {
        clearTimeout(inactivityTimeoutId.current);
        inactivityTimeoutId.current = null;
      }

      const isCorrect = selectedAnswer === currentQuestion.correctAnswer;
      const questionId = currentQuestion.id;
      const resolvedBonusVideoIntervalCorrect =
        Number.isFinite(bonusVideoIntervalCorrect) && bonusVideoIntervalCorrect > 0
          ? bonusVideoIntervalCorrect
          : DEFAULT_BONUS_VIDEO_INTERVAL_CORRECT;
      const optimisticBonusStreak =
        isGameMode &&
        gameModeType === 'bonus' &&
        isCorrect
          ? Math.min(
              resolvedBonusVideoIntervalCorrect,
              (Number.isFinite(bonusCorrectStreak) ? bonusCorrectStreak : 0) + 1
            )
          : null;
      const optimisticBonusAnswerBadge =
        isGameMode && gameModeType === 'bonus' && isCorrect
          ? responseMs <= 2000
            ? 'lightning'
            : 'star'
          : null;
      const shouldHoldBonusOptimisticAdvance =
        optimisticBonusStreak != null &&
        optimisticBonusStreak >= resolvedBonusVideoIntervalCorrect;
      const optimisticBonusNextIndex =
        isGameMode &&
        gameModeType === 'bonus' &&
        isCorrect &&
        Array.isArray(quizQuestions) &&
        currentQuestionIndex + 1 < quizQuestions.length &&
        !shouldHoldBonusOptimisticAdvance
          ? currentQuestionIndex + 1
          : null;
      const optimisticSurfNextIndex =
        isGameMode &&
        gameModeType === 'surf' &&
        isCorrect &&
        Array.isArray(quizQuestions) &&
        currentQuestionIndex + 1 < quizQuestions.length &&
        (Number.isFinite(questionsPerQuiz) ? questionsPerQuiz : 10) >
          ((Number.isFinite(surfCorrectStreak) ? surfCorrectStreak : 0) + 1)
          ? currentQuestionIndex + 1
          : null;
      const optimisticRocketNextIndex =
        isGameMode &&
        gameModeType === 'rocket' &&
        isCorrect &&
        Array.isArray(quizQuestions) &&
        currentQuestionIndex + 1 < quizQuestions.length &&
        (Number.isFinite(rocketQuestionsPerQuiz) ? rocketQuestionsPerQuiz : 10) >
          ((Number.isFinite(rocketCorrectStreak) ? rocketCorrectStreak : 0) + 1)
          ? currentQuestionIndex + 1
          : null;
      const optimisticSurfStreak =
        isGameMode &&
        gameModeType === 'surf' &&
        isCorrect
          ? Math.min(
              Number.isFinite(questionsPerQuiz) ? questionsPerQuiz : 10,
              (Number.isFinite(surfCorrectStreak) ? surfCorrectStreak : 0) + 1
            )
          : null;
      const optimisticRocketStreak =
        isGameMode &&
        gameModeType === 'rocket' &&
        isCorrect
          ? Math.min(
              Number.isFinite(rocketQuestionsPerQuiz) ? rocketQuestionsPerQuiz : 10,
              (Number.isFinite(rocketCorrectStreak) ? rocketCorrectStreak : 0) + 1
            )
          : null;
      const isLightningModeAnswer =
        isGameMode &&
        (gameModeType === 'lightning' ||
          gameModeType == null ||
          (gameModeType !== 'surf' && gameModeType !== 'rocket' && gameModeType !== 'bonus'));
      const localLightningFastAnswer =
        isLightningModeAnswer &&
        isCorrect &&
        responseMs < lightningFastThresholdMs;
      const optimisticLightningTotal =
        localLightningFastAnswer
          ? (Number.isFinite(lightningCount) ? lightningCount : 0) + 1
          : Number.isFinite(lightningCount)
            ? lightningCount
            : 0;
      const shouldHoldLightningOptimisticAdvance =
        localLightningFastAnswer &&
        (optimisticLightningTotal >= lightningTargetCorrect ||
          optimisticLightningTotal % 5 === 0);
      const optimisticLightningNextIndex =
        isLightningModeAnswer &&
        isCorrect &&
        Array.isArray(quizQuestions) &&
        currentQuestionIndex + 1 < quizQuestions.length &&
        !shouldHoldLightningOptimisticAdvance
          ? currentQuestionIndex + 1
          : null;
      const optimisticLightningQuizStreak =
        isLightningModeAnswer ? (isCorrect ? currentQuizStreak + 1 : 0) : null;
      const playedImmediateGameModeFeedback =
        isGameMode &&
        (gameModeType === 'bonus' ||
          gameModeType === 'surf' ||
          gameModeType === 'rocket' ||
          isLightningModeAnswer);

      // ------------ GAME MODE BRANCH (BACKEND-DRIVEN) ------------
  if (isGameMode) {
  try {
    // revent double-submits (sounds overlap + double navigation)
    // isAnimating is already checked before entering handleAnswer, but keep it safe here too
    if (isAnimating) return;

    if (optimisticBonusNextIndex != null) {
      // Bonus mode can feel sluggish if we wait for the backend before swapping the question.
      // Advance the UI immediately, but keep the submission lock active until the API resolves.
      setCurrentQuestionIndex(optimisticBonusNextIndex);
      setCurrentQuestion(quizQuestions[optimisticBonusNextIndex]);
      questionStartTimestamp.current = Date.now();
    }
    if (optimisticBonusStreak != null) {
      setBonusCorrectStreak(optimisticBonusStreak);
    }
    if (optimisticBonusAnswerBadge === 'lightning') {
      setBonusLightningCount((prev) => Math.max(0, prev) + 1);
      setBonusBadgeSequence((prev) => [...(Array.isArray(prev) ? prev : []), 'lightning']);
    }
    if (optimisticBonusAnswerBadge === 'star') {
      setBonusStarCount((prev) => Math.max(0, prev) + 1);
      setBonusBadgeSequence((prev) => [...(Array.isArray(prev) ? prev : []), 'star']);
    }
    if (optimisticSurfNextIndex != null) {
      setCurrentQuestionIndex(optimisticSurfNextIndex);
      setCurrentQuestion(quizQuestions[optimisticSurfNextIndex]);
      questionStartTimestamp.current = Date.now();
    }
    if (optimisticRocketNextIndex != null) {
      setCurrentQuestionIndex(optimisticRocketNextIndex);
      setCurrentQuestion(quizQuestions[optimisticRocketNextIndex]);
      questionStartTimestamp.current = Date.now();
    }
    if (optimisticLightningNextIndex != null) {
      setCurrentQuestionIndex(optimisticLightningNextIndex);
      setCurrentQuestion(quizQuestions[optimisticLightningNextIndex]);
      questionStartTimestamp.current = Date.now();
    }
    if (optimisticSurfStreak != null) {
      setSurfCorrectStreak(optimisticSurfStreak);
    }
    if (optimisticRocketStreak != null) {
      setRocketCorrectStreak(optimisticRocketStreak);
    }
    if (isLightningModeAnswer) {
      if (localLightningFastAnswer) {
        setLightningCount(optimisticLightningTotal);
      }
      if (optimisticLightningQuizStreak != null) {
        setCurrentQuizStreak(optimisticLightningQuizStreak);
      }
      setTransientStreakMessage(null);
    }

      if (playedImmediateGameModeFeedback) {
        if (isLightningModeAnswer) {
          if (!isCorrect) audioManager.playWrongSound();
          else if (localLightningFastAnswer) audioManager.playLightningSound();
        else audioManager.playCompleteSound();
      } else if (isCorrect) {
        audioManager.playCompleteSound();
      } else {
        audioManager.playWrongSound();
      }
    }

    if (isGameMode && gameModeType === 'bonus' && !isCorrect) {
      setBonusCorrectStreak(0);
      setBonusLightningCount(0);
      setBonusStarCount(0);
      setBonusBadgeSequence([]);
      setCurrentAnswerSymbol(null);
    }

    const out = await quizSubmitAnswer(
      quizRunId,
      questionId,
      selectedAnswer,
      responseMs,
      childPin,
      {
        level: selectedTable,
        beltOrDegree: selectedDifficulty,
        forcePass: false,
      }
    );

    const playGameModeAnswerFeedback = () => {
      if (playedImmediateGameModeFeedback) return;
      if (isCorrect) audioManager.playCompleteSound();
      else audioManager.playWrongSound();
    };

    // practice (backend decides) -> go learning
    if (out?.practice) {
      // reset streak on interruption (matches quiz feel)
      setCurrentQuizStreak(0);
      setTransientStreakMessage(null);
      applyBonusState(out);

      setIsTimerPaused(true);
      setPausedTime(Date.now());
      setInterventionQuestion(mapQuestionToFrontend(out.practice));
      setShowLearningModule(true);
      setIsGameModePractice(true);
      setGameModeInterventionIndex(currentQuestionIndex);
      setIsAnimating(false);
      const practiceMode = out?.gameModeType || gameModeType;
      if (isGameMode && practiceMode === 'surf') {
        setRocketPracticeFact(null);
        setRocketPracticeReverse(null);
        setPendingSurfPractice(false);
        navigate('/learning', { replace: true });
        return;
      }
      if (isGameMode && practiceMode === 'rocket') {
        setRocketPracticeFact(null);
        setRocketPracticeReverse(null);
        setPendingRocketPractice(false);
        navigate('/learning', { replace: true });
        return;
      }
      if (isGameMode && practiceMode === 'bonus') {
        setRocketPracticeFact(null);
        setRocketPracticeReverse(null);
        navigate('/learning', { replace: true });
        return;
      }
      setRocketPracticeFact(null);
      setRocketPracticeReverse(null);
      navigate('/learning');
      return;
    }

    const resolvedGameModeType = out?.gameModeType || gameModeType || 'lightning';
    if (resolvedGameModeType && resolvedGameModeType !== gameModeType) {
      setGameModeType(resolvedGameModeType);
    }
    if (resolvedGameModeType === 'surf') {
      setGameModeType('surf');
      applySurfState(out);
      setCurrentQuizStreak(0);
      setTransientStreakMessage(null);

      if (out?.dailyStats) {
        setCorrectCount(out.dailyStats.correctCount);
        applyDailyStatsTotalMs(out.dailyStats.totalActiveMs);
        if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
        if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
      }
      if (out?.updatedProgress) applyProgressPayload(out.updatedProgress);

      const surfCompleted = !!out?.completed && (out?.beltAwarded || out?.passed);
      const expectedSurfStreak = isCorrect
        ? Math.min(
            Number.isFinite(questionsPerQuiz) ? questionsPerQuiz : 10,
            (Number.isFinite(surfCorrectStreak) ? surfCorrectStreak : 0) + 1
          )
        : Number.isFinite(surfCorrectStreak)
          ? surfCorrectStreak
          : 0;
      if (surfCompleted) {
        playGameModeAnswerFeedback();
        setSurfCorrectStreak((prev) => Math.max(prev, expectedSurfStreak));
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        setIsGameMode(false);
        setIsAnimating(false);
        if (ENABLE_ROCKET_MODE) {
          const surfOptions = generateRandomVideoOptions(surfVideoList);
          setSurfResumeAfterVideo(false);
          setShouldGoToRocketIntroAfterVideo(false);
          setShouldExitAfterVideo(false);
          setShouldGoToSurfCompleteAfterVideo(true);
          if (surfOptions) {
            setVideoOptions(surfOptions);
            navigate('/game-mode-video-select', { replace: true });
            return;
          }
          navigate('/game-mode-surf-complete', { replace: true });
          return;
        }

        const surfOptions = generateRandomVideoOptions(surfVideoList);
        if (surfOptions) {
          setShouldExitAfterVideo(true);
          setSurfResumeAfterVideo(false);
          setVideoOptions(surfOptions);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        setSurfResumeAfterVideo(false);
        setShouldExitAfterVideo(false);
        navigate('/game-mode-exit', { replace: true });
        return;
      }

      const surfPassed = !!out?.surfQuizPassed;
      if (surfPassed) {
        playGameModeAnswerFeedback();
        setSurfCorrectStreak((prev) => Math.max(prev, expectedSurfStreak));
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        setIsAnimating(false);

        const surfOptions = generateRandomVideoOptions(surfVideoList);
        if (surfOptions) {
          setShouldExitAfterVideo(false);
          setSurfResumeAfterVideo(true);
          setVideoOptions(surfOptions);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        setSurfResumeAfterVideo(false);
        await startSurfNextQuiz({ navigateToGameMode: true });
        return;
      }

      // No answer symbol in Surf Mode 2
      if (!playedImmediateGameModeFeedback) {
        if (!isCorrect) audioManager.playWrongSound();
        if (isCorrect) audioManager.playCompleteSound();
      }

      const nextIndex =
        typeof out?.nextIndex === 'number' ? out.nextIndex : currentQuestionIndex + 1;

      if (!quizQuestions || quizQuestions.length === 0 || nextIndex >= quizQuestions.length) {
        await startSurfNextQuiz({ navigateToGameMode: false });
        setIsAnimating(false);
        return;
      }

      setCurrentQuestionIndex(nextIndex);
      setCurrentQuestion(quizQuestions[nextIndex]);
      questionStartTimestamp.current = Date.now();
      setIsAnimating(false);
      return;
    }

    if (resolvedGameModeType === 'rocket') {
      setGameModeType('rocket');
      applyRocketState(out);
      setCurrentQuizStreak(0);
      setTransientStreakMessage(null);

      if (out?.dailyStats) {
        setCorrectCount(out.dailyStats.correctCount);
        applyDailyStatsTotalMs(out.dailyStats.totalActiveMs);
        if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
        if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
      }
      if (out?.updatedProgress) applyProgressPayload(out.updatedProgress);

      const rocketCompleted =
        !!out?.completed &&
        (out?.bonusRequired || out?.rocketComplete || out?.beltAwarded || out?.passed || out?.levelAwarded);
      const expectedRocketStreak = isCorrect
        ? Math.min(
            Number.isFinite(rocketQuestionsPerQuiz) ? rocketQuestionsPerQuiz : 10,
            (Number.isFinite(rocketCorrectStreak) ? rocketCorrectStreak : 0) + 1
          )
        : Number.isFinite(rocketCorrectStreak)
          ? rocketCorrectStreak
          : 0;
      if (rocketCompleted) {
        playGameModeAnswerFeedback();
        setRocketCorrectStreak((prev) => Math.max(prev, expectedRocketStreak));
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        setIsGameMode(false);
        setIsAnimating(false);
        setRocketResumeAfterVideo(false);
        const rocketOptions = generateRandomVideoOptions(
          rocketVideoList && rocketVideoList.length > 0
            ? rocketVideoList
            : ROCKET_VIDEO_FALLBACKS
        );
        if (rocketOptions) {
          setShouldExitAfterVideo(false);
          setShouldGoToRocketCompleteAfterVideo(true);
          setVideoOptions(rocketOptions);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        setShouldExitAfterVideo(false);
        setShouldGoToRocketCompleteAfterVideo(false);
        navigate('/game-mode-rocket-complete', { replace: true });
        return;
      }

      const rocketPassed = !!out?.rocketQuizPassed;
      if (rocketPassed) {
        playGameModeAnswerFeedback();
        setRocketCorrectStreak((prev) => Math.max(prev, expectedRocketStreak));
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        setIsAnimating(false);
        setShouldGoToRocketCompleteAfterVideo(false);

        const rocketOptions = generateRandomVideoOptions(
          rocketVideoList && rocketVideoList.length > 0
            ? rocketVideoList
            : ROCKET_VIDEO_FALLBACKS
        );
        if (rocketOptions) {
          setShouldExitAfterVideo(false);
          setRocketResumeAfterVideo(true);
          setVideoOptions(rocketOptions);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        setRocketResumeAfterVideo(false);
        await startRocketNextQuiz({ navigateToGameMode: true });
        return;
      }

      if (!playedImmediateGameModeFeedback) {
        if (!isCorrect) audioManager.playWrongSound();
        if (isCorrect) audioManager.playCompleteSound();
      }

      const nextIndex =
        typeof out?.nextIndex === 'number' ? out.nextIndex : currentQuestionIndex + 1;

      if (!quizQuestions || quizQuestions.length === 0 || nextIndex >= quizQuestions.length) {
        await startRocketNextQuiz({ navigateToGameMode: false });
        setIsAnimating(false);
        return;
      }

      setCurrentQuestionIndex(nextIndex);
      setCurrentQuestion(quizQuestions[nextIndex]);
      questionStartTimestamp.current = Date.now();
      setIsAnimating(false);
      return;
    }

    if (resolvedGameModeType === 'bonus') {
      setGameModeType('bonus');
      setCurrentQuizStreak(0);
      setTransientStreakMessage(null);

      if (out?.dailyStats) {
        setCorrectCount(out.dailyStats.correctCount);
        applyDailyStatsTotalMs(out.dailyStats.totalActiveMs);
        if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
        if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
      }
      if (out?.updatedProgress) applyProgressPayload(out.updatedProgress);

      const bonusCompleted =
        !!out?.completed && (out?.bonusComplete || out?.beltAwarded || out?.passed || out?.forcePass);
      if (bonusCompleted) {
        playGameModeAnswerFeedback();
        applyBonusState(out);
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        await new Promise((resolve) => setTimeout(resolve, GAME_MODE_PRE_REWARD_PREVIEW_MS));
        setIsGameMode(false);
        setIsAnimating(false);
        setBonusResumeAfterVideo(false);
        const bonusOptions = generateRandomVideoOptions(
          bonusVideoList && bonusVideoList.length > 0 ? bonusVideoList : BONUS_VIDEO_FALLBACKS
        );
        if (bonusOptions) {
          setShouldExitAfterVideo(true);
          setVideoOptions(bonusOptions);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        setShouldExitAfterVideo(false);
        navigate('/game-mode-exit', { replace: true });
        return;
      }

      if (out?.showBonusVideo) {
        playGameModeAnswerFeedback();
        applyBonusState(out);
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        await new Promise((resolve) => setTimeout(resolve, GAME_MODE_PRE_REWARD_PREVIEW_MS));
        setIsAnimating(false);

        const bonusOptions = generateRandomVideoOptions(
          bonusVideoList && bonusVideoList.length > 0 ? bonusVideoList : BONUS_VIDEO_FALLBACKS
        );
        if (bonusOptions) {
          setShouldExitAfterVideo(false);
          setBonusResumeAfterVideo(true);
          setVideoOptions(bonusOptions);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        setBonusResumeAfterVideo(false);
        setBonusCorrectStreak(0);
        setBonusLightningCount(0);
        setBonusStarCount(0);
        setBonusBadgeSequence([]);
        await startBonusNextQuiz({ navigateToGameMode: true });
        return;
      }

      applyBonusState(out);
      if (!playedImmediateGameModeFeedback) {
        if (!isCorrect) audioManager.playWrongSound();
        if (isCorrect) audioManager.playCompleteSound();
      }

      const nextIndex =
        typeof out?.nextIndex === 'number' ? out.nextIndex : currentQuestionIndex + 1;

      if (!quizQuestions || quizQuestions.length === 0 || nextIndex >= quizQuestions.length) {
        await startBonusNextQuiz({ navigateToGameMode: false });
        setIsAnimating(false);
        return;
      }

      setCurrentQuestionIndex(nextIndex);
      setCurrentQuestion(quizQuestions[nextIndex]);
      questionStartTimestamp.current = Date.now();
      setIsAnimating(false);
      return;
    }

    // Update lightning from backend authority first so we can infer fast answers.
    if (out?.dailyStats) {
      setCorrectCount(out.dailyStats.correctCount);
      applyDailyStatsTotalMs(out.dailyStats.totalActiveMs);
      if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
      if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
    } else if (isCorrect) {
      // Keep score card responsive even when backend omits dailyStats for intermediate lightning answers.
      setCorrectCount((prev) => prev + 1);
    }

    // Update lightning from backend authority first so we can infer fast answers.
    const prevTotal = lightningCount;
    const nextTotal = typeof out?.totalCorrect === 'number' ? out.totalCorrect : prevTotal;
    setLightningCount(nextTotal);

    // Determine fast/slow using backend lightning counter when available.
    // Backend increments totalCorrect only for "fast" answers.
    const backendMarkedFast = isCorrect && nextTotal > prevTotal;
    const isFastAnswer = backendMarkedFast || responseMs < lightningFastThresholdMs;

    //  Symbol + sound logic (lightning mode only shows lightning)
    let symbol = null;
    const lightningSymbol = '\u26A1';

    if (!isCorrect) {
      if (!playedImmediateGameModeFeedback) {
        audioManager.playWrongSound();
      }
      if (!isLightningModeAnswer) {
        setCurrentQuizStreak(0);
      }
      setTransientStreakMessage(null);
    } else if (isFastAnswer && !out?.slow) {
      symbol = lightningSymbol;
      if (!playedImmediateGameModeFeedback) {
        audioManager.playLightningSound();
      }
      if (!isLightningModeAnswer) {
        setCurrentQuizStreak((prev) => prev + 1);
      }
      setTransientStreakMessage(null);
    } else {
      if (!playedImmediateGameModeFeedback) {
        audioManager.playCompleteSound();
      }
      if (!isLightningModeAnswer) {
        setCurrentQuizStreak((prev) => prev + 1);
      }
      setTransientStreakMessage(null);
    }

    // Keep symbol visible briefly; lightning mode only shows the lightning symbol.
    if (symbol) {
      showAnswerSymbolFor300ms({ symbol, isCorrect });
    }

    // lightningCount already updated above

    // Video should trigger ONLY when:
    // - user answered fast (⚡)
    // - and backend totalCorrect increased to a new multiple of 5
    // This prevents "loop at 5" even if totalCorrect stays the same on slow answers.
    const reachedNewMilestone =
      symbol === lightningSymbol &&
      nextTotal > prevTotal &&
      nextTotal > 0 &&
      nextTotal % 5 === 0;
    // If backend completed the run, exit after optional final milestone video
    if (out?.completed) {
      if (out?.updatedProgress) {
        applyProgressPayload(out.updatedProgress);
      }

      if (out?.dailyStats) {
        setCorrectCount(out.dailyStats.correctCount);
        applyDailyStatsTotalMs(out.dailyStats.totalActiveMs);
        if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
        if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
      }
      if (out?.lightningComplete && out?.surfRequired) {
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        setQuizQuestions([]);
        setCurrentQuestion(null);
        setCurrentQuestionIndex(0);

        const options = generateRandomVideoOptions();

        // If we have bonus videos, ALWAYS play them at lightning completion (100),
        // even if the last answer was not ⚡ (because 100 is also a 5-milestone).
        if (options) {
          setVideoOptions(options);

          // after the selected video ends, go to Lightning Complete screen
          setShouldGoToLightningCompleteAfterVideo(true);

          // make sure we don't accidentally route to /game-mode-exit
          setShouldExitAfterVideo(false);

          setIsAnimating(false);
          navigate('/game-mode-video-select', { replace: true });
          return;
        }

        // Fallback: no videos available
        setIsAnimating(false);
        navigate('/game-mode-lightning-complete', { replace: true });
        return;
      }


      if (reachedNewMilestone) {
        setShouldExitAfterVideo(true);
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        const options = generateRandomVideoOptions();
        if (options) setVideoOptions(options);

        setIsAnimating(false);
        navigate('/game-mode-video-select', { replace: true });
        return;
      }

      setIsAnimating(false);
      setIsGameMode(false);
      navigate('/game-mode-exit', { replace: true });
      return;
    }

    // Not completed: show video on new milestone only
    if (reachedNewMilestone) {
      setIsTimerPaused(true);
      setPausedTime(Date.now());
      setShouldExitAfterVideo(false);
      const options = generateRandomVideoOptions();
      if (options) setVideoOptions(options);

      setGameModeLevel((prev) => prev + 1);

      // Advance to the next question before showing the video so we don't repeat it after return
      const nextIndex =
        typeof out?.nextIndex === 'number' ? out.nextIndex : currentQuestionIndex + 1;

      if (!quizQuestions || quizQuestions.length === 0 || nextIndex >= quizQuestions.length) {
        const restarted = await quizStart(quizRunId, childPin);
        applyInactivityTimeout(restarted);
        const backendQuestions = restarted?.questions || restarted?.run?.questions || [];
        const mapped = backendQuestions.map(mapQuestionToFrontend);

        const startIndex =
          typeof restarted?.currentIndex === 'number'
            ? restarted.currentIndex
            : typeof restarted?.run?.currentIndex === 'number'
              ? restarted.run.currentIndex
              : 0;

        const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);

        setQuizQuestions(mapped);
        setCurrentQuestionIndex(safeIndex);
        setCurrentQuestion(mapped[safeIndex]);
      } else {
        setCurrentQuestionIndex(nextIndex);
        setCurrentQuestion(quizQuestions[nextIndex]);
      }

      questionStartTimestamp.current = Date.now();

      setIsAnimating(false);
      navigate('/game-mode-video-select', { replace: true });
      return;
    }

    // Advance to next question using backend nextIndex
    const nextIndex =
      typeof out?.nextIndex === 'number' ? out.nextIndex : currentQuestionIndex + 1;

    // If we ran out of cached questions, refresh from backend (same run)
    if (!quizQuestions || quizQuestions.length === 0 || nextIndex >= quizQuestions.length) {
      const restarted = await quizStart(quizRunId, childPin);
      applyInactivityTimeout(restarted);
      const backendQuestions = restarted?.questions || restarted?.run?.questions || [];
      const mapped = backendQuestions.map(mapQuestionToFrontend);

      const startIndex =
        typeof restarted?.currentIndex === 'number'
          ? restarted.currentIndex
          : typeof restarted?.run?.currentIndex === 'number'
            ? restarted.run.currentIndex
            : 0;

      const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);

      setQuizQuestions(mapped);
      setCurrentQuestionIndex(safeIndex);
      setCurrentQuestion(mapped[safeIndex]);

      // reset timing for the new question
      questionStartTimestamp.current = Date.now();

      setIsAnimating(false);
      return;
    }

    // Normal next question
    if (optimisticLightningNextIndex == null || nextIndex !== optimisticLightningNextIndex) {
      setCurrentQuestionIndex(nextIndex);
      setCurrentQuestion(quizQuestions[nextIndex]);
    }

    // reset timing for the new question
    questionStartTimestamp.current = Date.now();

    setIsAnimating(false);
    return;
  } catch (e) {
    const fallbackRoute = getRecoveryRoute();
    logClientError('[GameMode] Failed to submit answer', e, {
      quizRunId,
      questionId,
      gameModeType,
    });
    setIsAnimating(false);
    setIsGameMode(false);
    setGameModeType(null);
    setQuizRunId(null);
    setQuizQuestions([]);
    setCurrentQuestion(null);
    showUiMessage({
      type: 'error',
      title: "Something went wrong ",
      message: 'Please try again.',
    });
    navigate(fallbackRoute, { replace: true });
    return;
  }
}


      // ------------ NORMAL QUIZ BRANCH (mostly unchanged) ------------
      const timeTaken = responseMs / 1000;
      const nextIndex = currentQuestionIndex + 1;
      const totalForProgress = isPretest
        ? pretestQuestionCount || 20
        : maxQuestions;
      const progressStep = totalForProgress > 0 ? 100 / totalForProgress : 0;

      const streakMilestones = [3, 5, 10, 15, 20];
      let newQuizStreak = currentQuizStreak;
      let symbol;
      let triggerStreakMessage = null;

      if (isCorrect) {
        newQuizStreak += 1;
        const isStreakMilestoneHit = !isPretest && streakMilestones.includes(newQuizStreak);

        if (responseMs < lightningFastThresholdMs) {
          symbol = '⚡';
          if (!isStreakMilestoneHit) audioManager.playLightningSound();
        } else {
          symbol = '✓';
          if (!isStreakMilestoneHit) audioManager.playCompleteSound();
        }

        if (isStreakMilestoneHit) {
          const streakSlice = answerSymbols.slice(-newQuizStreak + 1);
          const isLightningStreak =
            streakSlice.every((a) => a.symbol === '⚡') && symbol === '⚡';

          triggerStreakMessage = {
            text: `${newQuizStreak} IN A ROW`,
            symbolType: isLightningStreak ? 'lightning' : 'check',
            count: newQuizStreak,
          };

          if (isLightningStreak) {
            audioManager.playLightningStreakSound(newQuizStreak);
          } else {
            audioManager.playStreakSound(newQuizStreak);
          }
        }

        setCurrentQuizStreak(newQuizStreak);
        if (!isPretest) {
          setAnswerSymbols((prev) => [...prev, { symbol, isCorrect: true, timeTaken }]);
        }
        setSessionCorrectCount((s) => s + 1);
      } else {
        registerQuizDisruption();
        newQuizStreak = 0;
        setCurrentQuizStreak(0);
        symbol = '';
        audioManager.playWrongSound();
        setWrongCount((w) => w + 1);
        if (!isPretest) {
          setAnswerSymbols((prev) => [...prev, { symbol, isCorrect: false, timeTaken }]);
        }
        setTransientStreakMessage(null);
      }

      if (progressStep > 0) {
        setQuizProgress((prev) => Math.min(prev + progressStep, 100));
      }

      let uiAdvancedOptimistically = false;
      if (isCorrect && quizDisruptionStreakRef.current < 2 && nextIndex < quizQuestions.length) {
        // Keep instant-feel UX for normal flow; avoid flicker after repeated disruptions.
        setCurrentQuestionIndex(nextIndex);
        setCurrentQuestion(quizQuestions[nextIndex]);
        questionStartTimestamp.current = Date.now();
        uiAdvancedOptimistically = true;
      }

      setTransientStreakMessage(triggerStreakMessage);
      if (triggerStreakMessage) setTimeout(() => setTransientStreakMessage(null), 500);

      try {
        const answerOptions = isPretest
          ? {}
          : {
              level: selectedTable,
              beltOrDegree: selectedDifficulty,
              forcePass: false,
            };

        const out = await quizSubmitAnswer(
          quizRunId,
          questionId,
          selectedAnswer,
          responseMs,
          childPin,
          answerOptions
        );

        if (isCorrect) {
          resetQuizDisruptionStreak();
        }

        if (out.completed) {
          const totalTimeMs = out.summary?.totalActiveMs || elapsedTime * 1000;
          const sessionTimeSeconds = Math.round(totalTimeMs / 1000);

          setIsAnimating(false);
          localStorage.setItem('math-last-quiz-duration', sessionTimeSeconds);
          setQuizStartTime(null);
          setSessionCorrectCount(out.sessionCorrectCount || 0);

          if (out.dailyStats) {
            setCorrectCount(out.dailyStats.correctCount);
            applyDailyStatsTotalMs(out.dailyStats.totalActiveMs, { skipSessionAdjust: true });
            if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
            if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
          }
          if (out.updatedProgress) applyProgressPayload(out.updatedProgress);

          if (isPretest) {
            setQuizProgress(100);
            stopPretestTimer();
            setIsTimerPaused(true);

            const resultPayload = {
              passed: out.passed === true,
              failReason: out.failReason || null,
              summary: out.summary || null,
              totalTimeMs: out.totalTimeMs ?? out.summary?.totalActiveMs ?? totalTimeMs,
              timeLimitMs: out.timeLimitMs ?? out.pretestTimeLimitMs ?? pretestTimeLimitMs,
              level: selectedTable,
              operation: selectedOperation,
              levelAwarded: out.levelAwarded,
              pretestSkipped: out.pretestSkipped,
            };

            setPretestResult(resultPayload);

            navigate('/pretest-result', {
              replace: true,
              state: { sessionTimeSeconds, pretestResult: resultPayload },
            });
            return;
          }

          if (out.passed) {
            setShowResult(true);
            navigate('/results', { replace: true, state: { sessionTimeSeconds } });
          } else {
            if (selectedDifficulty && selectedTable != null) {
              localStorage.setItem('game-mode-belt', selectedDifficulty);
              localStorage.setItem('game-mode-table', String(selectedTable));
              localStorage.setItem('game-mode-operation', selectedOperation);
            }

            setIsAnimating(false);
            setQuizStartTime(null);
            setSessionCorrectCount(out.sessionCorrectCount || 0);
            localStorage.setItem(
              'math-last-quiz-duration',
              Math.round((out.summary?.totalActiveMs || 0) / 1000)
            );
            setIsTimerPaused(true);

            setShowWayToGoAfterFailure(true);
            navigate('/way-to-go');
          }
        } else if (out.practice) {
          setIsTimerPaused(true);
          setPausedTime(Date.now());
          setInterventionQuestion(mapQuestionToFrontend(out.practice));
          setShowLearningModule(true);
          navigate('/learning');
          setIsAnimating(false);
        } else {
          if (out.dailyStats) {
            setCorrectCount(out.dailyStats.correctCount);
            applyDailyStatsTotalMs(out.dailyStats.totalActiveMs);
            if (out.dailyStats.grandTotal !== undefined) setGrandTotalCorrect(out.dailyStats.grandTotal);
            if (out.dailyStats.currentStreak !== undefined) setCurrentStreak(out.dailyStats.currentStreak);
          }

          const backendNextIndexKnown = typeof out?.nextIndex === 'number';
          const fallbackNextIndex = currentQuestionIndex + 1;
          const resolvedNextIndex = backendNextIndexKnown ? out.nextIndex : fallbackNextIndex;
          if (totalForProgress > 0) {
            const backendProgress = Math.min((Math.max(0, resolvedNextIndex) * 100) / totalForProgress, 100);
            setQuizProgress((prev) => Math.max(prev, backendProgress));
          }

          if (out?.next) {
            const mappedNext = mapQuestionToFrontend(out.next);
            if (mappedNext) {
              setCurrentQuestion(mappedNext);
              if (backendNextIndexKnown) {
                setCurrentQuestionIndex(Math.max(0, resolvedNextIndex));
              } else {
                setCurrentQuestionIndex(Math.max(0, fallbackNextIndex));
              }
              questionStartTimestamp.current = Date.now();
              setIsAnimating(false);
              return;
            }
          }

          if (
            Array.isArray(quizQuestions) &&
            quizQuestions.length > 0 &&
            resolvedNextIndex >= 0 &&
            resolvedNextIndex < quizQuestions.length
          ) {
            const targetIndex = Math.max(0, resolvedNextIndex);
            if (!uiAdvancedOptimistically || targetIndex !== nextIndex) {
              setCurrentQuestionIndex(targetIndex);
              setCurrentQuestion(quizQuestions[targetIndex]);
              questionStartTimestamp.current = Date.now();
            }
            setIsAnimating(false);
            return;
          }

          // If local cache does not match backend pointer, resync from backend.
          if (quizRunId && childPin) {
            const restarted = await quizStart(quizRunId, childPin);
            applyInactivityTimeout(restarted);
            const backendQuestions = restarted?.questions || restarted?.run?.questions || [];
            if (backendQuestions.length > 0) {
              const mapped = backendQuestions.map(mapQuestionToFrontend);
              const startIndex =
                typeof restarted?.currentIndex === 'number'
                  ? restarted.currentIndex
                  : typeof restarted?.run?.currentIndex === 'number'
                    ? restarted.run.currentIndex
                    : Math.max(0, Math.min(resolvedNextIndex, mapped.length - 1));
              const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);
              setQuizQuestions(mapped);
              setCurrentQuestionIndex(safeIndex);
              setCurrentQuestion(mapped[safeIndex]);
              questionStartTimestamp.current = Date.now();
            }
          }
          setIsAnimating(false);
        }
      } catch (e) {
        console.error('Quiz Answer/State update failed:', e.message);
        if (String(e.message || '').toLowerCase().includes('not the current question')) {
          try {
            if (quizRunId && childPin) {
              const restarted = await quizStart(quizRunId, childPin);
              applyInactivityTimeout(restarted);
              const backendQuestions = restarted?.questions || restarted?.run?.questions || [];
              if (backendQuestions.length > 0) {
                const mapped = backendQuestions.map(mapQuestionToFrontend);
                const startIndex =
                  typeof restarted?.currentIndex === 'number'
                    ? restarted.currentIndex
                    : typeof restarted?.run?.currentIndex === 'number'
                      ? restarted.run.currentIndex
                      : 0;
                const safeIndex = Math.min(Math.max(startIndex, 0), mapped.length - 1);
                setQuizQuestions(mapped);
                setCurrentQuestionIndex(safeIndex);
                setCurrentQuestion(mapped[safeIndex]);
                questionStartTimestamp.current = Date.now();
              }
            }
          } catch (syncError) {
            console.error('Failed to resync after stale-question submit:', syncError?.message || syncError);
          }
          setIsAnimating(false);
          return;
        }
        setIsAnimating(false);
        showUiMessage({
          type: 'error',
          title: 'Something went wrong',
          message: 'Please try again.',
          details: e.message || 'Unknown error',
          navigateTo: '/belts',
          primaryLabel: 'Back to Belts',
        });
        navigate('/belts');
      }
    },
    [
      isAnimating,
      showResult,
      isTimerPaused,
      currentQuestion,
      quizRunId,
      childPin,
      selectedTable,
      selectedDifficulty,
      currentQuestionIndex,
      quizQuestions,
      maxQuestions,
      currentQuizStreak,
      answerSymbols,
      elapsedTime,
      isGameMode,
      gameModeType,
      bonusCorrectStreak,
      bonusVideoIntervalCorrect,
      lightningCount,
      lightningFastThresholdMs,
      inactivityTimeoutMs,
      navigate,
      applyInactivityTimeout,
      applyBonusState,
      applySurfState,
      applyRocketState,
      showAnswerSymbolFor300ms,
      startSurfNextQuiz,
      startRocketNextQuiz,
      startBonusNextQuiz,
      setShouldExitAfterVideo,
      setSurfResumeAfterVideo,
      setRocketResumeAfterVideo,
      setBonusResumeAfterVideo,
      setPendingRocketPractice,
      setShouldGoToRocketIntroAfterVideo,
      setShouldGoToSurfCompleteAfterVideo,
      setShouldGoToRocketCompleteAfterVideo,
      setVideoOptions,
      generateRandomVideoOptions,
      surfVideoList,
      rocketVideoList,
      bonusVideoList,
      setIsTimerPaused,
      setPausedTime,
      isPretest,
      pretestQuestionCount,
      stopPretestTimer,
      pretestTimeLimitMs,
      selectedOperation,
      applyProgressPayload,
      registerQuizDisruption,
      resetQuizDisruptionStreak,
      showUiMessage,
      getRecoveryRoute,
      logClientError,
    ]
  );

  // ---------------- PRACTICE ANSWER ----------------
  const handlePracticeAnswer = useCallback(
    async (questionId, answer) => {
      if (!quizRunId || !childPin) {
        console.error('Quiz not active for practice answer.');
        return { stillPracticing: true, completed: false };
      }

      try {
        const out = await quizPracticeAnswer(quizRunId, questionId, answer, childPin);
        applyBonusState(out);

        if (out.completed) {
          setQuizStartTime(null);
          setIsTimerPaused(true);
          setElapsedTime(0);
          setSessionCorrectCount(out.sessionCorrectCount || 0);
          setCurrentQuestion(null);
          setQuizRunId(null);
          return out;
        }

        if (out?.surfQuizRestarted) {
          if (out?.questions && Array.isArray(out.questions)) {
            const mapped = out.questions.map(mapQuestionToFrontend);
            setQuizQuestions(mapped);
            setCurrentQuestionIndex(0);
            setCurrentQuestion(mapped[0]);
            questionStartTimestamp.current = Date.now();
          }

          // Keep paused until /game-mode is visible.
          // App route effect handles the single source of truth for resume + time rebase.
          setIsTimerPaused(true);
          if (!pausedTime) setPausedTime(Date.now());

          setGameModeType('surf');
          applySurfState(out);
          if (typeof out?.surfCorrectStreak !== 'number') {
            setSurfCorrectStreak(0);
          }
          setIsGameModePractice(false);

          navigate('/game-mode', { replace: true });
          return out;
        }

        if (out?.rocketQuizRestarted) {
          if (out?.questions && Array.isArray(out.questions)) {
            const mapped = out.questions.map(mapQuestionToFrontend);
            setQuizQuestions(mapped);
            setCurrentQuestionIndex(0);
            setCurrentQuestion(mapped[0]);
            questionStartTimestamp.current = Date.now();
          }

          // Keep paused until /game-mode is visible.
          // App route effect handles the single source of truth for resume + time rebase.
          setIsTimerPaused(true);
          if (!pausedTime) setPausedTime(Date.now());

          setGameModeType('rocket');
          applyRocketState(out);
          if (typeof out?.rocketCorrectStreak !== 'number') {
            setRocketCorrectStreak(0);
          }
          setIsGameModePractice(false);

          navigate('/game-mode', { replace: true });
          return out;
        }

        if (out?.bonusQuizRestarted) {
          if (out?.next) {
            const nextQ = mapQuestionToFrontend(out.next);
            setCurrentQuestion(nextQ);
          }
          if (typeof out?.nextIndex === 'number') {
            setCurrentQuestionIndex(Math.max(0, out.nextIndex));
          }

          setIsTimerPaused(true);
          if (!pausedTime) setPausedTime(Date.now());

          setGameModeType('bonus');
          applyBonusState(out);
          if (typeof out?.bonusCorrectStreak !== 'number') {
            setBonusCorrectStreak(0);
          }
          setIsGameModePractice(false);

          navigate('/game-mode', { replace: true });
          return out;
        }

        if (out.resume) {
          if (Number.isInteger(out.nextIndex)) setCurrentQuestionIndex(out.nextIndex);
          if (isGameMode) {
            // Keep game-mode paused here; App route effect resumes and rebases exactly once.
            setIsTimerPaused(true);
            if (!pausedTime) setPausedTime(Date.now());
          } else {
            // Non-game quiz keeps existing local resume behavior.
            setIsTimerPaused(false);
            if (pausedTime) {
              setQuizStartTime((prev) => (prev ? prev + (Date.now() - pausedTime) : prev));
            }
          }

          if (out.next) {
            // backend gives next question
            const nextQ = mapQuestionToFrontend(out.next);
            setCurrentQuestion(nextQ);
          }

          questionStartTimestamp.current = Date.now();

          setInterventionQuestion(null);
          setShowLearningModule(false);

          if (isGameMode) {
            setIsGameModePractice(false);
            navigate('/game-mode', { replace: true });
          }
        }

        return out;
      } catch (e) {
        console.error('Practice submission failed:', e.message);
        setIsTimerPaused(true);
        setPausedTime(Date.now());
        return { stillPracticing: true, error: e.message };
      }
    },
    [
      quizRunId,
      childPin,
      pausedTime,
      isGameMode,
      navigate,
      applyBonusState,
      applySurfState,
      applyRocketState,
      setBonusCorrectStreak,
      setCurrentQuestionIndex,
      setRocketCorrectStreak,
    ]
  );

  const handleInactivityApi = useCallback(async (runId, pin) => {
    const out = await quizHandleInactivity(runId, pin);
    applyBonusState(out);
    if (out?.practice) {
      return { ...out, practice: mapQuestionToFrontend(out.practice) };
    }
    return out;
  }, [applyBonusState]);
  const playInactivityClick = useCallback(() => {
    audioManager.playSoftClick();
  }, []);

  useInactivityTimerEffect({
    isQuittingRef,
    inactivityTimeoutId,
    quizRunId,
    currentQuestion,
    isTimerPaused,
    showResult,
    isAwaitingInactivityResponse,
    isPretest,
    pretestInactivityTimeoutMs,
    inactivityTimeoutMs,
    pretestQuestionCount,
    maxQuestions,
    setQuizProgress,
    setIsAwaitingInactivityResponse,
    onPlayInactivityClick: playInactivityClick,
    onRegisterQuizDisruption: registerQuizDisruption,
    handleInactivityApi,
    childPin,
    setCurrentQuizStreak,
    setTransientStreakMessage,
    setBonusCorrectStreak,
    setBonusLightningCount,
    setBonusStarCount,
    setBonusBadgeSequence,
    setPausedTime,
    setInterventionQuestion,
    setShowLearningModule,
    isGameMode,
    setIsGameModePractice,
    setGameModeInterventionIndex,
    currentQuestionIndex,
    gameModeType,
    setRocketPracticeFact,
    setRocketPracticeReverse,
    setPendingSurfPractice,
    setPendingRocketPractice,
    navigate,
    setQuizStartTime,
    setSessionCorrectCount,
    stopPretestTimer,
    pretestTimeLimitMs,
    selectedTable,
    selectedOperation,
    setPretestResult,
    setIsGameMode,
    setIsTimerPaused,
    getRecoveryRoute,
    logClientError,
    showUiMessage,
    pathname: location.pathname,
  });

  useQuizTimerEffect({
    isTimerPaused,
    quizStartTime,
    setElapsedTime,
  });

  usePretestCountdownEffect({
    pretestTimerRunning,
    pretestTimerStartRef,
    pretestTimerInitialRef,
    setPretestRemainingMs,
  });

  // ---------------- QUIT/RESET ----------------
  const handleConfirmQuit = useCallback((logoutReason = null) => {
    setShowQuitModal(false);
    const inactiveDurationMs =
      showLearningTime && logoutReason?.reason === 'inactivity' ? logoutReason.inactiveDurationMs : null;
    void stopAppUsage(inactiveDurationMs);
    setIsLoggedIn(false);
    hardResetQuizState({ preserveGameModeContext: true });
    isQuittingRef.current = true;
    navigate('/', { replace: true });

    setTimeout(() => {
      isQuittingRef.current = false;
    }, 3000);
  }, [navigate, hardResetQuizState, showLearningTime, stopAppUsage]);

  const handleCancelQuit = useCallback(() => setShowQuitModal(false), []);

  const handleInitiateQuit = useCallback(() => setShowQuitModal(true), []);
  const handleInitiateReset = useCallback(() => setShowResetModal(true), []);
  const handleCancelReset = useCallback(() => setShowResetModal(false), []);

  const handleConfirmReset = useCallback(async () => {
    void stopAppUsage();
    if (childPin) {
      try {
        await userResetProgress(childPin);
      } catch (e) {
        console.error('Backend progress reset failed:', e.message);
      }
    }

    localStorage.clear();
    setIsLoggedIn(false);
    hardResetQuizState();
    setChildPin('');
    setChildName('');
    setChildAge('');
    setTableProgress({});
    setProgressByOperation({});
    setSelectedOperation(DEFAULT_OPERATION);
    setShowResetModal(false);
    navigate('/', { replace: true });
  }, [navigate, hardResetQuizState, childPin, stopAppUsage]);

  const handleNameChange = useCallback((e) => setChildName(e.target.value), []);
  const handleAgeChange = useCallback((e) => setChildAge(e.target.value), []);
  const handlePinChange = useCallback((e) => setChildPin(e.target.value), []);

  // Quiz time limit (unchanged)
  const quizTimeLimit = (() => {
    if (!selectedDifficulty || !selectedDifficulty.startsWith('black')) return 0;
    const degree = parseInt(selectedDifficulty.split('-')[1]);
    switch (degree) {
      case 1:
        return 60;
      case 2:
        return 55;
      case 3:
        return 50;
      case 4:
        return 45;
      case 5:
        return 40;
      case 6:
        return 35;
      case 7:
        return 30;
      default:
        return 0;
    }
  })();
  const sliceDeps = {
    selectedTable,
    setSelectedTable,
    selectedDifficulty,
    setSelectedDifficulty,
    quizRunId,
    setQuizRunId,
    startLevelEntry,
    beginPretestFromIntro,
    startQuizWithDifficulty,
    startActualQuiz,
    resumeCorrectionRun,
    handleAnswer,
    transientStreakMessage,
    streakPosition,
    tempNextRoute,
    setTempNextRoute,
    isGameMode,
    setIsGameMode,
    gameModeType,
    setGameModeType,
    lightningCount,
    setLightningCount,
    lightningCycleStart,
    setLightningCycleStart,
    lightningTargetCorrect,
    surfQuizNumber,
    surfCorrectStreak,
    completedSurfQuizzes,
    surfQuizzesRequired,
    questionsPerQuiz,
    rocketQuizNumber,
    rocketCorrectStreak,
    completedRocketQuizzes,
    rocketQuizzesRequired,
    rocketQuestionsPerQuiz,
    bonusCorrectStreak,
    setBonusCorrectStreak,
    bonusLightningCount,
    setBonusLightningCount,
    bonusStarCount,
    setBonusStarCount,
    bonusBadgeSequence,
    setBonusBadgeSequence,
    bonusVideoIntervalCorrect,
    currentAnswerSymbol,
    setCurrentAnswerSymbol,
    isGameModePractice,
    gameModeInterventionIndex,
    showWayToGoAfterFailure,
    setShowWayToGoAfterFailure,
    questionStartTimestamp,
    shouldExitAfterVideo,
    setShouldExitAfterVideo,
    pendingSurfPractice,
    setPendingSurfPractice,
    pendingRocketPractice,
    setPendingRocketPractice,
    rocketPracticeFact,
    setRocketPracticeFact,
    rocketPracticeReverse,
    setRocketPracticeReverse,
    surfResumeAfterVideo,
    setSurfResumeAfterVideo,
    rocketResumeAfterVideo,
    setRocketResumeAfterVideo,
    bonusResumeAfterVideo,
    setBonusResumeAfterVideo,
    videoOptions,
    setVideoOptions,
    handleVideoSelection,
    videoList,
    surfVideoList,
    rocketVideoList,
    bonusVideoList,
    startSurfNextQuiz,
    startRocketNextQuiz,
    startBonusNextQuiz,
    shouldGoToLightningCompleteAfterVideo,
    setShouldGoToLightningCompleteAfterVideo,
    shouldGoToRocketIntroAfterVideo,
    setShouldGoToRocketIntroAfterVideo,
    shouldGoToSurfCompleteAfterVideo,
    setShouldGoToSurfCompleteAfterVideo,
    shouldGoToRocketCompleteAfterVideo,
    setShouldGoToRocketCompleteAfterVideo,
    isRocketModeEnabled: ENABLE_ROCKET_MODE,
    startOrResumeGameModeRun,
    isAnimating,
    setIsAnimating,
    showResult,
    setShowResult,
    quizProgress,
    setQuizProgress,
    correctCount,
    setCorrectCount,
    sessionCorrectCount,
    grandTotalCorrect,
    wrongCount,
    setWrongCount,
    answerSymbols,
    setAnswerSymbols,
    currentQuestion,
    setCurrentQuestion,
    currentQuestionIndex,
    setCurrentQuestionIndex,
    maxQuestions,
    quizStartTime,
    setQuizStartTime,
    wordProblemRemainingMs: Math.max(0, wordProblemRemainingAtStartMs - elapsedTime * 1000),
    expireWordProblem: async () => {
      if (selectedDifficulty !== 'word-problems' || !quizRunId) return;
      setIsTimerPaused(true); setQuizStartTime(null);
      try { await quizComplete(quizRunId, childPin); }
      catch (error) {
        showUiMessage({ type:'error', title:'Could not finish the quiz', message:'Please return to Word Problems and retry.', navigateTo:'/word-problems', primaryLabel:'Back to Word Problems' });
        navigate('/word-problems', {replace:true}); return;
      }
      localStorage.setItem('game-mode-belt', 'word-problems');
      localStorage.setItem('game-mode-table', String(selectedTable));
      localStorage.setItem('game-mode-operation', selectedOperation);
      navigate('/game-mode-intro', { replace: true });
    },
    elapsedTime,
    setElapsedTime,
    pausedTime,
    setPausedTime,
    isTimerPaused,
    setIsTimerPaused,
    totalTimeToday,
    quizTimeLimit,
    isInitialPrepLoading,
    isQuizStarting,
    setIsQuizStarting,
    isAwaitingInactivityResponse,
    showLearningModule,
    setShowLearningModule,
    learningModuleContent,
    setLearningModuleContent,
    pendingDifficulty,
    setPendingDifficulty,
    preQuizPracticeItems,
    setPreQuizPracticeItems,
    interventionQuestion,
    setInterventionQuestion,
    handlePracticeAnswer,
    childName,
    setChildName,
    handleNameChange,
    childAge,
    setChildAge,
    handleAgeChange,
    childPin,
    isLoggedIn,
    setChildPin,
    handlePinChange,
    handlePinSubmit,
    handleDemoLogin,
    userThemeKey,
    selectedTheme,
    updateThemeAndNavigate,
    isLoginLoading,
    showSiblingCheck,
    loginPendingName,
    handleSiblingCheck,
    showDailyStreakAnimation,
    streakCountToDisplay,
    handleDailyStreakNext,
    handleInitiateReset,
    handleConfirmReset,
    handleCancelReset,
    handleConfirmQuit,
    handleCancelQuit,
    handleInitiateQuit,
    showQuitModal,
    setShowQuitModal,
    showResetModal,
    setShowResetModal,
    showSettings,
    setShowSettings,
    uiMessage,
    showUiMessage,
    clearUiMessage,
    isQuittingRef,
    tableProgress,
    setTableProgress,
    progressByOperation,
    operationsMeta,
    flowMode,
    refreshOperationAndProgress,
    preTestSection,
    setPreTestSection,
    preTestQuestions,
    setPreTestQuestions,
    preTestCurrentQuestion,
    setPreTestCurrentQuestion,
    preTestScore,
    setPreTestScore,
    preTestTimer,
    setPreTestTimer,
    preTestTimerActive,
    setPreTestTimerActive,
    preTestResults,
    setPreTestResults,
    completedSections,
    showPreTestPopup,
    isPretest,
    isPretestIntroVisible,
    setIsPretest,
    pretestQuestionCount,
    pretestTimeLimitMs,
    pretestRemainingMs,
    pretestResult,
    setPretestResult,
    setIsPretestIntroVisible,
    stopPretestTimer,
    selectedOperation,
    setSelectedOperation,
    navigate,
    lastQuestion,
    showSpeedTest,
    speedTestPopupVisible,
    speedTestPopupAnimation,
    speedTestNumbers,
    currentSpeedTestIndex,
    speedTestStartTime,
    speedTestTimes,
    speedTestComplete,
    speedTestStarted,
    speedTestCorrectCount,
    speedTestShowTick,
    studentReactionSpeed,
    currentStreak,
    hardResetQuizState,
    playFactVideoAfterStreak,
    setPlayFactVideoAfterStreak,
    hideStatsUI,
    setHideStatsUI,
    setSessionCorrectCount,
  };

  return {
    ...buildQuizSlice(sliceDeps),
    ...buildGameModeSlice(sliceDeps),
    ...buildPretestSlice(sliceDeps),
    ...buildUiSlice(sliceDeps),
    showLearningTime,
  };
};

export default useMathGame;
