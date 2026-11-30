// Stands in for the AI TutorSession contract used by Spring. Remembers sessions in memory.
// Answers reverse the question, and also emit Sensei scoring fields for the VIBE results UI.
// NOWE: scoring (prompt_score, lab_score, goals g1–g3, grade_payload, progress/summary/observe).
const crypto = require("node:crypto");

const GOALS = [
  { id: "g1", description: "Zrozumieć wymaganie labu" },
  { id: "g2", description: "Zaimplementować rozwiązanie" },
  { id: "g3", description: "Zweryfikować wynik" },
];

/** @type {Map<string, Session>} */
const sessions = new Map();

/**
 * @typedef {{
 *   messages: Array<object>,
 *   goalStatus: Record<string, string>,
 *   hintsUsed: number,
 *   penalties: number,
 *   frustration: number,
 *   tokens: number,
 *   ownerSub: string | null,
 *   labId: string | null,
 *   gradePayload: object | null,
 * }} Session
 */

async function handleMockAi(request, response, pathname) {
  const path = pathname.slice("/ai".length);

  if (path === "/conversations" && request.method === "POST") {
    const body = JSON.parse(await readBody(request) || "{}");
    const conversationId = crypto.randomUUID();
    const goalStatus = Object.fromEntries(GOALS.map((g) => [g.id, "not_started"]));
    sessions.set(conversationId, {
      messages: [],
      goalStatus,
      hintsUsed: 0,
      penalties: 0,
      frustration: 0,
      tokens: 0,
      ownerSub: body.owner_sub ?? null,
      labId: body.lab_id ?? body.config?.labId ?? "mock-lab",
      gradePayload: null,
    });
    return sendJson(response, 200, { conversation_id: conversationId });
  }

  if (path === "/conversations/professor/dashboard" && request.method === "GET") {
    return sendJson(response, 200, professorDashboard());
  }

  const progressMatch = path.match(/^\/conversations\/([^/]+)$/);
  if (progressMatch && request.method === "GET") {
    const session = sessions.get(progressMatch[1]);
    if (!session) {
      return sendJson(response, 404, { message: "Unknown session." });
    }
    return sendJson(response, 200, progressView(progressMatch[1], session));
  }

  const summaryMatch = path.match(/^\/conversations\/([^/]+)\/summary$/);
  if (summaryMatch && request.method === "POST") {
    const session = sessions.get(summaryMatch[1]);
    if (!session) {
      return sendJson(response, 404, { message: "Unknown session." });
    }
    session.gradePayload = buildGradePayload(summaryMatch[1], session, "session_summary");
    return sendJson(response, 200, session.gradePayload);
  }

  const observeMatch = path.match(/^\/conversations\/([^/]+)\/observe$/);
  if (observeMatch && request.method === "GET") {
    const session = sessions.get(observeMatch[1]);
    if (!session) {
      return sendJson(response, 404, { message: "Unknown session." });
    }
    return sendJson(response, 200, {
      ...progressView(observeMatch[1], session),
      messages: session.messages.map(publicMessage),
      grade_payload: session.gradePayload,
      prompt_scores: session.messages
        .filter((m) => m.role === "assistant" && m.prompt_score != null)
        .map((m) => ({ message_id: m.message_id, prompt_score: m.prompt_score, prompt_feedback: m.prompt_feedback })),
    });
  }

  const [, sessionId] = path.match(/^\/conversations\/([^/]+)\/messages$/) ?? [];
  if (!sessionId) {
    return sendJson(response, 404, { message: "No such address." });
  }
  const session = sessions.get(sessionId);
  if (!session) {
    return sendJson(response, 404, { message: "Unknown session." });
  }

  if (request.method === "GET") {
    return sendJson(response, 200, { messages: session.messages.map(publicMessage) });
  }
  if (request.method === "POST") {
    const body = JSON.parse(await readBody(request));
    const question = body.question ?? "";
    const answer = [...question].reverse().join("");
    const scored = scoreTurn(session, question);
    const userMsg = {
      role: "user",
      content: question,
      ...(body.code_context || body.files?.length
        ? { files: body.files ?? [{ path: body.code_context?.current_file_name, content: body.code_context?.current_code }] }
        : {}),
    };
    const assistantMsg = {
      role: "assistant",
      content: answer,
      message_id: crypto.randomUUID(),
      prompt_score: scored.prompt_score,
      prompt_feedback: scored.prompt_feedback,
    };
    session.messages.push(userMsg, assistantMsg);
    session.tokens += scored.tokens;
    if (scored.penalty_applied) {
      session.penalties += 1;
    }
    advanceGoals(session);

    const labScore = labScoreOf(session);
    const goalProgress = goalProgressList(session);
    const unlocked = maybeCheckpoint(session);
    if (allDone(session) && !session.gradePayload) {
      session.gradePayload = buildGradePayload(sessionId, session, "all_goals_done");
    }

    return sendJson(response, 200, {
      message_id: assistantMsg.message_id,
      answer,
      prompt_score: scored.prompt_score,
      prompt_feedback: scored.prompt_feedback,
      penalty_applied: scored.penalty_applied,
      lab_score: labScore,
      goal_progress: goalProgress,
      next_checkpoint: unlocked,
      suggested_next_step: suggestedNext(session),
      tokens_used: scored.tokens,
      tutoring_mode: scored.penalty_applied ? "debug" : "socratic",
      in_focus_mode: false,
      ...(session.gradePayload && allDone(session) ? { grade_payload: session.gradePayload } : {}),
    });
  }
  return sendJson(response, 405, { message: "No such method." });
}

