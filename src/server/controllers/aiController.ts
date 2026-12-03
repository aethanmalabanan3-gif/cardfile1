import crypto from 'node:crypto';
import type { Response } from 'express';
import { env } from '../config/env.ts';
import { executeSql, getDialect, queryOne, queryRows } from '../database/db.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  detectPaymentAnomalies,
  getActiveSemester,
  getFinanceSummary,
  getStudentFinancialOverview,
} from '../services/financeService.ts';
import {
  checkAndConsumeRateLimit,
  generateAssistantResponse,
  getCircuitBreakerState,
  isGeminiConfigured,
  isSupportedModelName,
  type GeminiChatMessage,
} from '../services/geminiService.ts';
import type { UserRole } from '../../types/portal.ts';

const MAX_MESSAGE_LENGTH = 2000;

export async function getAIStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const circuit = await getCircuitBreakerState();
  res.json({
    enabled: env.aiEnabled,
    configured: isGeminiConfigured(),
    model: env.geminiModel,
    fallbackModelConfigured: Boolean(
      env.geminiFallbackModel &&
        env.geminiFallbackModel !== env.geminiModel &&
        isSupportedModelName(env.geminiFallbackModel),
    ),
    circuitOpen: circuit.isOpen,
    circuitRetryAfterSec: circuit.retryAfterSec,
    rateLimitPerMinute: env.aiMaxRequestsPerMinute,
    storageMode: getDialect(),
    demoMode: env.demoMode,
  });
}

