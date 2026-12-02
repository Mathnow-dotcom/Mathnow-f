// src/api/mathApi.js

const API_BASE_URL = import.meta.env.VITE_API_BASE || 'http://localhost:8080/api';
export const correctionState = (runId, pin) => callApi(`/quiz/${encodeURIComponent(runId)}/correction`, 'GET', null, pin);
export const pendingCorrection = pin => callApi('/quiz/pending-correction', 'GET', null, pin);
export const correctionAction = (runId, pin, body) => callApi(`/quiz/${encodeURIComponent(runId)}/correction`, 'POST', body, pin, { keepalive: true });
export const programProgress = pin => callApi('/user/program', 'GET', null, pin);
export const programReports = (pin, student = '') => callApi('/admin/assessments/progress?' + new URLSearchParams({ student }), 'GET', null, pin);

// Assessment requests use the same PIN authentication as the existing learning APIs.
export const assessmentCurrent = (pin, type = 'A', flow = 'learning', part = null) => callApi(`/assessments/current?type=${encodeURIComponent(type)}&flow=${encodeURIComponent(flow)}${part ? `&part=${part}` : ''}`, 'GET', null, pin);
export const standaloneTestAvailability = (pin, type, part, signal) => {
  const params = new URLSearchParams({ type });
  if (part != null) params.set('part', part);
  return callApi(`/assessments/availability?${params}`, 'GET', null, pin, { signal, cache: 'no-store' });
};
export const assessmentStart = (pin, beginKey, session, type = 'A', flow = 'learning', part = null) =>
  callApi('/assessments/start', 'POST', { beginKey, session, type, flow, part }, pin);
export const assessmentUpdate = async (pin, id, body) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_BASE_URL}/assessments/${encodeURIComponent(id)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pin': pin },
      body: JSON.stringify(body), keepalive: true, signal: controller.signal,
    });
    if (!response.ok) throw new Error('Unable to save the test. Please retry.');
    return await response.json();
  } finally { clearTimeout(timeout); }
};
export const assessmentReports = (pin, filters) =>
  callApi(`/admin/assessments?${new URLSearchParams(filters)}`, 'GET', null, pin);
export const assessmentExport = async (pin, filters) => {
  const response = await fetch(`${API_BASE_URL}/admin/assessments/export?${new URLSearchParams(filters)}`, {
    headers: { 'x-pin': pin },
  });
  if (!response.ok) throw new Error('Could not export test results.');
  return response.blob();
};

/**
 * Helper function for authenticated API calls.
 * @param {string} endpoint The API endpoint (e.g., '/auth/login-pin').
 * @param {string} method The HTTP method (e.g., 'POST').
 * @param {object} [body] The request body object.
 * @param {string} [pin] The user's PIN for the x-pin header.
 */
async function callApi(endpoint, method = 'GET', body = null, pin = null, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (pin) {
    headers['x-pin'] = pin;
  }

  const config = {
    ...options,
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, config);
  let data = {};
  let rawText = '';
  if (response.status !== 204) {
    rawText = await response.text();
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        if (response.ok) {
          throw new Error(`Invalid JSON response from ${endpoint}`);
        }
      }
    }
  }

  if (!response.ok) {
    const fallbackMessage =
      rawText && rawText.trim().length > 0
        ? rawText
        : `API call failed: ${response.status} ${response.statusText}`;
    throw new Error(
      data?.error?.message || data?.error || fallbackMessage
    );

  }

  return data;
}

export const authLogin = async (pin, name = 'Player', school, grade) => {
  return callApi('/auth/login-pin', 'POST', { pin, name, school, grade });
};

export const authDemoLogin = (demoAccount) =>
  callApi('/auth/login-pin', 'POST', { demoAccount });

export const userUpdateTheme = async (themeKey, pin) => {
  return callApi('/user/theme', 'POST', { themeKey }, pin);
};