function publicMessage(message) {
  return {
    role: message.role,
    content: message.content,
    ...(message.files?.length ? { files: message.files } : {}),
    ...(message.prompt_score != null
      ? { prompt_score: message.prompt_score, prompt_feedback: message.prompt_feedback, message_id: message.message_id }
      : {}),
  };
}

function scoreTurn(session, question) {
  const length = [...question].length;
  const penalty = /```|public static void main|gotowiec|daj kod/i.test(question);
  if (penalty) {
    session.frustration += 1;
  } else {
    session.frustration = Math.max(0, session.frustration - 1);
  }
  const promptScore = penalty ? 2 : Math.max(1, Math.min(10, Math.round(3 + length / 12)));
  return {
    prompt_score: promptScore,
    prompt_feedback: penalty
      ? "Wklejony kod / gotowiec — spróbuj zapytać o trop, nie o rozwiązanie."
      : length < 20
        ? "Krótko — doprecyzuj, nad czym stoisz."
        : "Pytanie konkretne, widać próbę.",
    penalty_applied: penalty,
    tokens: Math.max(8, Math.round(length / 2) + 24),
  };
}

function advanceGoals(session) {
  const turns = session.messages.filter((m) => m.role === "user").length;
  if (turns >= 1 && session.goalStatus.g1 === "not_started") {
    session.goalStatus.g1 = "in_progress";
  }
  if (turns >= 2) {
    session.goalStatus.g1 = "done";
    if (session.goalStatus.g2 === "not_started") {
      session.goalStatus.g2 = "in_progress";
    }
  }
  if (turns >= 4) {
    session.goalStatus.g2 = "done";
    if (session.goalStatus.g3 === "not_started") {
      session.goalStatus.g3 = "in_progress";
    }
  }
  if (turns >= 6) {
    session.goalStatus.g3 = "done";
  }
}

function maybeCheckpoint(session) {
  if (session.goalStatus.g1 === "done" && session.goalStatus.g2 === "in_progress") {
    return { id: "cp1", after_goal: "g1", hint: "Zrób mały krok w kodzie i sprawdź wynik.", unlocked: true };
  }
  if (session.goalStatus.g2 === "done" && session.goalStatus.g3 === "in_progress") {
    return { id: "cp2", after_goal: "g2", hint: "Zweryfikuj zachowanie na przykładzie z README.", unlocked: true };
  }
  return { id: null, after_goal: null, hint: null, unlocked: false };
}

function suggestedNext(session) {
  const next = GOALS.find((g) => session.goalStatus[g.id] !== "done");
  return next ? `Skup się na: ${next.description}` : "Lab ukończony — możesz poprosić o podsumowanie.";
}

function goalProgressList(session) {
  return GOALS.map((g) => ({ goal: g.id, status: session.goalStatus[g.id], description: g.description }));
}

function labScoreOf(session) {
  const done = GOALS.filter((g) => session.goalStatus[g.id] === "done").length;
  return Math.round((10 * done) / GOALS.length);
}

function allDone(session) {
  return GOALS.every((g) => session.goalStatus[g.id] === "done");
}

function progressView(id, session) {
  const done = GOALS.filter((g) => session.goalStatus[g.id] === "done").length;
  return {
    id,
    conversation_id: id,
    lab_score: labScoreOf(session),
    lab_completed: allDone(session),
    goal_progress: goalProgressList(session),
    goals_done: done,
    goals_total: GOALS.length,
    hints_used: session.hintsUsed,
    penalties_count: session.penalties,
    frustration_streak: session.frustration,
    tokens_used: session.tokens,
    messages_count: session.messages.filter((m) => m.role === "user").length,
    completed: allDone(session),
    grade_payload: session.gradePayload,
    stuck: session.frustration >= 3,
  };
}

function buildGradePayload(conversationId, session, trigger) {
  return {
    schema_version: "1.0",
    event: "grade_sync_prepared",
    trigger,
    prepared_at: Date.now() / 1000,
    conversation_id: conversationId,
    owner_sub: session.ownerSub,
    lab_id: session.labId,
    lab_score: labScoreOf(session),
    completed: allDone(session),
    goal_progress: { ...session.goalStatus },
    hints_used: session.hintsUsed,
    highest_hint_level: session.hintsUsed > 0 ? "nudge" : null,
    penalties_count: session.penalties,
    tokens_used: session.tokens,
    messages_count: session.messages.filter((m) => m.role === "user").length,
    frustration_streak: session.frustration,
    summary: allDone(session)
      ? "Student doszedł do końca celów labu. Sensei ocenił postęp według checklisty celów."
      : "Sesja w toku — część celów nadal otwarta.",
  };
}

function professorDashboard() {
  const sessionsList = [...sessions.entries()].map(([id, session]) => {
    const done = GOALS.filter((g) => session.goalStatus[g.id] === "done").length;
    return {
      conversation_id: id,
      student: session.ownerSub ?? id.slice(0, 8),
      lab_score: labScoreOf(session),
      goals_done: done,
      goals_total: GOALS.length,
      hints_revealed: session.hintsUsed,
      penalties: session.penalties,
      frustration_streak: session.frustration,
      stuck: session.frustration >= 3,
      completed: allDone(session),
    };
  });
  const avg =
    sessionsList.length === 0
      ? null
      : Math.round((sessionsList.reduce((sum, s) => sum + s.lab_score, 0) / sessionsList.length) * 10) / 10;
  return { avg_lab_score: avg, sessions: sessionsList, lab_id: "mock-lab" };
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

module.exports = { handleMockAi };
