import axios from 'axios';
import { getAnalyticsSessionStart, trackEvent } from './analytics';

// Relative URL works both in development (CRA proxies /api to the backend, see
// "proxy" in package.json) and in production (Express serves the built app).
// Set REACT_APP_API_URL to point at a backend on another domain.
const API_BASE = process.env.REACT_APP_API_URL || '/api';

// ---------------------------------------------------------------------------
// Analytics helpers. Only IDs and numeric metrics are ever sent; request and
// response bodies (which can contain code, answers or personal data) are never
// forwarded as event properties.
// ---------------------------------------------------------------------------
let firstCodeRunTracked = false;

const requestData = (config) => {
  try {
    const data = config?.data;
    if (!data) return {};
    if (typeof data === 'string') return JSON.parse(data);
    if (typeof data === 'object') return data;
  } catch {
    // A malformed request body is irrelevant to analytics.
  }
  return {};
};

const isSafeId = (value) => (
  (typeof value === 'number' && Number.isFinite(value))
  || (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value))
);

const firstId = (source, keys) => {
  if (!source || typeof source !== 'object') return undefined;
  for (const key of keys) {
    if (isSafeId(source[key])) return source[key];
  }
  return undefined;
};

const idFromPath = (url, pattern) => {
  const match = String(url || '').match(pattern);
  return match ? match[1] : undefined;
};

const compact = (props) => Object.keys(props).reduce((acc, key) => {
  if (props[key] !== undefined && props[key] !== null) acc[key] = props[key];
  return acc;
}, {});

function trackApiAnalytics(response) {
  const status = response?.status;
  if (typeof status !== 'number' || status < 200 || status >= 300) return;

  const config = response?.config || {};
  const url = String(config.url || '');
  const method = String(config.method || 'get').toUpperCase();
  const data = response?.data;

  if (method === 'POST' && /\/run-code(?:\?|$)/.test(url)) {
    if (!firstCodeRunTracked) {
      firstCodeRunTracked = true;
      const elapsed = Date.now() - getAnalyticsSessionStart();
      trackEvent('first_code_run_success', { ttfs_ms: Math.max(0, Math.round(elapsed)) });
    }
    return;
  }

  if (method === 'POST' && /\/progress(?:\?|$)/.test(url)) {
    const body = requestData(config);
    if (data?.success === true && body.completed) {
      trackEvent('lesson_completed', compact({
        lessonId: firstId(body, ['lesson_id', 'lessonId']) ?? firstId(data, ['lessonId', 'lesson_id']),
        moduleId: firstId(body, ['module_id', 'moduleId']) ?? firstId(data, ['moduleId', 'module_id']),
      }));
    }
    return;
  }

  if (method === 'POST' && /\/lessons\/[^/?]+\/check(?:\?|$)/.test(url) && data?.passed === true) {
    trackEvent('lesson_completed', compact({
      lessonId: idFromPath(url, /\/lessons\/([^/?]+)\/check/),
    }));
    return;
  }

  if (method === 'POST' && /\/quiz\/submit(?:\?|$)/.test(url) && data?.passed === true) {
    trackEvent('quiz_passed', compact({
      moduleId: firstId(requestData(config), ['moduleId', 'module_id']) ?? firstId(data, ['moduleId', 'module_id']),
      attemptNumber: data.attemptNumber,
    }));
    return;
  }

  if (method === 'POST' && /\/ai\/activities\/[^/?]+\/submit(?:\?|$)/.test(url)) {
    trackEvent('coach_activity_completed', compact({
      activityId: idFromPath(url, /\/ai\/activities\/([^/?]+)\/submit/),
    }));
    return;
  }

  if (method === 'POST' && /\/social\/friends\/(?:request|accept\/[^/?]+)(?:\?|$)/.test(url)) {
    if (data?.status === 'accepted' || /\/accept\//.test(url)) {
      trackEvent('friend_added', compact({
        requestId: firstId(data, ['requestId', 'request_id']) ?? idFromPath(url, /\/accept\/([^/?]+)/),
      }));
    }
    return;
  }

  if (method === 'POST' && /\/social\/projects(?:\?|$)/.test(url)) {
    trackEvent('project_shared', compact({
      projectId: firstId(data, ['projectId', 'project_id']),
    }));
    return;
  }

  if (method === 'POST' && /\/social\/cheers(?:\?|$)/.test(url)) {
    trackEvent('cheer_sent', {});
  }
}