// FIX: Ensure quizPrepare receives and passes the pin parameter.
// The useMathGame hook already calls this correctly with the pin.
export const quizPrepare = async (
  level,
  beltOrDegree,
  pin,
  operation = 'add',
  gameMode = false,
  targetCorrect = null,
  gameModeType = null
) => {
  const body = { level, beltOrDegree, operation };

  if (gameMode) {
    body.gameMode = true;
    if (targetCorrect != null) body.targetCorrect = targetCorrect;
    if (gameModeType) body.gameModeType = gameModeType;
  }

  return callApi('/quiz/prepare', 'POST', body, pin);
};

export const quizHandleInactivity = async (quizRunId, pin) => {
  return callApi('/quiz/inactivity', 'POST', { quizRunId }, pin);
};

export const quizSubmitAnswer = async (
  quizRunId,
  questionId,
  answer,
  responseMs,
  pin,
  { level, beltOrDegree, forcePass = false } = {}
) => {
  const body = { quizRunId, questionId, answer, responseMs };
  if (level !== undefined) body.level = level;
  if (beltOrDegree !== undefined) body.beltOrDegree = beltOrDegree;
  if (forcePass) body.forcePass = true;

  return callApi('/quiz/answer', 'POST', body, pin);
};


export const quizStart = async (quizRunId, pin) => {
  return callApi('/quiz/start', 'POST', { quizRunId }, pin);
};

export const quizPracticeAnswer = async (quizRunId, questionId, answer, pin) => {
  return callApi('/quiz/practice/answer', 'POST', { quizRunId, questionId, answer }, pin);
};

export const quizComplete = async (quizRunId, pin) => {
  return callApi('/quiz/complete', 'POST', { quizRunId }, pin);
};

export const userResetProgress = async (pin) => {
  return callApi('/user/reset', 'POST', {}, pin);
};


export const userGetDailyStats = async (pin) => {
  return callApi('/user/daily', 'GET', null, pin);
};

export const userUsageHeartbeat = async (sessionId, pin, resetElapsed = false) => {
  return callApi('/user/usage/heartbeat', 'POST', { sessionId, resetElapsed }, pin);
};

export const userUsageStop = async (sessionId, pin, inactiveDurationMs = null) => {
  const body = { sessionId };
  if (Number.isFinite(inactiveDurationMs) && inactiveDurationMs > 0) {
    body.inactiveDurationMs = inactiveDurationMs;
  }
  return callApi('/user/usage/stop', 'POST', body, pin);
};

// A page may disappear before React can await logout. keepalive lets that final
// checkpoint survive navigation/refresh without making background polling activity.
export const userUsageStopOnPageHide = (sessionId, pin) => {
  if (!sessionId || !pin) return;
  void fetch(`${API_BASE_URL}/user/usage/stop`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', 'x-pin': pin },
    body: JSON.stringify({ sessionId }),
  });
};

export const userGetProgress = async (pin) => {
  return callApi('/user/progress', 'GET', null, pin);
};

export const userGetOperations = async (pin) => {
  return callApi('/user/operations', 'GET', null, pin);
};

export const submitVideoRating = async (rating, level, beltOrDegree, pin) => {
  return callApi('/user/rate-video', 'POST', { rating, level, beltOrDegree }, pin);
};

/**
 * Maps a backend question object (from GeneratedQuestion model) to the frontend format.
 * Includes FIX for missing 'choices' array (answers) and displays for L1 White Belt (digit identification).
 */

// export function mapQuestionToFrontend(backendQuestion) {
//   if (!backendQuestion) return null;
//   const a = backendQuestion.params?.a ?? '';
//   const b = backendQuestion.params?.b ?? '';
//   let questionString = backendQuestion.question;

//   if (!questionString) { 
//     questionString = `${a} + ${b}`;
//   }
  
//   // FIX 2: Ensure 'answers' array is always present to prevent map() crash
//   const answers = backendQuestion.choices || [] ;
//   console.log('Mapped question:', { questionString, answers });
  
//   return {
//     id: backendQuestion._id || backendQuestion.id, // Use id or _id for consistency
//     question: questionString,
//     correctAnswer: backendQuestion.correctAnswer,
//     answers: answers, // Use the fixed array
//   };
// }

