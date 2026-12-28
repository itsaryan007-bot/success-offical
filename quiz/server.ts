import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

async function verifyTelegram(initData: string, botToken: string) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
  const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const enc = new TextEncoder();
  const secretKey = await crypto.subtle.importKey("raw", enc.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const secret = await crypto.subtle.sign("HMAC", secretKey, enc.encode(botToken));
  const hmacKey = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(dataCheck));
  const calculated = [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (calculated !== hash) return null;
  try { return JSON.parse(params.get("user") || "{}"); } catch { return null; }
}

// ---------- avatars (round profile pictures on leaderboards) ----------
async function hmacHex(key: string, msg: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const avatarToken = async (id: string, botToken: string) => `${id}.${(await hmacHex(botToken, "avatar:" + id)).slice(0, 20)}`;
async function avatarResponse(token: string, botToken: string) {
  const [id, sig] = token.split(".");
  const miss = (age: number) => new Response("not found", { status: 404, headers: { ...cors, "Cache-Control": `public, max-age=${age}` } });
  if (!/^\d+$/.test(id || "") || sig !== (await hmacHex(botToken, "avatar:" + id)).slice(0, 20)) return miss(0);
  try {
    const call = async (m: string, p: any) => (await fetch(`https://api.telegram.org/bot${botToken}/${m}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) })).json();
    const ph = await call("getUserProfilePhotos", { user_id: Number(id), limit: 1 });
    const sizes = ph.result?.photos?.[0];
    if (!sizes?.length) return miss(300); // no photo or hidden by the user: the app shows an initial instead
    const f = await call("getFile", { file_id: sizes[0].file_id });
    const img = await fetch(`https://api.telegram.org/file/bot${botToken}/${f.result.file_path}`);
    if (!img.ok) return miss(300);
    return new Response(img.body, { headers: { ...cors, "Content-Type": img.headers.get("content-type") || "image/jpeg", "Cache-Control": "public, max-age=3600" } });
  } catch (_) { return miss(300); }
}

// ---------- helpers ----------
const KEYS = ["A", "B", "C", "D"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRACE_MS = 15000; // late answers/submits tolerated after the deadline (network delay)

// Only falls back when the value is missing — an explicit 0 is kept (fixes the old `|| fallback` bug).
const num = (v: any, d: number) =>
  v === null || v === undefined || v === "" ? d : Number.isFinite(Number(v)) ? Number(v) : d;
const effMarks = (q: any, z: any) => num(q.marks, num(z.marks_per_question, 1));
const effNeg = (q: any, z: any) => num(q.negative_marks, num(z.negative_marks, 0));
const round2 = (n: number) => Math.round(n * 100) / 100;
const nameOf = (u: any) => [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || String(u.id);
const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
};
const modeOf = (z: any, qs: any[]) =>
  Number(z.duration_seconds) > 0 ? "overall" : qs.some((q) => Number(q.time_limit_seconds) > 0) ? "perq" : "free";
// While an attempt is paused its clock is frozen: "effective start" keeps moving forward until it is resumed.
const effStart = (a: any) => Date.parse(a.started_at) + (a.paused_at ? Date.now() - Date.parse(a.paused_at) : 0);
const deadline = (a: any, z: any) =>
  Number(z.duration_seconds) > 0 ? effStart(a) + Number(z.duration_seconds) * 1000 : null;

type Ctx = { db: any; user: any; tid: string; isOwner: boolean; botToken: string };
const canManage = (c: Ctx, z: any) => c.isOwner || String(z.creator_telegram_id) === c.tid;

async function getQuiz(db: any, id: any) {
  if (id === undefined || id === null || id === "") throw new HttpError("quiz_id is required");
  const { data, error } = await db.from("quiz_quizzes").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError("Quiz not found", 404);
  return data;
}
// Published = shown in the QUIZES list (owner decides). Unlisted quizzes still work for anyone who has the code/link.
const hasAccess = (c: Ctx, z: any, body: any) =>
  !!z.is_published || canManage(c, z) || (!!body.code && String(body.code).toUpperCase() === String(z.quiz_code));

async function getOwnAttempt(c: Ctx, id: any) {
  if (!UUID.test(String(id || ""))) throw new HttpError("Invalid attempt");
  const { data, error } = await c.db.from("quiz_attempts").select("*").eq("id", id).eq("telegram_id", c.tid).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError("Attempt not found", 404);
  return data;
}
async function countQuestions(db: any, quizId: any) {
  const { count } = await db.from("quiz_questions").select("id", { count: "exact", head: true }).eq("quiz_id", quizId);
  return count || 0;
}
const optionList = (q: any, keys: string[]) =>
  keys.map((k) => ({ key: k, text: q["option_" + k.toLowerCase()], image: q["option_" + k.toLowerCase() + "_image_url"] || null }));

async function leaderboardRows(db: any, quizId: any) {
  const { data } = await db.from("quiz_attempts")
    .select("telegram_id,display_name,score,time_taken_seconds,correct_count")
    .eq("quiz_id", quizId).eq("status", "submitted")
    .order("score", { ascending: false }).order("time_taken_seconds", { ascending: true }).limit(5000);
  const seen = new Set<string>();
  const rows: any[] = [];
  for (const r of data || []) { if (seen.has(r.telegram_id)) continue; seen.add(r.telegram_id); rows.push(r); } // best attempt per learner
  return rows;
}

// ---------- create (unchanged behaviour, negative-marks bug fixed) ----------
async function createQuiz(c: Ctx, body: any, ownerId: string) {
  const quiz = body.quiz || {};
  const questions = body.questions;
  if (!quiz.title || !Array.isArray(questions) || questions.length < 1 || questions.length > 1000)
    return json({ error: "Quiz title and 1–1000 questions are required" }, 400);
  for (const q of questions) {
    if (!q.question_en || !q.option_a || !q.option_b || !q.option_c || !q.option_d || !KEYS.includes(q.correct_answer))
      return json({ error: "Each question needs English text, four options and a correct answer A/B/C/D" }, 400);
  }
  const code = crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
  const { data: created, error: createError } = await c.db.from("quiz_quizzes").insert({
    title: String(quiz.title).slice(0, 180), creator_telegram_id: c.tid, quiz_code: code,
    duration_seconds: c.isOwner ? Math.min(21600, Math.max(0, Math.round(num(quiz.duration_seconds, 0)))) : 0, // total time: owner only
    marks_per_question: 2, // fixed for every quiz: +2 / -0.5
    negative_marks: 0.5, shuffle_questions: !!quiz.shuffle_questions,
    shuffle_options: !!quiz.shuffle_options, show_results: quiz.show_results !== false, status: "draft",
  }).select("id,title,quiz_code").single();
  if (createError) throw createError;
  const rows = questions.map((q: any, i: number) => ({
    quiz_id: created.id, question_number: i + 1, question_en: String(q.question_en).slice(0, 5000),
    question_hi: q.question_hi || null, option_a: q.option_a, option_b: q.option_b, option_c: q.option_c, option_d: q.option_d,
    correct_answer: q.correct_answer, explanation_en: q.explanation_en || null, explanation_hi: q.explanation_hi || null,
    question_image_url: q.question_image_url || null, option_a_image_url: q.option_a_image_url || null,
    option_b_image_url: q.option_b_image_url || null, option_c_image_url: q.option_c_image_url || null,
    option_d_image_url: q.option_d_image_url || null, subject: q.subject || null, chapter: q.chapter || null,
    difficulty: q.difficulty || null, marks: 2,
    negative_marks: 0.5,
    time_limit_seconds: Math.min(120, Math.max(10, Math.round(num(q.time_limit_seconds, 30)))),
  }));
  const { error: questionError } = await c.db.from("quiz_questions").insert(rows);
  if (questionError) {
    await c.db.from("quiz_quizzes").delete().eq("id", created.id);
    throw questionError;
  }
  return json({ ok: true, id: created.id, title: created.title, quiz_code: created.quiz_code, question_count: rows.length, owner_id: ownerId, is_owner: c.isOwner });
}

// ---------- quiz lists ----------
async function decorate(c: Ctx, quizzes: any[], withSettings = false) {
  const counts = await Promise.all(quizzes.map((z) => countQuestions(c.db, z.id)));
  const tpq = withSettings ? await Promise.all(quizzes.map(async (z) => (await c.db.from("quiz_questions").select("time_limit_seconds").eq("quiz_id", z.id).limit(1)).data?.[0]?.time_limit_seconds ?? null)) : [];
  const ids = quizzes.map((z) => z.id);
  const mine: any[] = ids.length
    ? ((await c.db.from("quiz_attempts").select("id,quiz_id,score,started_at").eq("telegram_id", c.tid).eq("status", "submitted").in("quiz_id", ids).order("started_at", { ascending: false })).data || [])
    : [];
  const openRows: any[] = ids.length
    ? ((await c.db.from("quiz_attempts").select("id,quiz_id,started_at,paused_at").eq("telegram_id", c.tid).eq("status", "in_progress").in("quiz_id", ids)).data || [])
    : [];
  const openFor = (z: any) => openRows.find((a) => String(a.quiz_id) === String(z.id) && (deadline(a, z) === null || Date.now() <= (deadline(a, z) as number)));
  const answeredCounts = new Map<string, number>();
  await Promise.all(quizzes.map(async (z) => {
    const a = openFor(z);
    if (a) answeredCounts.set(String(a.id), (await c.db.from("quiz_answers").select("id", { count: "exact", head: true }).eq("attempt_id", a.id)).count || 0);
  }));
  return quizzes.map((z, i) => {
    const my = mine.filter((a) => String(a.quiz_id) === String(z.id));
    const op = openFor(z);
    return {
      id: z.id, title: z.title, code: z.quiz_code, duration_seconds: z.duration_seconds, question_count: counts[i],
      marks_per_question: z.marks_per_question, negative_marks: z.negative_marks, show_results: z.show_results,
      category: z.category || null, folder: z.folder || null, kind: z.kind || "quiz", shuffle_questions: !!z.shuffle_questions, shuffle_options: !!z.shuffle_options, time_per_question: tpq[i] ?? null,
      is_published: !!z.is_published, is_closed: !!z.is_closed, is_owner: c.isOwner,
      in_progress: op ? { paused: !!op.paused_at, attempt_id: op.id, answered: answeredCounts.get(String(op.id)) || 0,
        remaining_seconds: deadline(op, z) === null ? null : Math.max(0, Math.round(((deadline(op, z) as number) - Date.now()) / 1000)) } : null, can_manage: canManage(c, z), attempts: my.length,
      best_score: my.length ? Math.max(...my.map((a) => Number(a.score))) : null, last_attempt_id: my[0]?.id || null,
    };
  });
}
const quizCols = "id,title,quiz_code,duration_seconds,marks_per_question,negative_marks,show_results,creator_telegram_id,is_published,is_closed,category,folder,kind,shuffle_questions,shuffle_options,created_at";

async function listQuizzes(c: Ctx, body: any) {
  let q = c.db.from("quiz_quizzes").select(quizCols);
  if (body.code) q = q.eq("quiz_code", String(body.code).toUpperCase());
  else q = q.eq("is_published", true).order("created_at", { ascending: false }).limit(40);
  const { data, error } = await q;
  if (error) throw error;
  const visible = (data || []).filter((z: any) => body.code || z.is_published || canManage(c, z));
  return json({ ok: true, quizzes: await decorate(c, visible) });
}

async function myQuizzes(c: Ctx) {
  let q = c.db.from("quiz_quizzes").select(quizCols).order("created_at", { ascending: false }).limit(60);
  if (!c.isOwner) q = q.eq("creator_telegram_id", c.tid);
  const { data, error } = await q;
  if (error) throw error;
  return json({ ok: true, quizzes: await decorate(c, data || [], true) });
}

async function publishQuiz(c: Ctx, body: any) {
  const z = await getQuiz(c.db, body.quiz_id);
  if (!c.isOwner) throw new HttpError("Only the owner can publish quizzes to the QUIZES list", 403);
  const upd: any = { is_published: !!body.publish };
  if (body.publish) {
    if (!["english", "ga"].includes(String(body.category))) throw new HttpError("Choose a section: English or General Awareness");
    upd.category = String(body.category);
    upd.folder = String(body.folder ?? "").split("/").map((x) => x.replace(/›/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean).slice(0, 6).join("/").slice(0, 160) || null; // "Vocabulary/Idioms/Set 1": up to 6 levels
  }
  const { error } = await c.db.from("quiz_quizzes").update(upd).eq("id", z.id);
  if (error) throw error;
  return json({ ok: true, is_published: !!body.publish, category: upd.category ?? z.category ?? null });
}

async function closeQuiz(c: Ctx, body: any) {
  const z = await getQuiz(c.db, body.quiz_id);
  if (!canManage(c, z)) throw new HttpError("Only the quiz creator can close this quiz", 403);
  const { error } = await c.db.from("quiz_quizzes").update({ is_closed: !!body.close }).eq("id", z.id);
  if (error) throw error;
  return json({ ok: true, is_closed: !!body.close });
}

async function editQuiz(c: Ctx, body: any) {
  const z = await getQuiz(c.db, body.quiz_id);
  if (!canManage(c, z)) throw new HttpError("Only the quiz creator can edit this quiz", 403);
  const upd: any = {};
  if (body.title !== undefined) { const t = String(body.title).trim().slice(0, 180); if (!t) throw new HttpError("The title cannot be empty"); upd.title = t; }
  if (body.show_results !== undefined) upd.show_results = !!body.show_results;
  if (body.shuffle_questions !== undefined) upd.shuffle_questions = !!body.shuffle_questions;
  if (body.shuffle_options !== undefined) upd.shuffle_options = !!body.shuffle_options;
  if (body.is_closed !== undefined) upd.is_closed = !!body.is_closed;
  if (c.isOwner && body.duration_minutes !== undefined) upd.duration_seconds = Math.min(21600, Math.max(0, Math.round(num(body.duration_minutes, 0) * 60)));
  if (Object.keys(upd).length) { const { error } = await c.db.from("quiz_quizzes").update(upd).eq("id", z.id); if (error) throw error; }
  if (body.time_per_question !== undefined) {
    const t = Math.min(120, Math.max(10, Math.round(num(body.time_per_question, 30))));
    const { error } = await c.db.from("quiz_questions").update({ time_limit_seconds: t }).eq("quiz_id", z.id);
    if (error) throw error;
  }
  return json({ ok: true });
}

async function pauseAttempt(c: Ctx, body: any) {
  const a = await getOwnAttempt(c, body.attempt_id);
  if (a.status !== "in_progress") throw new HttpError("This attempt is already finished", 409);
  if (body.answers && typeof body.answers === "object") { // keep the latest answers
    const valid = a.layout?.o || {};
    const rows = Object.entries(body.answers).filter(([qid, k]) => valid[qid] && KEYS.includes(String(k)))
      .map(([qid, k]) => ({ attempt_id: a.id, question_id: qid, selected_option: String(k) }));
    if (rows.length) await c.db.from("quiz_answers").upsert(rows, { onConflict: "attempt_id,question_id" });
  }
  if (!a.paused_at) await c.db.from("quiz_attempts").update({ paused_at: new Date().toISOString() }).eq("id", a.id);
  return json({ ok: true });
}

async function deleteQuiz(c: Ctx, body: any) {
  const z = await getQuiz(c.db, body.quiz_id);
  if (!canManage(c, z)) throw new HttpError("Only the quiz creator can delete this quiz", 403);
  const qid = String(z.id);
  await c.db.from("quiz_attempts").delete().eq("quiz_id", qid); // answers go with them (cascade)
  await c.db.from("quiz_bot_sessions").delete().eq("quiz_id", qid);
  const q = await c.db.from("quiz_questions").delete().eq("quiz_id", z.id);
  if (q.error) throw q.error;
  const r = await c.db.from("quiz_quizzes").delete().eq("id", z.id);
  if (r.error) throw r.error;
  return json({ ok: true });
}

// ---------- attempts ----------
async function finalize(db: any, a: any, z: any) {
  if (a.status === "submitted") return a;
  const { data: qs } = await db.from("quiz_questions").select("id,correct_answer,marks,negative_marks").eq("quiz_id", z.id);
  const { data: ans } = await db.from("quiz_answers").select("question_id,selected_option").eq("attempt_id", a.id);
  const sel = new Map<string, string>((ans || []).map((r: any) => [String(r.question_id), r.selected_option]));
  let correct = 0, wrong = 0, unanswered = 0, score = 0, total = 0;
  const rows: any[] = [];
  for (const q of qs || []) {
    const m = effMarks(q, z), n = effNeg(q, z);
    total += m;
    const s = sel.get(String(q.id));
    if (!s) { unanswered++; continue; }
    if (s === q.correct_answer) { correct++; score += m; rows.push({ attempt_id: a.id, question_id: q.id, selected_option: s, is_correct: true, marks_awarded: m }); }
    else { wrong++; score -= n; rows.push({ attempt_id: a.id, question_id: q.id, selected_option: s, is_correct: false, marks_awarded: -n }); }
  }
  if (rows.length) {
    const { error } = await db.from("quiz_answers").upsert(rows, { onConflict: "attempt_id,question_id" });
    if (error) throw error;
  }
  const dl = deadline(a, z);
  const end = Math.min(Date.now(), dl ?? Infinity);
  const { data: upd, error } = await db.from("quiz_attempts").update({
    status: "submitted", submitted_at: new Date(end).toISOString(), score: round2(score), total_marks: round2(total),
    correct_count: correct, wrong_count: wrong, unanswered_count: unanswered,
    time_taken_seconds: Math.max(0, Math.round((end - effStart(a)) / 1000)),
  }).eq("id", a.id).eq("status", "in_progress").select("*").maybeSingle();
  if (error) throw error;
  return upd || (await db.from("quiz_attempts").select("*").eq("id", a.id).single()).data;
}

async function buildResult(c: Ctx, a: any, z: any) {
  const base = { attempt_id: a.id, quiz_id: z.id, title: z.title, time_taken_seconds: a.time_taken_seconds };
  if (!z.show_results && !canManage(c, z)) return { ...base, hidden: true };
  const { data: qs } = await c.db.from("quiz_questions").select("*").eq("quiz_id", z.id);
  const { data: ans } = await c.db.from("quiz_answers").select("question_id,selected_option,is_correct,marks_awarded").eq("attempt_id", a.id);
  const am = new Map<string, any>((ans || []).map((r: any) => [String(r.question_id), r]));
  const qm = new Map<string, any>((qs || []).map((q: any) => [String(q.id), q]));
  const order: any[] = a.layout?.q || (qs || []).map((q: any) => q.id);
  const review = order.map((qid, i) => {
    const q = qm.get(String(qid));
    if (!q) return null;
    const r = am.get(String(qid));
    return {
      n: i + 1, question_en: q.question_en, question_hi: q.question_hi, question_image_url: q.question_image_url,
      subject: q.subject, options: optionList(q, a.layout?.o?.[qid] || KEYS), selected: r?.selected_option || null,
      correct: q.correct_answer, status: !r?.selected_option ? "unanswered" : r.is_correct ? "correct" : "wrong",
      marks: r ? Number(r.marks_awarded) : 0, explanation_en: q.explanation_en, explanation_hi: q.explanation_hi,
    };
  }).filter(Boolean);
  const lb = await leaderboardRows(c.db, z.id);
  const pos = lb.findIndex((r) => r.telegram_id === c.tid);
  return {
    ...base, hidden: false, score: Number(a.score), total_marks: Number(a.total_marks), correct: a.correct_count,
    wrong: a.wrong_count, unanswered: a.unanswered_count, rank: pos >= 0 ? pos + 1 : null, participants: lb.length, review,
  };
}

async function startAttempt(c: Ctx, body: any) {
  const z = await getQuiz(c.db, body.quiz_id);
  if (!hasAccess(c, z, body)) throw new HttpError("This quiz is private. Open it from its link.", 403);
  if (z.is_closed && !canManage(c, z)) throw new HttpError("This quiz is closed.", 403);
  try { // clean-up: attempts left unfinished for 7+ days
    await c.db.from("quiz_attempts").delete().eq("status", "in_progress").lt("started_at", new Date(Date.now() - 7 * 86400e3).toISOString());
  } catch (_) { /* best effort */ }
  const { data: qs, error: qe } = await c.db.from("quiz_questions").select("*").eq("quiz_id", z.id).order("question_number");
  if (qe) throw qe;
  if (!qs?.length) throw new HttpError("This quiz has no questions", 400);

  const { data: open } = await c.db.from("quiz_attempts").select("*").eq("quiz_id", z.id).eq("telegram_id", c.tid)
    .eq("status", "in_progress").order("started_at", { ascending: false }).limit(1);
  let a = open?.[0] || null;
  let resumed = !!a;
  if (a?.paused_at) { // resume: give back the paused time
    const ns = new Date(effStart(a)).toISOString();
    await c.db.from("quiz_attempts").update({ started_at: ns, paused_at: null }).eq("id", a.id);
    a = { ...a, started_at: ns, paused_at: null };
  }
  if (a) {
    const dl = deadline(a, z);
    if (dl !== null && Date.now() > dl) { await finalize(c.db, a, z); a = null; resumed = false; } // timed out while away
  }
  if (!a) {
    const ids = qs.map((q: any) => q.id);
    const layout = {
      q: z.shuffle_questions ? shuffle(ids) : ids,
      o: Object.fromEntries(ids.map((id: any) => [String(id), z.shuffle_options ? shuffle(KEYS) : KEYS])),
    };
    const { data: created, error } = await c.db.from("quiz_attempts")
      .insert({ quiz_id: z.id, telegram_id: c.tid, display_name: nameOf(c.user), layout }).select("*").single();
    if (error) throw error;
    a = created;
  }
  const qmap = new Map<string, any>(qs.map((q: any) => [String(q.id), q]));
  const questions = a.layout.q.map((qid: any, i: number) => {
    const q = qmap.get(String(qid));
    if (!q) return null;
    return { // correct answers and explanations are NOT sent during the attempt
      id: q.id, n: i + 1, question_en: q.question_en, question_hi: q.question_hi, question_image_url: q.question_image_url,
      subject: q.subject, chapter: q.chapter, difficulty: q.difficulty, marks: effMarks(q, z), negative: effNeg(q, z),
      time_limit_seconds: q.time_limit_seconds, options: optionList(q, a.layout.o[String(qid)] || KEYS),
    };
  }).filter(Boolean);
  const { data: saved } = await c.db.from("quiz_answers").select("question_id,selected_option").eq("attempt_id", a.id);
  const dl = deadline(a, z);
  return json({
    ok: true, attempt_id: a.id, title: z.title, mode: modeOf(z, qs), resumed,
    remaining_seconds: dl === null ? null : Math.max(0, Math.round((dl - Date.now()) / 1000)),
    questions, answers: Object.fromEntries((saved || []).map((r: any) => [String(r.question_id), r.selected_option])),
  });
}

async function saveAnswer(c: Ctx, body: any) {
  const a = await getOwnAttempt(c, body.attempt_id);
  if (a.status !== "in_progress") return json({ ok: true, closed: true });
  const z = await getQuiz(c.db, a.quiz_id);
  const dl = deadline(a, z);
  if (dl !== null && Date.now() > dl + GRACE_MS) return json({ ok: true, expired: true });
  const qid = String(body.question_id);
  if (!a.layout?.o?.[qid]) throw new HttpError("Unknown question");
  const sel = body.selected;
  if (sel === null || sel === undefined || sel === "") {
    await c.db.from("quiz_answers").delete().eq("attempt_id", a.id).eq("question_id", qid);
  } else if (KEYS.includes(String(sel))) {
    const { error } = await c.db.from("quiz_answers").upsert(
      { attempt_id: a.id, question_id: qid, selected_option: String(sel) }, { onConflict: "attempt_id,question_id" });
    if (error) throw error;
  } else throw new HttpError("Invalid option");
  return json({ ok: true });
}

async function submitAttempt(c: Ctx, body: any) {
  const a = await getOwnAttempt(c, body.attempt_id);
  const z = await getQuiz(c.db, a.quiz_id);
  if (a.status === "in_progress" && body.answers && typeof body.answers === "object") {
    const dl = deadline(a, z);
    if (dl === null || Date.now() <= dl + GRACE_MS) { // the client's final answer set is authoritative
      const valid = a.layout?.o || {};
      const rows = Object.entries(body.answers)
        .filter(([qid, k]) => valid[qid] && KEYS.includes(String(k)))
        .map(([qid, k]) => ({ attempt_id: a.id, question_id: qid, selected_option: String(k) }));
      await c.db.from("quiz_answers").delete().eq("attempt_id", a.id);
      if (rows.length) {
        const { error } = await c.db.from("quiz_answers").insert(rows);
        if (error) throw error;
      }
    }
  }
  const fin = await finalize(c.db, a, z);
  return json({ ok: true, ...(await buildResult(c, fin, z)) });
}

async function getResult(c: Ctx, body: any) {
  const a = await getOwnAttempt(c, body.attempt_id);
  const z = await getQuiz(c.db, a.quiz_id);
  const dl = deadline(a, z);
  const fin = a.status === "in_progress" && dl !== null && Date.now() > dl ? await finalize(c.db, a, z) : a;
  if (fin.status !== "submitted") throw new HttpError("Attempt is still in progress", 409);
  return json({ ok: true, ...(await buildResult(c, fin, z)) });
}

async function leaderboard(c: Ctx, body: any) {
  const z = await getQuiz(c.db, body.quiz_id);
  if (!hasAccess(c, z, body)) throw new HttpError("This quiz is private. Open it from its link.", 403);
  if (!z.show_results && !canManage(c, z)) return json({ ok: true, hidden: true, title: z.title });
  const rows = await leaderboardRows(c.db, z.id);
  const pos = rows.findIndex((r) => r.telegram_id === c.tid);
  return json({
    ok: true, hidden: false, title: z.title, participants: rows.length, my_rank: pos >= 0 ? pos + 1 : null,
    top: await Promise.all(rows.slice(0, 25).map(async (r, i) => ({
      rank: i + 1, name: r.display_name || "Learner", avatar: await avatarToken(r.telegram_id, c.botToken), score: Number(r.score),
      time_taken_seconds: r.time_taken_seconds, me: r.telegram_id === c.tid,
    }))),
  });
}

// Home "Continue where you left": unfinished attempts that can still be resumed
async function resumeList(c: Ctx) {
  const { data } = await c.db.from("quiz_attempts").select("id,quiz_id,started_at,paused_at").eq("telegram_id", c.tid)
    .eq("status", "in_progress").order("started_at", { ascending: false }).limit(10);
  const items: any[] = [];
  for (const a of data || []) {
    const { data: z } = await c.db.from("quiz_quizzes").select("id,title,quiz_code,duration_seconds,is_closed,creator_telegram_id").eq("id", a.quiz_id).maybeSingle();
    if (!z) continue;
    const dl = deadline(a, z);
    if (dl !== null && Date.now() > dl) continue; // timed out while away
    if (z.is_closed && !canManage(c, z)) continue;
    const answered = (await c.db.from("quiz_answers").select("id", { count: "exact", head: true }).eq("attempt_id", a.id)).count || 0;
    items.push({ paused: !!a.paused_at, attempt_id: a.id, quiz_id: z.id, code: z.quiz_code, title: z.title, answered, total: await countQuestions(c.db, z.id),
      remaining_seconds: dl === null ? null : Math.max(0, Math.round((dl - Date.now()) / 1000)) });
    if (items.length >= 3) break;
  }
  return json({ ok: true, items });
}

async function fetchAll(make: () => any) { // the database returns at most 1000 rows per request
  const rows: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

// Overall leaderboard: for every learner, the BEST score in each quiz is added up. Period: all / last 7 days / last 24 hours.
async function globalLeaderboard(c: Ctx, body: any) {
  const period = body.period === "week" ? "week" : body.period === "today" ? "today" : "all";
  const since = period === "all" ? null : new Date(Date.now() - (period === "week" ? 7 : 1) * 86400e3).toISOString();
  const hiddenQ = await c.db.from("quiz_quizzes").select("id").eq("show_results", false); // hidden-result quizzes never leak scores
  const hidden = new Set<string>((hiddenQ.data || []).map((r: any) => String(r.id)));
  const rows = await fetchAll(() => {
    let q = c.db.from("quiz_attempts").select("telegram_id,display_name,quiz_id,score,submitted_at").eq("status", "submitted");
    if (since) q = q.gte("submitted_at", since);
    return q.order("submitted_at", { ascending: false }).order("id", { ascending: true });
  });
  const users = new Map<string, any>();
  for (const r of rows) {
    if (hidden.has(String(r.quiz_id))) continue;
    const u = users.get(r.telegram_id) ?? { id: r.telegram_id, name: r.display_name || "Learner", best: new Map<string, number>() };
    const sc = Number(r.score), k = String(r.quiz_id);
    if (!u.best.has(k) || sc > u.best.get(k)) u.best.set(k, sc);
    users.set(r.telegram_id, u);
  }
  const board = [...users.values()].map((u) => ({
    id: u.id, name: u.name, score: round2([...u.best.values()].reduce((a: number, b: number) => a + b, 0)), quizzes: u.best.size,
  })).sort((a, b) => b.score - a.score || b.quizzes - a.quizzes || a.name.localeCompare(b.name));
  const pos = board.findIndex((u) => u.id === c.tid);
  return json({
    ok: true, period, participants: board.length,
    top: await Promise.all(board.slice(0, 20).map(async (u, i) => ({ rank: i + 1, name: u.name, avatar: await avatarToken(u.id, c.botToken), score: u.score, quizzes: u.quizzes, me: u.id === c.tid }))),
    my: pos >= 0 ? { rank: pos + 1, score: board[pos].score, quizzes: board[pos].quizzes } : null,
  });
}

async function sendTemplate(c: Ctx, body: any) {
  const isTxt = body.kind === "txt";
  const filename = isTxt ? "EDGE_QUIZES_Template.txt" : "EDGE_QUIZES_Template.xlsx";
  let blob: Blob;
  if (isTxt) {
    const text = String(body.text || "");
    if (!text || text.length > 20000) throw new HttpError("Invalid template");
    blob = new Blob([text], { type: "text/plain" });
  } else {
    const b64 = String(body.data || "");
    if (!b64 || b64.length > 400000) throw new HttpError("Invalid template");
    blob = new Blob([Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const form = new FormData();
  form.append("chat_id", c.tid);
  form.append("caption", "📄 EDGE QUIZES template. Fill it in, then import it in the Create tab.");
  form.append("document", blob, filename);
  const r = await fetch(`https://api.telegram.org/bot${c.botToken}/sendDocument`, { method: "POST", body: form });
  const j = await r.json();
  if (!j.ok) throw new HttpError("Could not send the template. Open @EdgeQuiz_bot, press Start once and try again.", 400);
  return json({ ok: true });
}

// ---------- mocks: one question bank -> many mocks (owner only). Marking is fixed (+2 / -0.5), one total timer, Mini App only ----------
const cleanFolder = (f: unknown) => String(f ?? "").split("/").map((x) => x.replace(/›/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean).slice(0, 6).join("/").slice(0, 160);
async function createMocks(c: Ctx, body: any) {
  if (!c.isOwner) throw new HttpError("Only the owner can create mocks", 403);
  const mocks = body.mocks;
  if (!Array.isArray(mocks) || mocks.length < 1 || mocks.length > 30) throw new HttpError("Send 1 to 30 mocks per request");
  const created: any[] = [], counters = new Map<string, number>();
  const cat = ["english", "ga"].includes(String(body.category)) ? String(body.category) : null; // no section = stays in the owner's Library
  const where = cat ? cleanFolder(body.folder) || null : null;
  for (const m of mocks) {
    const qs = m.questions;
    if (!Array.isArray(qs) || qs.length < 1 || qs.length > 300) throw new HttpError("Each mock needs 1 to 300 questions");
    for (const q of qs) if (!q.question_en || !q.option_a || !q.option_b || !q.option_c || !q.option_d || !KEYS.includes(q.correct_answer)) throw new HttpError("A question is missing its text, its four options or a correct answer A/B/C/D");
    const base = String(m.title || "Mock {n}").slice(0, 150), prefix = base.split("{n}")[0];
    if (!counters.has(base)) { // the number goes on from the mocks that already exist with this name
      const { count } = await c.db.from("quiz_quizzes").select("id", { count: "exact", head: true }).eq("kind", "mock").ilike("title", prefix + "%");
      counters.set(base, count || 0);
    }
    const n = (counters.get(base) || 0) + 1; counters.set(base, n);
    const title = base.replace("{n}", String(n).padStart(2, "0"));
    const code = crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
    const { data: quiz, error } = await c.db.from("quiz_quizzes").insert({
      title, creator_telegram_id: c.tid, quiz_code: code, duration_seconds: Math.min(21600, Math.max(60, Math.round(num(m.minutes, qs.length * 0.6) * 60))),
      marks_per_question: 2, negative_marks: 0.5, shuffle_questions: false, shuffle_options: false, show_results: true, status: "draft",
      is_published: !!cat, category: cat, folder: where, kind: "mock",
    }).select("id,title,quiz_code").single();
    if (error) throw error;
    const rows = qs.map((q: any, i: number) => ({
      quiz_id: quiz.id, question_number: i + 1, question_en: String(q.question_en).slice(0, 5000), question_hi: q.question_hi || null,
      option_a: q.option_a, option_b: q.option_b, option_c: q.option_c, option_d: q.option_d, correct_answer: q.correct_answer,
      explanation_en: q.explanation_en || null, explanation_hi: q.explanation_hi || null, question_image_url: q.question_image_url || null,
      option_a_image_url: q.option_a_image_url || null, option_b_image_url: q.option_b_image_url || null, option_c_image_url: q.option_c_image_url || null,
      option_d_image_url: q.option_d_image_url || null, subject: q.subject || null, chapter: q.chapter || null, difficulty: q.difficulty || null,
      marks: 2, negative_marks: 0.5, time_limit_seconds: null,
    }));
    const { error: qe } = await c.db.from("quiz_questions").insert(rows);
    if (qe) { await c.db.from("quiz_quizzes").delete().eq("id", quiz.id); throw qe; }
    created.push({ id: quiz.id, title: quiz.title, code: quiz.quiz_code, count: rows.length, folder: where, minutes: Math.round(Number(m.minutes) || rows.length * 0.6) });
  }
  return json({ ok: true, created });
}

// ---------- entry ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") { // round profile picture for a leaderboard row: ?avatar=<signed token>
    const a = new URL(req.url).searchParams.get("avatar"), bt = (Deno.env.get("QUIZ_BOT_TOKEN") ?? "").trim();
    if (a && bt) return await avatarResponse(a, bt);
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const botToken = Deno.env.get("QUIZ_BOT_TOKEN");
    const ownerId = Deno.env.get("QUIZ_OWNER_ID");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!botToken || !ownerId || !supabaseUrl || !serviceKey) return json({ error: "Server secrets are not configured" }, 500);
    const user = await verifyTelegram(String(body.initData || ""), botToken);
    if (!user?.id) return json({ error: "Telegram authentication failed. Open the app from Telegram." }, 401);
    const c: Ctx = { db: createClient(supabaseUrl, serviceKey), user, tid: String(user.id), isOwner: String(user.id) === String(ownerId), botToken };
    switch (body.action || "create") { // no action = old create request, still works
      case "create": return await createQuiz(c, body, ownerId);
      case "list": return await listQuizzes(c, body);
      case "mine": return await myQuizzes(c);
      case "publish": return await publishQuiz(c, body);
      case "edit_quiz": return await editQuiz(c, body);
      case "create_mocks": return await createMocks(c, body);
      case "pause": return await pauseAttempt(c, body);
      case "close": return await closeQuiz(c, body);
      case "whoami": return json({ ok: true, is_owner: c.isOwner });
      case "send_template": return await sendTemplate(c, body);
      case "resume_list": return await resumeList(c);
      case "global_leaderboard": return await globalLeaderboard(c, body);
      case "delete": return await deleteQuiz(c, body);
      case "start": return await startAttempt(c, body);
      case "answer": return await saveAnswer(c, body);
      case "submit": return await submitAttempt(c, body);
      case "result": return await getResult(c, body);
      case "leaderboard": return await leaderboard(c, body);
      default: return json({ error: "Unknown action" }, 400);
    }
  } catch (e: any) {
    console.error(e);
    return json({ error: e?.message || "Unexpected server error" }, e instanceof HttpError ? e.status : 500);
  }
});
