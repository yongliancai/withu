// WithU 兒童 SEL v3 — 學生端 API 路由（/api/sel/*，對齊 contract-draft.md §5.2）

import express from 'express';
import {
  STUDENT_COOKIE_NAME,
  clearAuthCookie,
  setAuthCookie,
} from './sel-auth.js';
import { extractClientIp } from './sel-security.js';

export function createSelStudentRouter({ config, db, auth, engine, logger }) {
  const router = express.Router();

  // 1. POST /api/sel/auth/login
  router.post('/auth/login', (req, res, next) => {
    const startMs = Date.now();
    try {
      const clientIp = extractClientIp(req);
      const { classCode, loginCode } = req.body || {};
      const result = auth.loginStudent({ classCode, loginCode, clientIp });

      setAuthCookie(
        res,
        STUDENT_COOKIE_NAME,
        result.token,
        config.limits.STUDENT_COOKIE_TTL_MS,
        config.isHttps
      );

      logger?.info({
        source: 'student',
        httpStatus: 200,
        routePattern: '/api/sel/auth/login',
        latencyMs: Date.now() - startMs,
      });

      return res.status(200).json({
        student: {
          studyCode: result.student.studyCode,
          classId: result.cls.id,
          className: result.cls.name,
        },
        classroomOpen: true,
      });
    } catch (err) {
      return next(err);
    }
  });

  // 2. POST /api/sel/auth/logout
  router.post('/auth/logout', auth.requireStudentAuth, (req, res, next) => {
    try {
      engine.handleStudentLogout(req.student.id);
      db.revokeStudentAuthSession(req.studentTokenHash);
      clearAuthCookie(res, STUDENT_COOKIE_NAME, config.isHttps);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // 3. GET /api/sel/me
  router.get('/me', auth.requireStudentAuth, (req, res, next) => {
    try {
      const data = engine.getStudentMe(req.student, req.studentClass);
      return res.status(200).json(data);
    } catch (err) {
      return next(err);
    }
  });

  // 4. POST /api/sel/sessions
  router.post('/sessions', auth.requireStudentAuth, (req, res, next) => {
    const startMs = Date.now();
    try {
      const session = engine.createSession({
        student: req.student,
        rawClass: req.studentClass,
        body: req.body,
      });
      logger?.info({
        source: 'student',
        httpStatus: 201,
        routePattern: '/api/sel/sessions',
        unit: session.unit,
        stepId: session.currentStep,
        latencyMs: Date.now() - startMs,
      });
      return res.status(201).json({ session });
    } catch (err) {
      return next(err);
    }
  });

  // 5. GET /api/sel/sessions/:sessionId
  router.get('/sessions/:sessionId', auth.requireStudentAuth, (req, res, next) => {
    try {
      const session = engine.getSession({
        student: req.student,
        rawClass: req.studentClass,
        sessionId: req.params.sessionId,
      });
      return res.status(200).json({ session });
    } catch (err) {
      return next(err);
    }
  });

  // 換角：PATCH /api/sel/sessions/:sessionId/character
  router.patch('/sessions/:sessionId/character', auth.requireStudentAuth, (req, res, next) => {
    try {
      const session = engine.switchCharacter({
        student: req.student,
        rawClass: req.studentClass,
        sessionId: req.params.sessionId,
        body: req.body,
      });
      return res.status(200).json({ session });
    } catch (err) {
      return next(err);
    }
  });

  // 6. POST /api/sel/sessions/:sessionId/step
  router.post('/sessions/:sessionId/step', auth.requireStudentAuth, async (req, res, next) => {
    const startMs = Date.now();
    try {
      const idempotencyKey = req.headers['idempotency-key'];
      const result = await engine.submitStep({
        student: req.student,
        rawClass: req.studentClass,
        sessionId: req.params.sessionId,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : '',
        body: req.body,
      });
      logger?.info({
        source: 'student',
        httpStatus: 200,
        routePattern: '/api/sel/sessions/:sessionId/step',
        unit: result.session?.unit,
        stepId: result.session?.currentStep,
        latencyMs: Date.now() - startMs,
      });
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  // 7. POST /api/sel/sessions/:sessionId/crisis-confirm（介面預留與 M2 銜接）
  router.post(
    '/sessions/:sessionId/crisis-confirm',
    auth.requireStudentAuth,
    async (req, res, next) => {
      try {
        const idempotencyKey = req.headers['idempotency-key'];
        const result = await engine.submitCrisisConfirm({
          student: req.student,
          rawClass: req.studentClass,
          sessionId: req.params.sessionId,
          idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : '',
          body: req.body,
        });
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  // 8. POST /api/sel/sessions/:sessionId/complete（冪等與終態優先）
  router.post('/sessions/:sessionId/complete', auth.requireStudentAuth, (req, res, next) => {
    try {
      const session = engine.completeSession({
        student: req.student,
        rawClass: req.studentClass,
        sessionId: req.params.sessionId,
        body: req.body,
      });
      return res.status(200).json({ session });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