// src/api/mathApi.js  (keep the other exports as-is)

/**
 * Ensure the frontend always gets a complete question object:
 *  - question: "A + B"
 *  - correctAnswer: number
 *  - answers: [four unique numbers incl. correct]
 */
export function mapQuestionToFrontend(backendQuestion) {
  if (!backendQuestion) return null;

  const textChoices = Array.isArray(backendQuestion?.textChoices)
    ? backendQuestion.textChoices.filter((choice) => typeof choice === 'string' && choice.trim().length > 0)
    : [];
  const isRocketQuestion =
    textChoices.length > 0 &&
    (backendQuestion?.gameModeType === 'rocket' ||
      backendQuestion?.source === 'rocket' ||
      backendQuestion?.source === 'rocket-practice');

  const operation =
    typeof backendQuestion?.operation === 'string' ? backendQuestion.operation : 'add';

  // Fraction answers are stored as thousandths for integer-safe API scoring.
  // Keep that implementation detail out of every learner-facing game-mode UI,
  // including older in-progress questions created before answer labels existed.
  const withoutFractionLeadingZero = (displayValue) =>
    String(displayValue ?? '').replace(/(^|[^\d])0\.(\d+)/g, '$1.$2');
  const formatFractionAnswer = (scaledAnswer) => {
    const value = Number(scaledAnswer);
    if (!Number.isFinite(value)) return String(scaledAnswer ?? '');
    if (value === 333) return '.33';
    return withoutFractionLeadingZero(value / 1000);
  };
  const displayedTextChoices =
    operation === 'frac'
      ? textChoices.map((choice) => choice.replace(/\s*=\s*\?\s*$/, ''))
      : textChoices;

  const computeByOperation = (left, right, op) => {
    if (!Number.isFinite(left) || !Number.isFinite(right)) return undefined;
    if (op === 'sub') return left - right;
    if (op === 'mul') return left * right;
    if (op === 'div') return right === 0 ? undefined : left / right;
    return left + right;
  };

  const symbolByOperation = (op) => {
    if (op === 'sub') return '-';
    if (op === 'mul') return 'x';
    if (op === 'div') return '/';
    return '+';
  };

  // 1) Build display string
  const a =
    backendQuestion?.params?.a ??
    backendQuestion?.a ??
    (Array.isArray(backendQuestion?.operands) ? backendQuestion.operands[0] : undefined);

  const b =
    backendQuestion?.params?.b ??
    backendQuestion?.b ??
    (Array.isArray(backendQuestion?.operands) ? backendQuestion.operands[1] : undefined);

  let questionString = backendQuestion.question;
  if (!questionString && Number.isFinite(a) && Number.isFinite(b)) {
    questionString = `${a} ${symbolByOperation(operation)} ${b}`;
  }

  // Give fraction questions an explicit instruction. Rebuild the wording from
  // params when possible so saved/in-progress questions created by older app
  // versions are upgraded on display as well.
  if (operation === 'frac' && typeof questionString === 'string') {
    const removeInstruction = (value) =>
      String(value ?? '')
        .replace(/^\s*convert\s+/i, '')
        .replace(/\s+to\s+(?:a\s+)?(?:decimal|fraction)\s*$/i, '')
        .replace(/\s*=\s*\?\s*$/, '')
        .trim();

    if (isRocketQuestion && Number.isFinite(a) && Number.isFinite(b)) {
      questionString = `Convert ${formatFractionAnswer(Math.round((a * 1000) / b))} to fraction`;
    } else if (isRocketQuestion) {
      questionString = `Convert ${withoutFractionLeadingZero(removeInstruction(questionString))} to fraction`;
    } else if (Number.isFinite(a) && Number.isFinite(b)) {
      questionString = `Convert ${a}/${b} to decimal`;
    } else {
      questionString = `Convert ${removeInstruction(questionString)} to decimal`;
    }
    questionString = withoutFractionLeadingZero(questionString);
  }

  // 2) Correct answer
  const computed = computeByOperation(a, b, operation);
  const rawCorrect =
    typeof backendQuestion.correctAnswer === 'number'
      ? backendQuestion.correctAnswer
      : computed;
  const correct = rawCorrect;

  // 3) Choices
  let answers = [];
  if (isRocketQuestion) {
    answers = displayedTextChoices.map((_, idx) => idx);
  } else {
    const choicesProvided = Array.isArray(backendQuestion.choices);
    answers = choicesProvided
      ? backendQuestion.choices.filter((n) => typeof n === 'number')
      : [];

    // Only auto-generate if the backend didn't send choices at all.
    const needToBuild = !choicesProvided;
    if (needToBuild && Number.isFinite(correct)) {
      const set = new Set(answers);
      set.add(correct);

      // simple pool around the correct answer + some small numbers
      const candidates = [
        correct - 1,
        correct + 1,
        correct + 2,
        correct - 2,
        0,
        1,
        2,
        3,
        4,
        5,
        a ?? 0,
        b ?? 0,
      ];

      for (const c of candidates) {
        if (set.size >= 4) break;
        if (Number.isFinite(c) && c >= 0) set.add(c);
      }

      // if still not 4, jitter around the correct until we reach 4 unique options
      while (set.size < 4) {
        const jitter = Math.floor(Math.random() * 9) - 4; // [-4..4]
        const c = Math.max(0, correct + jitter);
        set.add(c);
      }

      answers = Array.from(set).slice(0, 4);
    }
  }

  // 4) Shuffle non-rocket choices
  if (!isRocketQuestion) {
    for (let i = answers.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [answers[i], answers[j]] = [answers[j], answers[i]];
    }
  }

  const fractionAnswerScale =
    Number.isFinite(backendQuestion.answerScale)
      ? backendQuestion.answerScale
      : operation === 'frac'
        ? 1000
        : null;
  const fractionAnswerLabels =
    operation === 'frac'
      ? Object.fromEntries(
          Object.entries(
            backendQuestion.answerLabels ||
              Object.fromEntries(answers.map((answer) => [answer, formatFractionAnswer(answer)]))
          ).map(([answer, label]) => [answer, withoutFractionLeadingZero(label)])
        )
      : null;

  return {
    id: backendQuestion._id || backendQuestion.id,
    question: questionString || String(backendQuestion.question || ''),
    operation,
    correctAnswer: correct,
    answers,
    answerLabels: isRocketQuestion ? displayedTextChoices : fractionAnswerLabels,
    answerScale: fractionAnswerScale,
    statements: Array.isArray(backendQuestion.statements) ? backendQuestion.statements : null,
    isRocketQuestion,
    isFractionQuestion: operation === 'frac',
  };
}