async function retrieveKnowledgeBaseExcerpts(queryText: string): Promise<{
  text: string;
  sources: Array<{ title: string; category: string; docDate: string }>;
}> {
  const docs = await queryRows<{
    id: number;
    title: string;
    category: string;
    doc_date: string;
    content: string;
  }>(`SELECT id, title, category, doc_date, content FROM knowledge_documents ORDER BY doc_date DESC LIMIT 30`);

  if (docs.length === 0) {
    return { text: '', sources: [] };
  }

  const terms = queryText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const scored = docs
    .map((doc) => {
      const hay = `${doc.title} ${doc.category} ${doc.content}`.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (hay.includes(term)) score += 1;
      }
      return { doc, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .filter((item) => item.score > 0 || docs.length <= 3);

  const sources = scored.map(({ doc }) => ({
    title: doc.title,
    category: doc.category,
    docDate: String(doc.doc_date).slice(0, 10),
  }));

  const text = scored
    .map(
      ({ doc }) =>
        `[Source: "${doc.title}" | Category: ${doc.category} | Date: ${String(doc.doc_date).slice(0, 10)}]\n${doc.content.slice(0, 1500)}`,
    )
    .join('\n\n---\n\n');

  return { text, sources };
}

async function buildRoleContext(userId: number, role: UserRole): Promise<string> {
  const semester = await getActiveSemester();
  const events = await queryRows<Record<string, unknown>>(
    `SELECT title, category, event_date, description FROM academic_events WHERE semester_id = ? ORDER BY event_date ASC`,
    [semester.id],
  );

  if (role === 'student') {
    const overview = await getStudentFinancialOverview(userId);
    const announcements = await queryRows<Record<string, unknown>>(
      `SELECT title, category, content, published_at FROM announcements WHERE audience IN ('all', 'student') ORDER BY published_at DESC LIMIT 8`,
    );
    return JSON.stringify(
      {
        scope: 'authenticated_student_only',
        semester,
        academicEvents: events,
        studentProfile: overview?.profile || null,
        scholarshipClassification: overview
          ? {
              type: overview.scholarshipType,
              badge: overview.scholarshipBadge,
              isExempt: overview.isExempt,
              exemptionNotice: overview.exemptionNotice,
            }
          : null,
        tuitionAssessment: overview?.isExempt ? null : overview?.assessment || null,
        financialTotals: overview
          ? overview.isExempt
            ? {
                status: 'EXEMPT_FULL_SCHOLAR',
                netPayable: 'Not Applicable (100% Full Scholarship Coverage)',
              }
            : {
                grossAssessment: overview.grossAssessment,
                scholarshipDiscount: overview.scholarshipDiscount,
                netPayable: overview.netPayable,
                totalVerifiedPaid: overview.totalVerifiedPaid,
                totalPendingPayments: overview.totalPendingPayments,
                remainingBalance: overview.remainingBalance,
                overpaymentCredit: overview.overpaymentCredit,
                nextInstallment: overview.nextInstallment,
              }
          : null,
        installments: overview?.isExempt ? [] : overview?.installments || [],
        payments: overview?.isExempt ? [] : overview?.payments || [],
        promissoryNotes: overview?.isExempt ? [] : overview?.promissoryNotes || [],
        examClearances: overview?.clearances || [],
        publishedAnnouncements: announcements,
      },
      null,
      2,
    );
  }

  if (role === 'finance') {
    const summary = await getFinanceSummary();
    const anomalies = await detectPaymentAnomalies();
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayCollections = await queryOne<{ cnt: number; total: number }>(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total
       FROM payments WHERE status = 'Verified' AND substr(verified_at, 1, 10) = ?`,
      [todayIso],
    );
    const overdueAccounts = await queryRows<Record<string, unknown>>(
      `SELECT sp.student_number, sp.course_code, u.full_name as student_name,
              ist.label as installment_label, ist.due_date, ist.amount_due, ist.amount_paid
       FROM installment_schedules ist
       JOIN tuition_assessments ta ON ist.assessment_id = ta.id
       JOIN student_profiles sp ON ta.student_id = sp.id
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN student_semester_scholarships sss ON sss.student_id = sp.id AND sss.semester_id = ta.semester_id
       WHERE ist.status = 'Overdue' AND COALESCE(sss.scholarship_type, 'none') != 'full'
       ORDER BY ist.due_date ASC LIMIT 25`,
    );
    const pendingPromissories = await queryRows<Record<string, unknown>>(
      `SELECT pn.id, sp.student_number, sp.course_code, pn.reason, pn.explanation, pn.proposed_payment_date, pn.amount_covered, pn.created_at
       FROM promissory_notes pn
       JOIN student_profiles sp ON pn.student_id = sp.id
       WHERE pn.status = 'Pending'
       ORDER BY pn.created_at ASC LIMIT 20`,
    );
    return JSON.stringify(
      {
        scope: 'finance_officer_authorized_aggregates',
        semester,
        todayDate: todayIso,
        todayVerifiedCollections: {
          count: Number(todayCollections?.cnt || 0),
          totalAmount: Number(todayCollections?.total || 0),
        },
        financeSummary: summary,
        overdueAccounts,
        pendingPromissoryNotes: pendingPromissories,
        paymentAnomalyScan: anomalies,
      },
      null,
      2,
    );
  }

  if (role === 'admin') {
    const summary = await getFinanceSummary();
    const roleCounts = await queryRows<{ role: string; cnt: number }>(
      `SELECT role, COUNT(*) as cnt FROM users GROUP BY role`,
    );
    const recentAuditLogs = await queryRows<Record<string, unknown>>(
      `SELECT al.action, al.actor_role, al.target_type, al.target_id, al.details, al.created_at, u.full_name as actor_name
       FROM audit_logs al
       LEFT JOIN users u ON al.actor_id = u.id
       ORDER BY al.created_at DESC, al.id DESC LIMIT 20`,
    );
    const announcements = await queryRows<Record<string, unknown>>(
      `SELECT title, category, audience, published_at FROM announcements ORDER BY published_at DESC LIMIT 8`,
    );
    return JSON.stringify(
      {
        scope: 'administrator_institutional_overview',
        semester,
        academicEvents: events,
        userCountsByRole: roleCounts,
        financeSummary: summary,
        recentAuditLogs,
        recentAnnouncements: announcements,
      },
      null,
      2,
    );
  }

  return '{}';
}

export async function chatWithAssistant(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (req.user.role !== 'student' && req.user.role !== 'finance' && req.user.role !== 'admin') {
    res.status(403).json({
      error: 'CARDMRI Assist is available for Student, Finance Officer, and Administrator accounts.',
    });
    return;
  }

  const { message, conversationId } = req.body as { message?: string; conversationId?: string };
  const cleanMessage = (message || '').trim();

  if (!cleanMessage) {
    res.status(400).json({ error: 'Please enter a message before sending.' });
    return;
  }
  if (cleanMessage.length > MAX_MESSAGE_LENGTH) {
    res.status(400).json({
      error: `Message is too long. Please keep questions under ${MAX_MESSAGE_LENGTH} characters.`,
    });
    return;
  }

  if (!env.aiEnabled) {
    res.status(503).json({ error: 'CARDMRI Assist is currently disabled by the Administrator.' });
    return;
  }
  if (!isGeminiConfigured()) {
    res.status(503).json({
      error: 'AI Assistant is not configured yet. Please contact the administrator.',
    });
    return;
  }

  const limit = checkAndConsumeRateLimit(req.user.id);
  if (!limit.allowed) {
    res.status(429).json({
      error: `You have reached the request limit (${env.aiMaxRequestsPerMinute} messages/minute). Please wait ${limit.retryAfterSec} seconds and try again.`,
    });
    return;
  }

  try {
    let activeConversationId = (conversationId || '').trim();

    if (activeConversationId) {
      const existingConv = await queryOne<{ id: string; user_id: number }>(
        `SELECT id, user_id FROM ai_conversations WHERE id = ?`,
        [activeConversationId],
      );
      if (!existingConv || Number(existingConv.user_id) !== req.user.id) {
        res.status(403).json({ error: 'You are not authorized to access this conversation.' });
        return;
      }
    } else {
      activeConversationId = crypto.randomUUID();
      const title = cleanMessage.slice(0, 64) + (cleanMessage.length > 64 ? '…' : '');
      await executeSql(
        `INSERT INTO ai_conversations (id, user_id, user_role, title) VALUES (?, ?, ?, ?)`,
        [activeConversationId, req.user.id, req.user.role, title],
      );
    }

    const priorRows = await queryRows<{ role: 'user' | 'assistant'; content: string }>(
      `SELECT role, content FROM ai_messages WHERE conversation_id = ? ORDER BY id ASC LIMIT 20`,
      [activeConversationId],
    );

    const history: GeminiChatMessage[] = priorRows.map((r) => ({
      role: r.role,
      content: r.content,
    }));

    const [verifiedContextJson, kb] = await Promise.all([
      buildRoleContext(req.user.id, req.user.role),
      retrieveKnowledgeBaseExcerpts(cleanMessage),
    ]);

    const aiResult = await generateAssistantResponse({
      userId: req.user.id,
      role: req.user.role,
      userMessage: cleanMessage,
      history,
      verifiedContextJson,
      kbExcerptsText: kb.text,
    });

    await executeSql(
      `INSERT INTO ai_messages (conversation_id, role, content, sources_json) VALUES (?, 'user', ?, '[]')`,
      [activeConversationId, cleanMessage],
    );
    const assistantMsg = await executeSql(
      `INSERT INTO ai_messages (conversation_id, role, content, sources_json) VALUES (?, 'assistant', ?, ?)`,
      [activeConversationId, aiResult.reply, JSON.stringify(kb.sources)],
    );
    await executeSql(
      `UPDATE ai_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [activeConversationId],
    );

    res.json({
      conversationId: activeConversationId,
      messageId: assistantMsg.insertId,
      reply: aiResult.reply,
      sources: kb.sources,
      model: aiResult.model,
      usedFallback: aiResult.usedFallback,
    });
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : 'AI_UNAVAILABLE';
    if (code === 'AI_NOT_CONFIGURED' || code === 'AI_AUTH_ERROR' || code === 'AI_MODEL_NOT_FOUND') {
      res.status(503).json({
        error: 'AI Assistant is not configured yet. Please contact the administrator.',
        code,
      });
      return;
    }
    if (code === 'AI_UPSTREAM_RATE_LIMIT' || code === 'AI_CIRCUIT_OPEN' || code === 'AI_UNAVAILABLE') {
      res.status(503).json({
        error:
          'CARDMRI Assist is temporarily experiencing high demand. Your message is safe. Please try again in a moment.',
        code,
      });
      return;
    }
    if (code === 'AI_TIMEOUT') {
      res.status(504).json({
        error:
          'CARDMRI Assist timed out while waiting for a response. Your message is safe. Please try again in a moment.',
        code,
      });
      return;
    }
    res.status(503).json({
      error:
        'CARDMRI Assist is temporarily experiencing high demand. Your message is safe. Please try again in a moment.',
      code: 'AI_UNAVAILABLE',
    });
  }
}

export async function getChatHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const conversations = await queryRows<Record<string, unknown>>(
      `SELECT id, user_id, user_role, title, created_at, updated_at
       FROM ai_conversations
       WHERE user_id = ?
       ORDER BY updated_at DESC, created_at DESC
       LIMIT 30`,
      [req.user.id],
    );

    const requestedConvId = typeof req.query.conversationId === 'string' ? req.query.conversationId.trim() : '';
    let messages: Array<Record<string, unknown>> = [];

    if (requestedConvId) {
      const owned = conversations.find((c) => String(c.id) === requestedConvId);
      if (!owned) {
        res.status(403).json({ error: 'Conversation not found or access denied.' });
        return;
      }
      const msgRows = await queryRows<Record<string, unknown>>(
        `SELECT id, conversation_id, role, content, sources_json, created_at
         FROM ai_messages
         WHERE conversation_id = ?
         ORDER BY id ASC`,
        [requestedConvId],
      );
      messages = msgRows.map((m) => {
        let sources: Array<{ title: string; category: string; docDate: string }> = [];
        try {
          sources = JSON.parse(String(m.sources_json || '[]'));
        } catch {
          sources = [];
        }
        return {
          id: Number(m.id),
          conversationId: String(m.conversation_id),
          role: String(m.role),
          content: String(m.content),
          sources,
          createdAt: String(m.created_at),
        };
      });
    }

    res.json({
      conversations: conversations.map((c) => ({
        id: String(c.id),
        userId: Number(c.user_id),
        userRole: String(c.user_role),
        title: String(c.title),
        createdAt: String(c.created_at),
        updatedAt: String(c.updated_at),
      })),
      messages,
    });
  } catch (err) {
    console.error('Get AI chat history error:', err);
    res.status(500).json({ error: 'Failed to load conversation history.' });
  }
}

export async function deleteChatHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const conversationId = typeof req.query.conversationId === 'string' ? req.query.conversationId.trim() : '';

  try {
    if (conversationId) {
      await executeSql(`DELETE FROM ai_conversations WHERE id = ? AND user_id = ?`, [
        conversationId,
        req.user.id,
      ]);
    } else {
      await executeSql(`DELETE FROM ai_conversations WHERE user_id = ?`, [req.user.id]);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete AI chat history error:', err);
    res.status(500).json({ error: 'Failed to clear conversation history.' });
  }
}
