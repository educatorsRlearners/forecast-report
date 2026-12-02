// The services layer. EVERY backend call the UI makes goes through this module —
// nothing else in the app talks to a data source, and no scoring runs in the view.
//
// createApi({ source, store, latency, failRate }) returns an object shaped like
// the FastAPI service in the spec:
//
//   listClasses()                             GET /classes
//   getBootstrap(classId)                     GET /classes/{id}/weeks + /criteria + /settings
//   getCommitments({...})                     GET /me/commitments
//   getDigest()                               GET /instructor/digest
//   saveSettings(classId, patch)              PUT /classes/{id}/settings
//   refresh() / getStatus()                   cache controls + "last updated"
//
// Swapping `source` for a SheetsAdapter, or `store` for SqliteStore, changes
// nothing above this line.

import { scoreStudent, normaliseWeights, resolveHours, ZERO_HOURS } from './scoring.js';
import { evaluateSignals, diffState } from './risk.js';

const CACHE_TTL_MS = 60000;
const REFRESH_COOLDOWN_MS = 10000;
const LEVEL_ORDER = ['Not flagged', 'Watch', 'At risk', 'High risk'];
const COMPLETE_WEEK_SHARE = 0.8;   // a week is "complete" once it has this share of the busiest week's entries
const DEFAULT_INSTRUCTOR_ID = 'i1';
const HELP_TEXT = 'Office hours are Tuesdays 2–4pm, and the advising team can be reached at advising@example.edu.';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);

const defaultWeightsOf = (criteria) => Object.fromEntries(criteria.map((c) => [c.key, c.default_weight]));
const allKeysUnlessGiven = (criteriaKeys, criteria) =>
  (criteriaKeys && criteriaKeys.length ? criteriaKeys : criteria.map((c) => c.key));

/** The baseline that applies to a student, and their weekly updates. */
const baselineOf = (snap, student) =>
  snap.baselines.find((b) => b.student_id === student.id && b.status !== 'superseded') || null;
const updatesOf = (snap, student) => snap.weeklyUpdates.filter((u) => u.student_id === student.id);

function requireOwnStudent(caller, studentId, message) {
  if (caller.role === 'student' && caller.studentId !== studentId) throw new ApiError(message, 403);
}