/**
 * MOCK FUNCTION: Simulates fetching detailed question stats (encounters, correct, wrong) for a specific user.
 * REPLACE THIS MOCK with the actual callApi when the backend is ready.
 * @param {string} adminPin The admin's PIN for authorization.
 * @param {string} userPin The PIN of the student whose stats are requested.
 */
export const getUserQuestionStats = async (adminPin, userPin) => {
  // Simulate network delay
  await new Promise(resolve => setTimeout(resolve, 500)); 
  
  // MOCK DATA STRUCTURE
  const mockStats = [
    { question: '2 + 3', encountered: 50, correct: 45, wrong: 5 },
    { question: '7 + 8', encountered: 35, correct: 20, wrong: 15 },
    { question: '10 + 1', encountered: 25, correct: 25, wrong: 0 },
    { question: '4 + 6', encountered: 20, correct: 18, wrong: 2 },
    { question: '12 + 5', encountered: 15, correct: 10, wrong: 5 },
    { question: '6 + 6', encountered: 10, correct: 5, wrong: 5 },
  ];
  
  // In a real scenario, you'd have:
  // return callApi(`/admin/user-question-stats/${userPin}`, 'GET', null, adminPin);

  // For now, return the mock data.
  return mockStats;
};

export const getAdminStats = async (
  adminPin,
  limit = 10,
  offset = 0,
  sort = 'grandTotalCorrect:desc'
) => {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (adminPin) {
    headers['x-pin'] = adminPin;
  }

  const params = new URLSearchParams();
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  if (sort) params.set('sort', String(sort));

  const response = await fetch(`${API_BASE_URL}/admin/today-stats?${params.toString()}`, {
    method: 'GET',
    headers,
  });

  const data = response.status !== 204 ? await response.json() : [];

  if (!response.ok) {
    throw new Error(
      data?.error?.message || data?.error || `API call failed: ${response.status} ${response.statusText}`
    );
  }

  const parseNum = (raw) => {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const parseBool = (raw) => {
    if (typeof raw !== 'string') return null;
    if (raw.toLowerCase() === 'true') return true;
    if (raw.toLowerCase() === 'false') return false;
    return null;
  };

  return {
    data: Array.isArray(data) ? data : [],
    pagination: {
      totalCount: parseNum(response.headers.get('X-Total-Count')),
      offset: parseNum(response.headers.get('X-Offset')),
      limit: parseNum(response.headers.get('X-Limit')),
      hasMore: parseBool(response.headers.get('X-Has-More')),
    },
  };
};

const getFilenameFromContentDisposition = (contentDisposition) => {
  if (!contentDisposition) return "";

  const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/"/g, ""));
    } catch {
      return utf8Match[1].replace(/"/g, "");
    }
  }

  const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
  return filenameMatch?.[1] ? filenameMatch[1].trim() : "";
};