// Create axios instance
// Auth JWTs live in HttpOnly cookies. `withCredentials` is only meaningful
// when REACT_APP_API_URL points at another origin; same-origin requests send the
// cookie automatically.
const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Handle 431 errors globally
api.interceptors.response.use(
  (response) => {
    try {
      trackApiAnalytics(response);
    } catch {
      // Analytics is best-effort: never alter the API response.
    }
    return response;
  },
  (error) => {
    if (error.response?.status === 431) {
      console.error('431 Error: Request headers too large.');
      window.location.href = '/auth';
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authAPI = {
  login: (email, password) => api.post('/login', { email, password }),
  register: (userData) => api.post('/register', userData),
  parentLogin: (email, password) => api.post('/parent/login', { email, password }),
  parentRegister: (parentData) => api.post('/parent/register', parentData),
  teacherLogin: (email, password) => api.post('/teacher/login', { email, password }),
  teacherRegister: (teacherData) => api.post('/teacher/register', teacherData),
  me: () => api.get('/me'),
  logout: () => api.post('/logout'),
};

// Quiz endpoints used directly by the Quiz page; cookie auth no longer needs
// a header assembled from a localStorage token.
export const quizAPI = {
  completion: (moduleId) => api.get(`/module/completion/${moduleId}`),
  submit: (data) => api.post('/quiz/submit', data),
};

// Curriculum API
export const curriculumAPI = {
  getCurriculum: () => api.get('/curriculum'),
  getLesson: (id) => api.get(`/lesson/${id}`),
};

// Lesson challenge checklist + scoring (a lesson needs 50% to be completed)
export const lessonAPI = {
  getChallenge: (lessonId, locale) => api.get(`/lessons/${lessonId}/challenge`, { params: { locale } }),
  check: (lessonId, code, locale) => api.post(`/lessons/${lessonId}/check`, { code, locale }),
};

// Progress API
export const progressAPI = {
  getProgress: () => api.get('/progress'),
  saveProgress: (data) => api.post('/progress', data),
  getAchievements: () => api.get('/achievements'),
};

// Achievements API
export const achievementsAPI = {
  getAchievements: () => api.get('/achievements'),
};

// Social API - Friends
export const socialAPI = {
  // Search users
  searchUsers: (query) => api.get('/social/search', { params: { query } }),
  
  // Friend requests
  sendFriendRequest: (friendId) => api.post('/social/friends/request', { friendId }),
  getFriendRequests: () => api.get('/social/friends/requests'),
  acceptFriendRequest: (requestId) => api.post(`/social/friends/accept/${requestId}`),
  rejectFriendRequest: (requestId) => api.post(`/social/friends/reject/${requestId}`),
  
  // Friends management
  getFriends: () => api.get('/social/friends'),
  removeFriend: (friendId) => api.delete(`/social/friends/${friendId}`),
  getFriendActivity: (friendId) => api.get(`/social/friends/${friendId}/activity`),
  
  // Leaderboard
  getLeaderboard: (timeframe = 'all', limit = 50) => 
    api.get('/social/leaderboard', { params: { timeframe, limit } }),
  getFriendsLeaderboard: (timeframe = 'all') => api.get('/social/leaderboard/friends', { params: { timeframe } }),
  getUserRank: () => api.get('/social/rank'),

  // Activity feed
  getActivityFeed: (limit = 20) => api.get('/social/feed', { params: { limit } }),

  // Things friends do together
  getSettings: () => api.get('/social/settings'),
  getTeam: () => api.get('/social/team'),
  getProfile: (friendId, locale) => api.get(`/social/friends/${friendId}/profile`, { params: { locale } }),
  cheer: ({ to, sticker, eventId, projectId }) => api.post('/social/cheers', { to, sticker, eventId, projectId }),
  getInbox: (locale) => api.get('/social/inbox', { params: { locale } }),
  markInboxSeen: () => api.post('/social/inbox/seen'),
  getDuels: (locale) => api.get('/social/duels', { params: { locale } }),
  startDuel: ({ to, language, concept }) => api.post('/social/duels', { to, language, concept }),
  getDuel: (id, locale) => api.get(`/social/duels/${id}`, { params: { locale } }),
  answerDuel: (id, answers, locale) => api.post(`/social/duels/${id}/answers`, { answers, locale }),
  declineDuel: (id) => api.post(`/social/duels/${id}/decline`),
  getProjects: () => api.get('/social/projects'),
  getProject: (id) => api.get(`/social/projects/${id}`),
  shareProject: (data) => api.post('/social/projects', data),
  unshareProject: (id) => api.delete(`/social/projects/${id}`),
};

// Coding Arena - real coding duels. Scores, timers and rewards are always
// calculated by the server; the browser only sends code or answer indexes.
export const duelAPI = {
  getModes: () => api.get('/duels/modes'),
  daily: () => api.get('/duels/daily'),
  startDaily: () => api.post('/duels/daily/start'),
  cosmetics: () => api.get('/duels/cosmetics'),
  buyCosmetic: (id) => api.post(`/duels/cosmetics/${id}/buy`),
  equipCosmetic: (id) => api.post(`/duels/cosmetics/${id}/equip`),
  queue: (mode, difficulty) => api.post('/duels/queue', { mode, difficulty }),
  invite: (friendId, mode, difficulty) => api.post('/duels/invites', { friendId, mode, difficulty }),
  startTeam: (teammateId, opponentIds, mode, difficulty) => api.post('/duels/team', { teammateId, opponentIds, mode, difficulty }),
  tournaments: () => api.get('/duels/tournaments'),
  createTournament: (mode, difficulty) => api.post('/duels/tournaments', { mode, difficulty }),
  enterTournament: (id) => api.post(`/duels/tournaments/${id}/enter`),
  tournament: (id) => api.get(`/duels/tournaments/${id}`),
  invites: () => api.get('/duels/invites'),
  acceptInvite: (id) => api.post(`/duels/${id}/accept`),
  declineInvite: (id) => api.post(`/duels/${id}/decline`),
  getMatch: (id) => api.get(`/duels/${id}`),
  getChallenge: (id) => api.get(`/duels/${id}/challenge`),
  replay: (id) => api.get(`/duels/${id}/replay`),
  submit: (id, payload) => api.post(`/duels/${id}/submit`, payload),
  leave: (id) => api.post(`/duels/${id}/leave`),
  heartbeat: (id) => api.post(`/duels/${id}/heartbeat`),
  history: () => api.get('/duels/history'),
  leaderboard: (period = 'all') => api.get('/duels/leaderboard', { params: { period } }),
  profile: () => api.get('/duels/profile'),
};

// Child missions: progress and rewards are computed on the server.
export const missionAPI = {
  list: () => api.get('/missions'),
  claim: (id) => api.post(`/missions/${id}/claim`),
};

// Seasonal leagues are read-only; tiers never change permanent Arena ratings.
export const leagueAPI = {
  current: () => api.get('/leagues/current'),
};

// Community challenges are proposals until a related teacher/parent approves them.
export const communityAPI = {
  submit: (data) => api.post('/community-challenges', data),
  mine: () => api.get('/community-challenges/mine'),
  approved: () => api.get('/community-challenges/approved'),
  moderation: () => api.get('/community-challenges/moderation'),
  decide: (id, decision, note) => api.post(`/community-challenges/moderation/${id}/decision`, { decision, note }),
};

// ---------------------------------------------------------------------------
// Adult learners - a separate cookie so an adult session and a children's
// session can coexist in the same browser.
// ---------------------------------------------------------------------------
const adultHttp = axios.create({ baseURL: API_BASE, withCredentials: true, headers: { 'Content-Type': 'application/json' } });
adultHttp.interceptors.response.use((r) => r, (error) => {
  const url = error.config?.url || '';
  // Expired or invalid login: go back to the adult sign-in page.
  if (error.response?.status === 401 && !/\/adult\/(login|register)$/.test(url)) {
    localStorage.removeItem('adult_token'); // one-time legacy cleanup
    localStorage.removeItem('adult_user');
    if (!window.location.pathname.startsWith('/adult/auth')) window.location.href = '/adult/auth';
  }
  return Promise.reject(error);
});

export const adultAPI = {
  register: (data) => adultHttp.post('/adult/register', data),
  login: (email, password) => adultHttp.post('/adult/login', { email, password }),
  me: () => adultHttp.get('/adult/me'),
  logout: () => adultHttp.post('/adult/logout'),
  overview: () => adultHttp.get('/adult/overview'),
  updateProfile: (data) => adultHttp.put('/adult/profile', data),
  changePassword: (currentPassword, newPassword) => adultHttp.put('/adult/password', { currentPassword, newPassword }),
  curriculum: () => adultHttp.get('/adult/curriculum'),
  lesson: (id) => adultHttp.get(`/adult/lesson/${id}`),
  saveLesson: (id, code) => adultHttp.post(`/adult/lesson/${id}/save`, { code }),
  checkLesson: (id, code) => adultHttp.post(`/adult/lesson/${id}/check`, { code }),
  quiz: (id, answers) => adultHttp.post(`/adult/lesson/${id}/quiz`, { answers }),
  oral: (id, text) => adultHttp.post(`/adult/lesson/${id}/oral`, { text }),
  complete: (id, code) => adultHttp.post(`/adult/lesson/${id}/complete`, { code }),
  activity: (data) => adultHttp.post('/adult/activity', data),
  progress: () => adultHttp.get('/adult/progress'),
  // One certificate per course: every course with its requirements, and issuing one.
  certificates: () => adultHttp.get('/adult/certificates'),
  issueCertificate: (courseId) => adultHttp.post(`/adult/certificates/${courseId}`),
  verifyCertificate: (code) => adultHttp.get(`/certificates/verify/${encodeURIComponent(code)}`),
  // Run code on the server. Every language answers { ok, language, output, error, tables, notes, timeMs }.
  executeCode: (language, code, input = '') => adultHttp.post(`/adult/code/execute/${language}`, { code, input }),
  executeJava: (code, input = '') => adultHttp.post('/adult/code/execute/java', { code, input }),
  executePython: (code, input = '') => adultHttp.post('/adult/code/execute/python', { code, input }),
  executeSQL: (query) => adultHttp.post('/adult/code/execute/sql', { code: query }),
  sqlTables: () => adultHttp.get('/adult/code/sql/tables'),
  codeStatus: () => adultHttp.get('/adult/code/status'),
};

// Adult friends: separate from socialAPI because this must use the adult cookie,
// never the children's session.
export const adultSocialAPI = {
  summary: () => adultHttp.get('/adult/friends/summary'),
  search: (q) => adultHttp.get('/adult/friends/search', { params: { q } }),
  sendRequest: (toUserId, note) => adultHttp.post('/adult/friends/requests', { toUserId, note }),
  getRequests: () => adultHttp.get('/adult/friends/requests'),
  acceptRequest: (id) => adultHttp.post(`/adult/friends/requests/${id}/accept`),
  declineRequest: (id) => adultHttp.post(`/adult/friends/requests/${id}/decline`),
  cancelRequest: (id) => adultHttp.post(`/adult/friends/requests/${id}/cancel`),
  getFriends: () => adultHttp.get('/adult/friends/friends'),
  removeFriend: (friendId) => adultHttp.delete(`/adult/friends/${friendId}`),
  getProfile: (friendId) => adultHttp.get(`/adult/friends/${friendId}`),
  getActivity: (friendId, limit = 30) => adultHttp.get(`/adult/friends/${friendId}/activity`, { params: { limit } }),
  getFeed: (limit = 30) => adultHttp.get('/adult/friends/feed', { params: { limit } }),
  getLeaderboard: (metric = 'lessons', period = 'all') => adultHttp.get('/adult/friends/leaderboard', { params: { metric, period } }),
  getGoals: () => adultHttp.get('/adult/friends/goals'),
  saveGoal: (goal) => adultHttp.put('/adult/friends/goals', goal),
  checkIn: (note) => adultHttp.post('/adult/friends/checkins', { note }),
  getCheers: (limit = 30) => adultHttp.get('/adult/friends/cheers', { params: { limit } }),
  sendCheer: (toUserId, kind, note, eventKey) => adultHttp.post('/adult/friends/cheers', { toUserId, kind, note, eventKey }),
  markCheerRead: (id) => adultHttp.post(`/adult/friends/cheers/${id}/read`),
  getConversations: () => adultHttp.get('/adult/friends/conversations'),
  getMessages: (friendId, params = {}) => adultHttp.get(`/adult/friends/messages/${friendId}`, { params }),
  sendMessage: (toUserId, body) => adultHttp.post('/adult/friends/messages', { toUserId, body }),
  markMessagesRead: (friendId) => adultHttp.post(`/adult/friends/messages/${friendId}/read`),
  deleteMessage: (id) => adultHttp.delete(`/adult/friends/messages/${id}`),
  getNotifications: (limit = 50) => adultHttp.get('/adult/friends/notifications', { params: { limit } }),
  markNotificationsRead: (ids) => adultHttp.post('/adult/friends/notifications/read', { ids }),
  getPrivacy: () => adultHttp.get('/adult/friends/privacy'),
  savePrivacy: (privacy) => adultHttp.put('/adult/friends/privacy', privacy),
  getBlocked: () => adultHttp.get('/adult/friends/blocked'),
  block: (userId, reason) => adultHttp.post('/adult/friends/block', { userId, reason }),
  unblock: (userId) => adultHttp.delete(`/adult/friends/block/${userId}`),
  report: (data) => adultHttp.post('/adult/friends/report', data),
};

// Parents: their child's friends and sharing settings
export const parentSocialAPI = {
  get: (childId) => api.get(`/parent/social/${childId}`),
  update: (childId, settings) => api.put(`/parent/social/${childId}`, settings),
  removeFriend: (childId, friendId) => api.delete(`/parent/social/${childId}/friends/${friendId}`),
  removeProject: (childId, projectId) => api.delete(`/parent/social/${childId}/projects/${projectId}`),
};

// Code execution API
export const codeAPI = {
  runCode: (code, mode) => api.post('/run-code', { code, mode }),
};

// Code history API
export const codeHistoryAPI = {
  saveCode: (data) => api.post('/code-history', data),
  getHistory: (limit, offset) => api.get('/code-history', { params: { limit, offset } }),
  getCode: (id) => api.get(`/code-history/${id}`),
  deleteCode: (id) => api.delete(`/code-history/${id}`),
};

// Parent API
export const parentAPI = {
  getChildren: () => api.get('/parent/children'),
  createChild: (childData) => api.post('/parent/children', childData),
  getChild: (childId) => api.get(`/parent/children/${childId}`),
  updateChild: (childId, updates) => api.put(`/parent/children/${childId}`, updates),
  deleteChild: (childId) => api.delete(`/parent/children/${childId}`),
  getChildProgress: (childId) => api.get(`/parent/children/${childId}/progress`),
  getEnrollmentCode: (childId) => api.get(`/parent/children/${childId}/enrollment-code`),
  setRestrictions: (childId, restrictions) => api.post(`/parent/children/${childId}/restrictions`, restrictions),
  getRestrictions: (childId) => api.get(`/parent/children/${childId}/restrictions`),
  deleteRestrictions: (childId) => api.delete(`/parent/children/${childId}/restrictions`),
  getReport: (childId) => api.get(`/parent/children/${childId}/report`),
  downloadReportCsv: (childId) => api.get(`/parent/children/${childId}/report.csv`, { responseType: 'blob' }),
  linkChild: (code) => api.post('/parent/children/link', { code }),
  unlinkChild: (childId) => api.delete(`/parent/children/${childId}/link`),
  getNotifications: () => api.get('/parent/notifications'),
  markNotificationRead: (id) => api.patch(`/parent/notifications/${id}/read`),
  markAllNotificationsRead: () => api.post('/parent/notifications/read-all'),
  getNotificationPreferences: () => api.get('/parent/notification-preferences'),
  updateNotificationPreferences: (prefs) => api.put('/parent/notification-preferences', prefs),
  getProfile: () => api.get('/parent/profile'),
  updateProfile: (data) => api.put('/parent/profile', data),
  changePassword: (currentPassword, newPassword) => api.put('/parent/password', { currentPassword, newPassword }),
  getDashboard: () => api.get('/parent/dashboard'),
  switchToChild: (childId) => api.post(`/parent/switch-child/${childId}`),
  restore: () => api.post('/parent/restore'),
};

export const childAPI = {
  parentInviteCode: () => api.get('/child/parent-invite-code'),
  restrictions: () => api.get('/child/restrictions'),
};

// Leaderboard API
export const leaderboardAPI = {
  getLeaderboard: () => api.get('/leaderboard'),
};

// Teacher API
export const teacherAPI = {
  getStudents: () => api.get('/teacher/students'),
  getStudent: (studentId) => api.get(`/teacher/students/${studentId}`),
  getStudentProgress: (studentId) => api.get(`/teacher/students/${studentId}/progress`),
  getDashboard: () => api.get('/teacher/dashboard'),
  competitions: () => api.get('/teacher/competitions'),
  createCompetition: (data) => api.post('/teacher/competitions', data),
  competitionStandings: (id) => api.get(`/teacher/competitions/${id}/standings`),
  getSchool: () => api.get('/teacher/school'),
  setSchool: (label) => api.put('/teacher/school', { label }),
  championships: () => api.get('/teacher/championships'),
  createChampionship: (data) => api.post('/teacher/championships', data),
  championshipStandings: (id) => api.get(`/teacher/championships/${id}/standings`),
  resolveStudent: (enrollmentCode) => api.post('/teacher/students/resolve', { enrollmentCode }),
  enrollStudent: (studentId, className, enrollmentCode) =>
    api.post('/teacher/students/enroll', { studentId, className, enrollmentCode }),
  removeStudent: (studentId) => api.delete(`/teacher/students/${studentId}`),
  getStudentReport: (studentId) => api.get(`/teacher/students/${studentId}/report`),
  downloadStudentReportCsv: (studentId) =>
    api.get(`/teacher/students/${studentId}/report.csv`, { responseType: 'blob' }),
  getApprovalRequests: (status = 'pending') => api.get('/teacher/approval-requests', { params: { status } }),
  respondToApproval: (requestId, status, note) =>
    api.post(`/teacher/approval-requests/${requestId}/respond`, { status, note }),
  getNotifications: () => api.get('/teacher/notifications'),
  markNotificationRead: (id) => api.patch(`/teacher/notifications/${id}/read`),
  markAllNotificationsRead: () => api.post('/teacher/notifications/read-all'),
  getProfile: () => api.get('/teacher/profile'),
  updateProfile: (data) => api.put('/teacher/profile', data),
  changePassword: (currentPassword, newPassword) =>
    api.put('/teacher/password', { currentPassword, newPassword }),
};

export const teacherApprovalAPI = {
  getRequests: (status) => teacherAPI.getApprovalRequests(status),
  respond: (requestId, status, note) => teacherAPI.respondToApproval(requestId, status, note),
};

// Lesson Approval API
export const approvalAPI = {
  requestApproval: (lessonId, moduleId) => api.post('/lesson-approval/request', { lessonId, moduleId }),
  checkApproval: (lessonId) => api.get(`/lesson-approval/check/${lessonId}`),
  getParentRequests: () => api.get('/parent/approval-requests'),
  respondToRequest: (requestId, status, note) => api.post(`/parent/approval-requests/${requestId}/respond`, { status, note }),
};

// AI Coach API (adaptive learning engine)
/** The AI Coach endpoints, for whichever login (children or adult) the client carries. */
const makeAiAPI = (api) => ({
  status: () => api.get('/ai/status'),
  catalog: (locale) => api.get('/ai/catalog', { params: { locale } }),
  profile: (language, locale) => api.get('/ai/profile', { params: { language, locale } }),
  savePreferences: (prefs) => api.put('/ai/preferences', prefs),
  journey: (language, locale) => api.get('/ai/journey', { params: { language, locale } }),
  next: ({ language, locale, concept, fresh } = {}) =>
    api.get('/ai/next', { params: { language, locale, concept, fresh: fresh ? 1 : undefined } }),
  hint: (activityId, hintNumber, learnerAnswer) =>
    api.post(`/ai/activities/${activityId}/hint`, { hintNumber, learnerAnswer }),
  submit: (activityId, submission) => api.post(`/ai/activities/${activityId}/submit`, submission),
  explain: (payload) => api.post('/ai/explain', payload),
  reviewCode: (code, language, task, locale) => api.post('/ai/review-code', { code, language, task, locale }),
  tutor: (message, history, context, locale) => api.post('/ai/tutor', { message, history, context, locale }),
  moderate: (text) => api.post('/ai/moderate', { text }),
  learnerInsights: (learnerId, { narrative, locale } = {}) =>
    api.get(`/ai/insights/learner/${learnerId}`, { params: { narrative: narrative ? 1 : undefined, locale } }),
  classInsights: () => api.get('/ai/insights/class'),
});

export const aiAPI = makeAiAPI(api);
// Adult learners use the same Coach through their own (adult) login.
export const adultAiAPI = makeAiAPI(adultHttp);

export default api;