export function createApi({ source, store, latency = 'realistic', failRate = 0, now = () => Date.now() } = {}) {
  if (!source) throw new Error('createApi requires a DataSource');
  if (!store) throw new Error('createApi requires an AppStore');

  const caches = new Map();   // classId → snapshot
  let lastRefreshAt = 0;
  let forcedError = null;

  const delay = async (min, max) => {
    if (latency === 'none') return;
    await sleep(min + Math.random() * (max - min));
  };

  const maybeFail = () => {
    if (forcedError) throw new ApiError(forcedError, 503);
    if (failRate > 0 && Math.random() < failRate) throw new ApiError('The data source did not respond.', 503);
  };

  async function load(classId, force = false) {
    const cached = caches.get(classId);
    if (!force && cached && now() - cached.at < CACHE_TTL_MS) return cached;
    let fresh;
    try {
      maybeFail();
      const [students, criteria, weeks, entries, baselines, weeklyUpdates, settings] = await Promise.all([
        source.listStudents(classId),
        source.listCriteria(classId),
        source.listWeeks('t1'),
        source.getEntries({ classId }),
        store.listBaselines(classId),
        store.listWeeklyUpdates(classId),
        store.getLeagueSettings(classId),
      ]);
      fresh = { at: now(), stale: false, classId, students, criteria, weeks, entries, baselines, weeklyUpdates, settings };
    } catch (err) {
      // Reliability rule: serve the last good snapshot rather than a blank screen.
      if (cached) {
        const staleSnap = { ...cached, stale: true };
        caches.set(classId, staleSnap);
        return staleSnap;
      }
      throw err;
    }
    const snap = { ...fresh, issues: dataCheck(fresh) };
    caches.set(classId, snap);
    return snap;
  }

  /** Validate the read instead of failing the whole table. */
  function dataCheck({ students, entries }) {
    const ids = new Set(students.map((s) => s.id));
    const issues = [];
    for (const e of entries) {
      if (!ids.has(e.student_id)) issues.push({ level: 'error', where: e.id, message: `Unknown student ID "${e.student_id}"` });
      else if (typeof e.earned !== 'number' || Number.isNaN(e.earned)) issues.push({ level: 'error', where: e.id, message: `Non-numeric score for ${e.student_id}` });
      else if (e.possible != null && e.earned > e.possible) issues.push({ level: 'warning', where: e.id, message: `${e.student_id}: ${e.earned} earned of ${e.possible} possible` });
    }
    return issues;
  }

  /**
   * The table opens on the most recent *completed* week: the last recorded
   * week whose entry count is close to a full week's worth. The week in
   * progress is usually part-recorded, so it is not the landing week.
   */
  function latestCompleteWeek(snap) {
    const counts = new Map();
    for (const e of snap.entries) counts.set(e.week_id, (counts.get(e.week_id) || 0) + 1);
    if (!counts.size) return snap.weeks[0]?.id ?? null;
    const max = Math.max(...counts.values());
    const complete = snap.weeks.filter((w) => (counts.get(w.id) || 0) >= max * COMPLETE_WEEK_SHARE);
    const any = snap.weeks.filter((w) => counts.has(w.id));
    return (complete[complete.length - 1] || any[any.length - 1]).id;
  }

  /* ------------------------------------------------------------ risk */

  /** Weekly shape the risk engine needs: raw score, entry presence, totals by criterion. */
  function riskWeekly(snap, student, upToWeekNumber) {
    const criteria = snap.criteria;
    const w100 = normaliseWeights(snap.settings.weights || defaultWeightsOf(criteria));
    return snap.weeks
      .filter((w) => w.week_number >= (student.joined_week || 1) && w.week_number <= upToWeekNumber)
      .map((w) => {
        const entries = snap.entries.filter((e) => e.week_id === w.id && e.student_id === student.id);
        const byKey = {};
        for (const e of entries) {
          const slot = byKey[e.criterion_key] || (byKey[e.criterion_key] = { earned: 0, possible: 0 });
          slot.earned += e.earned;
          slot.possible += e.possible;
        }
        const result = entries.length ? scoreStudent({ entries, criteria, weights: w100 }) : null;
        return { week_number: w.week_number, raw: result ? result.score : null, hasEntries: entries.length > 0, byKey };
      });
  }

  function hoursAt(snap, student, weekNumber) {
    const { hours } = resolveHours({ baseline: baselineOf(snap, student), weeklyUpdates: updatesOf(snap, student), weekNumber });
    return hours.work + hours.childcare + hours.eldercare;
  }

  function evaluationWeek(snap) {
    const id = latestCompleteWeek(snap);
    return (snap.weeks.find((w) => w.id === id) || snap.weeks[0]).week_number;
  }

  function evaluateStudentAt(snap, student, weekNumber, riskSettings) {
    return evaluateSignals({
      weekly: riskWeekly(snap, student, weekNumber),
      hours: hoursAt(snap, student, weekNumber),
      thresholds: riskSettings.thresholds,
      active: riskSettings.active,
    });
  }

  async function evaluateClass(classId, upToWeekNumber) {
    const snap = await load(classId);
    const rs = await store.getRiskSettings(classId);
    const week = upToWeekNumber ?? evaluationWeek(snap);
    return {
      week,
      settings: rs,
      rows: snap.students.map((s) => ({
        student_id: s.id, display_name: s.display_name, week_number: week, ...evaluateStudentAt(snap, s, week, rs),
      })),
    };
  }

  /** One class's digest block: students whose state changed since the prior week, worst first. */
  async function digestGroup(klass, week, instructorId) {
    const current = await evaluateClass(klass.id, week);
    const prior = current.week > 1 ? await evaluateClass(klass.id, current.week - 1) : { rows: [], week: null };
    const priorById = new Map(prior.rows.map((r) => [r.student_id, r]));
    const noteCount = new Map();
    for (const n of await store.listNotes(klass.id, null, instructorId)) {
      noteCount.set(n.student_id, (noteCount.get(n.student_id) || 0) + 1);
    }
    const rows = current.rows
      .map((r) => ({
        student_id: r.student_id,
        display_name: r.display_name,
        level: r.level,
        status: diffState(priorById.get(r.student_id), r),
        priorLevel: priorById.get(r.student_id)?.level ?? null,
        signals: r.signals.filter((s) => s.on).map((s) => s.label),
        notes: noteCount.get(r.student_id) || 0,
      }))
      .filter((r) => r.status !== 'quiet')
      .sort((a, b) => LEVEL_ORDER.indexOf(b.level) - LEVEL_ORDER.indexOf(a.level) || a.display_name.localeCompare(b.display_name));
    return { classId: klass.id, className: klass.name, week: current.week, comparedWith: prior.week, rows };
  }

  return {
    describeSource() {
      return { kind: source.kind, label: source.label, demo: source.kind === 'toy', store: store.label };
    },

    /** GET /classes */
    async listClasses(instructorId = DEFAULT_INSTRUCTOR_ID) {
      await delay(80, 180);
      return source.listClasses(instructorId);
    },

    async getBootstrap(classId = 'c1') {
      await delay(180, 420);
      const snap = await load(classId);
      const classes = await source.listClasses(DEFAULT_INSTRUCTOR_ID);
      const defaults = defaultWeightsOf(snap.criteria);
      return {
        klass: classes.find((c) => c.id === classId) || classes[0],
        classes,
        weeks: snap.weeks,
        criteria: snap.criteria,
        weights: snap.settings.weights || defaults,
        defaultWeights: defaults,
        accounts: source.listAccounts ? await source.listAccounts() : [],
        weeksWithData: [...new Set(snap.entries.map((e) => e.week_id))],
        latestCompleteWeekId: latestCompleteWeek(snap),
        source: this.describeSource(),
        lastUpdated: snap.at,
        issues: snap.issues || [],
      };
    },

    /** GET /me/commitments — own hours and status by week. */
    async getCommitments({ classId = 'c1', studentId, caller = { role: 'instructor' } }) {
      requireOwnStudent(caller, studentId, 'A student may only read their own commitments.');
      await delay(80, 180);
      const snap = await load(classId);
      const { baseline, weeklyUpdates } = await store.getCommitments(classId, studentId);
      return {
        studentId,
        baseline,
        weeklyUpdates,
        byWeek: snap.weeks.map((w) => {
          const { hours, source: src } = resolveHours({ baseline, weeklyUpdates, weekNumber: w.week_number });
          return { week_number: w.week_number, hours, source: src };
        }),
      };
    },

    /**
     * GET /instructor/digest — across every class the instructor teaches.
     * Each class is evaluated at `week` (or its own latest complete week)
     * and compared against week `week - 1`, so "newly flagged" is always
     * measured against the prior week rather than a stored last-visit snapshot.
     */
    async getDigest({ week, caller = { role: 'instructor' } } = {}) {
      await delay(200, 480);
      const instructorId = caller.instructorId || DEFAULT_INSTRUCTOR_ID;
      const classes = await source.listClasses(instructorId);
      const groups = [];
      for (const k of classes) groups.push(await digestGroup(k, week, instructorId));
      return { instructorId, groups, computedAt: new Date(now()).toISOString() };
    },

    /** GET /classes/{id}/students/{sid}/risk — instructor, or the student for their own. */
    async getRiskRecord({ classId = 'c1', studentId, caller = { role: 'instructor' } }) {
      requireOwnStudent(caller, studentId, 'A student may only open their own standing.');
      await delay(140, 340);
      const snap = await load(classId);
      const student = snap.students.find((s) => s.id === studentId);
      if (!student) throw new ApiError('No such student in this class.', 404);
      const rs = await store.getRiskSettings(classId);
      const week = evaluationWeek(snap);
      const current = evaluateStudentAt(snap, student, week, rs);

      // Level over the semester, so the instructor can see the direction of travel.
      const history = [];
      for (let w = Math.max(student.joined_week || 1, 2); w <= week; w++) {
        const ev = evaluateStudentAt(snap, student, w, rs);
        history.push({ week_number: w, level: ev.level, count: ev.signals_on.length });
      }

      return {
        classId,
        className: (await source.listClasses(DEFAULT_INSTRUCTOR_ID)).find((c) => c.id === classId)?.name ?? classId,
        student_id: studentId,
        display_name: student.display_name,
        week,
        level: current.level,
        oneAway: current.oneAway,
        signals: current.signals,
        metrics: current.metrics,
        thresholds: rs.thresholds,
        history,
        // Notes are instructor-private and never travel to a student.
        notes: caller.role === 'instructor' ? await store.listNotes(classId, studentId, caller.instructorId || DEFAULT_INSTRUCTOR_ID) : [],
      };
    },

    /** POST /classes/{id}/students/{sid}/notes */
    async addNote({ classId = 'c1', studentId, body, caller = { role: 'instructor' } }) {
      if (caller.role !== 'instructor') throw new ApiError('Only an instructor can log outreach.', 403);
      if (!body || !body.trim()) throw new ApiError('A note needs some text.', 400);
      await delay(120, 260);
      return store.addNote({ classId, studentId, instructorId: caller.instructorId || DEFAULT_INSTRUCTOR_ID, body: body.trim() });
    },

    /** GET /classes/{id}/risk-settings */
    async getRiskSettings(classId = 'c1') {
      await delay(60, 140);
      return store.getRiskSettings(classId);
    },

    /**
     * PUT /classes/{id}/risk-settings — recomputes going forward. History is
     * not rewritten: the stored snapshot keeps the levels in effect at the time.
     */
    async saveRiskSettings(classId, patch) {
      await delay(140, 300);
      return store.saveRiskSettings(classId, patch);
    },

    /** GET /me/standing — the student's own level and signals, nothing else. */
    async getMyStanding({ classId = 'c1', studentId, caller = { role: 'student' } }) {
      requireOwnStudent(caller, studentId, 'A student may only read their own standing.');
      const record = await this.getRiskRecord({ classId, studentId, caller: { role: 'student', studentId } });
      return {
        student_id: record.student_id,
        display_name: record.display_name,
        week: record.week,
        level: record.level,
        signals: record.signals.filter((s) => s.on),
        metrics: record.metrics,
        help: HELP_TEXT,
      };
    },

    /** PUT /classes/{id}/settings — criterion weights. */
    async saveSettings(classId, patch) {
      await delay(150, 300);
      const next = { ...patch };
      if (next.weights) next.weights = normaliseWeights(next.weights);
      const saved = await store.saveLeagueSettings(classId, next);
      const cached = caches.get(classId);
      if (cached) caches.set(classId, { ...cached, settings: saved });
      return saved;
    },

    async refresh(classId = 'c1') {
      const since = now() - lastRefreshAt;
      if (since < REFRESH_COOLDOWN_MS) {
        throw new ApiError(`Please wait ${Math.ceil((REFRESH_COOLDOWN_MS - since) / 1000)}s before refreshing again.`, 429);
      }
      lastRefreshAt = now();
      await delay(300, 700);
      const snap = await load(classId, true);
      return { lastUpdated: snap.at, issues: snap.issues || [], stale: !!snap.stale };
    },

    getStatus(classId = 'c1') {
      const c = caches.get(classId);
      return { lastUpdated: c?.at ?? null, stale: !!c?.stale, issues: c?.issues || [], source: this.describeSource() };
    },

    // Test / demo hooks — not part of the HTTP surface.
    __forceError(message) { forcedError = message; },
    __clearError() { forcedError = null; },
    __round1: round1,
    __ZERO_HOURS: ZERO_HOURS,
  };
}