export const exportUserAttemptsCsv = async (adminPin, userId, question = "") => {
  const safeUserId = String(userId ?? "").trim();
  if (!safeUserId) {
    throw new Error("Missing student identifier for export.");
  }

  const headers = {};
  if (adminPin) {
    headers["x-pin"] = adminPin;
  }

  const safeQuestion = String(question ?? "").trim();
  const query = safeQuestion ? `question=${encodeURIComponent(safeQuestion)}` : "";
  const response = await fetch(
    `${API_BASE_URL}/admin/users/${encodeURIComponent(safeUserId)}/attempts/export${query ? `?${query}` : ""}`,
    {
      method: "GET",
      headers,
    }
  );

  if (!response.ok) {
    const rawText = await response.text();
    let data = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
    }

    throw new Error(
      data?.error?.message ||
        data?.error ||
        rawText ||
        `Export failed: ${response.status} ${response.statusText}`
    );
  }

  const blob = await response.blob();
  const filename =
    getFilenameFromContentDisposition(response.headers.get("Content-Disposition")) ||
    `attempt_history_${safeUserId}${safeQuestion ? `_${safeQuestion.replace(/[^a-z0-9]+/gi, "_")}` : ""}.csv`;

  return { blob, filename };
};

export const exportUserLatestAttemptsPerQuestionCsv = async (
  adminPin,
  userId,
  limitPerQuestion = 30
) => {
  const safeUserId = String(userId ?? "").trim();
  if (!safeUserId) {
    throw new Error("Missing student identifier for export.");
  }

  const headers = {};
  if (adminPin) {
    headers["x-pin"] = adminPin;
  }

  const safeLimit = Number.isFinite(Number(limitPerQuestion))
    ? Math.max(1, Math.floor(Number(limitPerQuestion)))
    : 30;
  const query = `limitPerQuestion=${encodeURIComponent(String(safeLimit))}`;
  const response = await fetch(
    `${API_BASE_URL}/admin/users/${encodeURIComponent(safeUserId)}/attempts/export?${query}`,
    {
      method: "GET",
      headers,
    }
  );

  if (!response.ok) {
    const rawText = await response.text();
    let data = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
    }

    throw new Error(
      data?.error?.message ||
        data?.error ||
        rawText ||
        `Export failed: ${response.status} ${response.statusText}`
    );
  }

  const blob = await response.blob();
  const filename =
    getFilenameFromContentDisposition(response.headers.get("Content-Disposition")) ||
    `student_${safeUserId}_latest_${safeLimit}_attempts_per_question.csv`;

  return { blob, filename };
};


// Analytics API (NEW)

export const analyticsGetSummary = async (pin) => {
  // GET /api/analytics/summary (x-pin required)
  return callApi(`/analytics/summary`, "GET", null, pin);
};

export const analyticsGetFacts = async (
  pin,
  { level = "all", operation = "all", limit = 50, offset = 0 } = {}
) => {
  // GET /api/analytics/facts?level=1&operation=add&limit=50&offset=0
  const params = new URLSearchParams();
  if (level !== "all" && level !== "" && level != null) params.set("level", String(level));
  if (operation !== "all" && operation !== "" && operation != null) params.set("operation", String(operation));
  params.set("limit", String(limit));
  params.set("offset", String(offset));

  return callApi(`/analytics/facts?${params.toString()}`, "GET", null, pin);
};

export const analyticsGetFactDetail = async (
  pin,
  { operation, a, b, limit = 20 } = {}
) => {
  // GET /api/analytics/facts/{operation}/{a}/{b}?limit=20
  if (!operation || a == null || b == null) {
    throw new Error("Missing fact identifiers (operation, a, b)");
  }
  const params = new URLSearchParams();
  params.set("limit", String(limit));

  return callApi(
    `/analytics/facts/${encodeURIComponent(operation)}/${encodeURIComponent(a)}/${encodeURIComponent(b)}?${params.toString()}`,
    "GET",
    null,
    pin
  );
};

export const analyticsGetStruggling = async (
  pin,
  { level = "all", limit = 10 } = {}
) => {
  // GET /api/analytics/struggling?level=1&limit=10
  const params = new URLSearchParams();
  if (level !== "all" && level !== "" && level != null) params.set("level", String(level));
  params.set("limit", String(limit));

  return callApi(`/analytics/struggling?${params.toString()}`, "GET", null, pin);
};

// ---- Admin Config API ----
export const getAppConfig = async (adminPin) => {
  return callApi('/config', 'GET', null, adminPin);
};

export const getModuleAppConfig = async (adminPin, operation) => {
  return callApi(`/config/module/${encodeURIComponent(operation)}`, 'GET', null, adminPin);
};

export const restoreUserProgress = async (adminPin, payload) => {
  return callApi('/admin/restore-user', 'POST', payload, adminPin);
};

export const adminCreateUser = async (adminPin, payload) => {
  return callApi('/admin/users', 'POST', payload, adminPin);
};

export const updateAppConfig = async (adminPin, payload) => {
  return callApi('/config', 'PUT', payload, adminPin);
};

export const updateModuleAppConfig = async (adminPin, operation, payload) => {
  return callApi(`/config/module/${encodeURIComponent(operation)}`, 'PUT', payload, adminPin);
};

export const resetAppConfig = async (adminPin) => {
  return callApi('/config/reset', 'POST', {}, adminPin);
};

export const resetModuleAppConfig = async (adminPin, operation) => {
  return callApi(`/config/module/${encodeURIComponent(operation)}/reset`, 'POST', {}, adminPin);
};

export const reloadAppConfig = async (adminPin) => {
  return callApi('/config/reload', 'POST', {}, adminPin);
};

export const updateBlackBeltTimer = async (adminPin, degree, payload) => {
  return callApi(`/config/black-belt/${degree}`, 'PUT', payload, adminPin);
};

export const updateAdminPin = async (adminPin, currentPin, newPin) => {
  return callApi('/config/admin-pin', 'PUT', { currentPin, newPin }, adminPin);
};

export const adminUpdateStudentProfile = (adminPin, userId, profile) =>
  callApi(`/admin/users/${encodeURIComponent(userId)}/profile`, 'PUT', profile, adminPin);

export const assessmentReportDetail = (pin, id) =>
  callApi(`/admin/assessments/${encodeURIComponent(id)}`, 'GET', null, pin);

export const errorLogs = (pin, filters) => callApi(`/error-logs?${new URLSearchParams(filters)}`, 'GET', null, pin);
export const resolveErrorLog = (pin, id, resolved) => callApi(`/error-logs/${encodeURIComponent(id)}`, 'PUT', { resolved }, pin);
