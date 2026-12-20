// EDGE QUIZES - Telegram bot (webhook). Private-chat and group quizzes with native quiz polls.
// Deployed as the Supabase function "quiz-bot" (Verify JWT OFF) via a one-line import of this file.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const TOKEN = (Deno.env.get("QUIZ_BOT_TOKEN") ?? "").trim();
const VERSION = "v14";
const recent: string[] = []; // last few incoming updates, shown by ?check=1 (best effort, per server instance)
const SECRET = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("edgequiz:" + TOKEN))))
  .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48); // derived from the token, no separate secret to mismatch
const OWNER = String(Deno.env.get("QUIZ_OWNER_ID") ?? "");
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const MINI = Deno.env.get("MINI_APP_URL") ?? "https://itsaryan007-bot.github.io/success-offical/quiz/";
const SELF = `${SB_URL}/functions/v1/quiz-bot`;
const db = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

const KEYS = ["A", "B", "C", "D"];
const MEDALS = ["🥇", "🥈", "🥉"];
const DEFAULT_SECS = 30; // per question, unless the question sets its own time limit
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const num = (v: any, d: number) => (v === null || v === undefined || v === "" ? d : Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const fmtNum = (n: number) => String(Math.round(n * 100) / 100);
const fmtTime = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.round(Math.max(0, s)) % 60).padStart(2, "0")}`;
const nameOf = (u: any) => [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || String(u.id);
const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
};
const effMarks = (q: any, z: any) => num(q?.marks, num(z?.marks_per_question, 1));
const effNeg = (q: any, z: any) => num(q?.negative_marks, num(z?.negative_marks, 0));
// Same clock rules as the Mini App: a paused attempt keeps its remaining time.
const effStart = (a: any) => Date.parse(a.started_at) + (a.paused_at ? Date.now() - Date.parse(a.paused_at) : 0);
const attemptDeadline = (a: any, z: any) => (Number(z.duration_seconds) > 0 ? effStart(a) + Number(z.duration_seconds) * 1000 : null);

async function tg(method: string, params: Record<string, unknown>) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}
const say = (chat_id: number, text: string, extra: Record<string, unknown> = {}) =>
  tg("sendMessage", { chat_id, text: text.slice(0, 4000), parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...extra });

// ---------- quizzes ----------
async function findQuiz(code: string, userId: string) {
  const c = String(code || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!c) return null;
  const { data } = await db.from("quiz_quizzes").select("*").eq("quiz_code", c).maybeSingle();
  if (!data) return null;
  return data;
}

const clampSecs = (n: number) => clamp(Math.round(n), 5, 120);

async function cardContent(z: any, isPrivate: boolean, secs: number) {
  const code = z.quiz_code;
  if (z.is_closed) {
    return { text: `🎯 <b>${esc(z.title)}</b>\n🔒 This quiz is closed.`, kb: [[{ text: "🏆 Leaderboard", callback_data: `lb:${code}` }]] };
  }
  const { count } = await db.from("quiz_questions").select("id", { count: "exact", head: true }).eq("quiz_id", z.id);
  const timer = secs ? `${secs}s for every question` : `${DEFAULT_SECS}s per question (or the question's own time)`;
  const text = `🎯 <b>${esc(z.title)}</b>\n${count ?? 0} questions · +${fmtNum(num(z.marks_per_question, 1))} / −${fmtNum(num(z.negative_marks, 0))} marking\n⏱ ${timer}`;
  const base = secs || DEFAULT_SECS;
  const timerRow = [
    { text: "➖ 5s", callback_data: `tm:${code}:${clampSecs(base - 5)}` },
    { text: `⏱ ${secs ? secs + "s" : "Auto"}`, callback_data: "noop" },
    { text: "➕ 5s", callback_data: `tm:${code}:${clampSecs(base + 5)}` },
  ];
  const kb = isPrivate
    ? [timerRow, [{ text: "▶️ Play here in chat", callback_data: `pc:${code}:${secs}` }],
       [{ text: "📱 Open in Mini App", web_app: { url: `${MINI}?code=${code}` } }]]
    : [timerRow, [{ text: "▶️ Start quiz", callback_data: `gs:${code}:${secs}` }]];
  return { text, kb };
}

async function sendCard(chatId: number, isPrivate: boolean, z: any, secs = 0) {
  const { text, kb } = await cardContent(z, isPrivate, secs);
  await say(chatId, text, { reply_markup: { inline_keyboard: kb } });
}

// In a group only that group's results are shown; in private chat the overall board is shown.
async function sendLeaderboard(chatId: number, z: any, groupOnly = false) {
  if (!z.show_results) { await say(chatId, "🔒 Results are hidden for this quiz."); return; }
  let q = db.from("quiz_attempts").select("telegram_id,display_name,score,time_taken_seconds")
    .eq("quiz_id", String(z.id)).eq("status", "submitted");
  if (groupOnly) q = q.eq("chat_id", chatId);
  const { data } = await q.order("score", { ascending: false }).order("time_taken_seconds", { ascending: true }).limit(1000);
  const seen = new Set<string>();
  const rows: any[] = [];
  for (const r of data || []) { if (seen.has(r.telegram_id)) continue; seen.add(r.telegram_id); rows.push(r); }
  if (!rows.length) { await say(chatId, `🏆 <b>${esc(z.title)}</b>\n\n${groupOnly ? "No results in this group yet." : "No results yet. Be the first!"}`); return; }
  const lines = rows.slice(0, 10).map((r, i) =>
    `${MEDALS[i] ?? `${i + 1}.`} ${esc(r.display_name || "Learner")} — ${fmtNum(Number(r.score))} · ${fmtTime(r.time_taken_seconds ?? 0)}`);
  await say(chatId, `🏆 <b>${esc(z.title)}</b>\n${groupOnly ? "This group's leaderboard" : "Best attempt per learner"}\n\n${lines.join("\n")}`);
}

// Clean-up: close sessions stuck for 3+ hours, delete finished sessions older than 3 days (polls/answers go with them).
async function cleanup() {
  const stuck = await db.from("quiz_bot_sessions").update({ status: "finished", finished_at: new Date().toISOString() })
    .eq("status", "running").lt("started_at", new Date(Date.now() - 3 * 3600e3).toISOString()).select("id");
  const old = await db.from("quiz_bot_sessions").delete()
    .in("status", ["finished", "paused"]).lt("started_at", new Date(Date.now() - 3 * 86400e3).toISOString()).select("id");
  return { stuck_sessions_closed: stuck.data?.length ?? 0, old_sessions_deleted: old.data?.length ?? 0 };
}

// ---------- sessions ----------
async function runningSession(chatId: number) {
  const since = new Date(Date.now() - 2 * 3600e3).toISOString();
  const { data } = await db.from("quiz_bot_sessions").select("*").eq("chat_id", chatId).eq("status", "running")
    .gte("started_at", since).order("started_at", { ascending: false }).limit(1);
  return data?.[0] ?? null;
}

// A private-chat quiz is a normal attempt in quiz_attempts / quiz_answers, so the Mini App and the bot share one data set.
async function openAttempt(userId: string, quizId: any) {
  const { data } = await db.from("quiz_attempts").select("*").eq("quiz_id", String(quizId)).eq("telegram_id", userId)
    .eq("status", "in_progress").order("started_at", { ascending: false }).limit(1);
  return data?.[0] ?? null;
}
async function unpause(a: any) {
  if (!a.paused_at) return a;
  const ns = new Date(effStart(a)).toISOString();
  await db.from("quiz_attempts").update({ started_at: ns, paused_at: null }).eq("id", a.id);
  return { ...a, started_at: ns, paused_at: null };
}
async function newAttempt(z: any, userId: string, name: string) {
  const { data: qs } = await db.from("quiz_questions").select("id").eq("quiz_id", z.id).order("question_number");
  const ids = (qs || []).map((q: any) => String(q.id));
  if (!ids.length) return null;
  const layout = { q: z.shuffle_questions ? shuffle(ids) : ids, o: Object.fromEntries(ids.map((id) => [id, z.shuffle_options ? shuffle(KEYS) : KEYS])) };
  const { data, error } = await db.from("quiz_attempts").insert({ quiz_id: String(z.id), telegram_id: userId, display_name: name, source: "bot", layout }).select("*").single();
  if (error) throw error;
  return data;
}
async function finalizeAttempt(a: any, z: any) {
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
    if (s === q.correct_answer) { correct++; score += m; rows.push({ attempt_id: a.id, question_id: String(q.id), selected_option: s, is_correct: true, marks_awarded: m }); }
    else { wrong++; score -= n; rows.push({ attempt_id: a.id, question_id: String(q.id), selected_option: s, is_correct: false, marks_awarded: -n }); }
  }
  if (rows.length) await db.from("quiz_answers").upsert(rows, { onConflict: "attempt_id,question_id" });
  const dl = attemptDeadline(a, z);
  const end = Math.min(Date.now(), dl ?? Infinity);
  const { data: upd } = await db.from("quiz_attempts").update({
    status: "submitted", submitted_at: new Date(end).toISOString(), score: Math.round(score * 100) / 100, total_marks: Math.round(total * 100) / 100,
    correct_count: correct, wrong_count: wrong, unanswered_count: unanswered, time_taken_seconds: Math.max(0, Math.round((end - effStart(a)) / 1000)),
  }).eq("id", a.id).eq("status", "in_progress").select("*").maybeSingle();
  return upd || (await db.from("quiz_attempts").select("*").eq("id", a.id).single()).data;
}
async function showAttemptResult(chatId: number, a: any, z: any) {
  if (!z.show_results) { await say(chatId, `✅ <b>Submitted.</b>\n${esc(z.title)}\nResults are hidden for this quiz.`); return; }
  await say(chatId, `🏁 <b>Quiz finished!</b>\n${esc(z.title)}\n\n<b>Score: ${fmtNum(Number(a.score))} / ${fmtNum(Number(a.total_marks))}</b>\n✅ ${a.correct_count} correct · ❌ ${a.wrong_count} wrong · ⏭ ${a.unanswered_count} skipped\n⏱ ${fmtTime(a.time_taken_seconds ?? 0)}`,
    { reply_markup: { inline_keyboard: [[{ text: "📱 Review in Mini App", web_app: { url: `${MINI}?result=${a.id}` } }], [{ text: "🏆 Leaderboard", callback_data: `lb:${z.quiz_code}` }]] } });
}
async function startPrivate(chatId: number, userId: string, z: any, secs: number, displayName: string, existing: any = null) {
  let a = existing ?? (await openAttempt(userId, z.id));
  let resumed = false;
  if (a) {
    a = await unpause(a);
    resumed = true;
    const dl = attemptDeadline(a, z);
    if (dl !== null && Date.now() > dl) { await showAttemptResult(chatId, await finalizeAttempt(a, z), z); return; } // time ran out while away
  } else {
    a = await newAttempt(z, userId, displayName);
    if (!a) { await say(chatId, "This quiz has no questions."); return; }
  }
  const { data: ans } = await db.from("quiz_answers").select("question_id").eq("attempt_id", a.id);
  const done = new Set((ans || []).map((r: any) => String(r.question_id)));
  const order: string[] = (a.layout?.q ?? []).map(String);
  const first = order.findIndex((id) => !done.has(id));
  if (first < 0) { await showAttemptResult(chatId, await finalizeAttempt(a, z), z); return; }
  const { data: s, error } = await db.from("quiz_bot_sessions").insert({
    quiz_id: String(z.id), quiz_code: z.quiz_code, title: z.title, chat_id: chatId, chat_type: "private", started_by: userId,
    q_order: order, option_shuffle: false, total: order.length, idx: first - 1, secs_override: secs || null, attempt_id: a.id,
  }).select("*").single();
  if (error) throw error;
  await say(chatId, resumed
    ? `▶️ Resuming <b>${esc(z.title)}</b> from question ${first + 1} of ${order.length}.\nSend /pause to pause any time.`
    : `🎯 <b>${esc(z.title)}</b> starts in 5 seconds…\n${order.length} questions. ${secs ? `${secs}s per question. ` : ""}Send /pause to pause any time.`);
  await sleep(resumed ? 2000 : 5000);
  await sendQuestion(s, first);
}

async function startSession(chatId: number, chatType: string, userId: string, z: any, secs = 0, displayName = "Learner") {
  if (z.is_closed) { await say(chatId, "🔒 This quiz is closed."); return; }
  cleanup().catch(() => {});
  await db.from("quiz_bot_sessions").update({ status: "finished", finished_at: new Date().toISOString(), current_poll_id: null })
    .eq("chat_id", chatId).eq("status", "running");
  if (chatType === "private") { await startPrivate(chatId, userId, z, secs, displayName); return; }
  const { data: qs } = await db.from("quiz_questions").select("id").eq("quiz_id", z.id).order("question_number");
  const ids = (qs || []).map((q: any) => String(q.id));
  if (!ids.length) { await say(chatId, "This quiz has no questions."); return; }
  const { data: s, error } = await db.from("quiz_bot_sessions").insert({
    quiz_id: String(z.id), quiz_code: z.quiz_code, title: z.title, chat_id: chatId, chat_type: chatType, started_by: userId,
    q_order: z.shuffle_questions ? shuffle(ids) : ids, option_shuffle: !!z.shuffle_options, total: ids.length, secs_override: secs || null,
  }).select("*").single();
  if (error) throw error;
  await say(chatId, `🎯 <b>${esc(z.title)}</b> starts in 5 seconds…\n${ids.length} questions. ${secs ? `${secs}s per question. ` : ""}Answer each poll before the timer ends.`);
  await sleep(5000);
  await sendQuestion(s, 0);
}

async function sendQuestion(s: any, i: number) {
  try {
    await sendQuestionInner(s, i);
  } catch (e) {
    console.error(e);
    const why = esc(String((e as any)?.message ?? e).slice(0, 300));
    const posted = await say(s.chat_id, `⚠️ Could not send question ${i + 1}: ${why}`).then(() => true).catch(() => false);
    if (!posted && s.started_by) await say(Number(s.started_by), `⚠️ Could not send question ${i + 1} in your group: ${why}`).catch(() => {});
    await finishSession(s).catch(() => {});
  }
}

async function sendQuestionInner(s: any, i: number) {
  const qid = s.q_order[i];
  const { data: q } = await db.from("quiz_questions").select("*").eq("id", qid).single();
  if (!q) { await finishSession(s); return; }
  const n = i + 1;
  let keys: string[] = s.option_shuffle ? shuffle(KEYS) : KEYS;
  if (s.attempt_id) {
    const { data: at } = await db.from("quiz_attempts").select("layout").eq("id", s.attempt_id).maybeSingle();
    keys = at?.layout?.o?.[String(qid)] ?? KEYS;
  }
  const options = keys.map((k) => String(q["option_" + k.toLowerCase()] ?? "").slice(0, 100) || "-");
  const correct = keys.indexOf(q.correct_answer);
  const secs = s.secs_override ? clampSecs(s.secs_override) : clamp(Math.round(num(q.time_limit_seconds, DEFAULT_SECS)), 5, 120);
  const full = `Q${n}/${s.total}. ${q.question_en}`;
  let pollQuestion = full;
  if (full.length > 300 || q.question_hi || q.question_image_url) { // long / Hindi / image questions go in a message first
    const body = `<b>Q${n}/${s.total}</b>\n${esc(q.question_en)}${q.question_hi ? `\n\n${esc(q.question_hi)}` : ""}`;
    let sent = false;
    if (/^https?:\/\//i.test(q.question_image_url || "")) {
      try {
        await tg("sendPhoto", { chat_id: s.chat_id, photo: q.question_image_url, parse_mode: "HTML", caption: body.length <= 1000 ? body : `<b>Q${n}/${s.total}</b>` });
        sent = body.length <= 1000;
        if (!sent) await say(s.chat_id, body);
        sent = true;
      } catch (_) { sent = false; }
    }
    if (!sent) await say(s.chat_id, body);
    pollQuestion = `Q${n}/${s.total} — choose the correct answer`;
  }
  const explanation = q.explanation_en ? String(q.explanation_en).replace(/\s*\n+\s*/g, " ").trim().slice(0, 200) : undefined;
  const poll = await tg("sendPoll", {
    chat_id: s.chat_id, question: pollQuestion, options, type: "quiz", is_anonymous: false,
    correct_option_id: correct, explanation, open_period: secs,
  });
  const pollId = poll.poll.id;
  await db.from("quiz_bot_polls").insert({ poll_id: pollId, session_id: s.id, question_id: String(qid), q_index: i, correct_option: correct });
  await db.from("quiz_bot_sessions").update({ idx: i, current_poll_id: pollId, current_msg_id: poll.message_id }).eq("id", s.id);
  // Serverless: wake up again when the timer ends and move to the next question.
  const wake = (async () => {
    await sleep((secs + 2) * 1000);
    await fetch(SELF, { method: "POST", headers: { "Content-Type": "application/json", "x-tick-secret": SECRET },
      body: JSON.stringify({ tick: { session_id: s.id, poll_id: pollId } }) }).catch(() => {});
  })();
  (globalThis as any).EdgeRuntime?.waitUntil?.(wake);
}

// Only one caller can "claim" the current poll, so timer, close event and private answers never double-advance.
async function advance(sessionId: string, pollId: string, delayMs = 0) {
  const { data } = await db.from("quiz_bot_sessions").update({ current_poll_id: null })
    .eq("id", sessionId).eq("current_poll_id", pollId).eq("status", "running").select("*");
  const s = data?.[0];
  if (!s) return;
  if (delayMs) await sleep(delayMs);
  if (s.idx + 1 >= s.total) await finishSession(s);
  else await sendQuestion(s, s.idx + 1);
}

async function finishSession(s: any) {
  await db.from("quiz_bot_sessions").update({ status: "finished", finished_at: new Date().toISOString(), current_poll_id: null }).eq("id", s.id);
  if (s.attempt_id) { // private quiz: submit the shared attempt and show the result
    const { data: z } = await db.from("quiz_quizzes").select("*").eq("id", s.quiz_id).maybeSingle();
    const { data: a } = await db.from("quiz_attempts").select("*").eq("id", s.attempt_id).maybeSingle();
    if (z && a) await showAttemptResult(s.chat_id, await finalizeAttempt(a, z), z);
    return;
  }
  const { data: z } = await db.from("quiz_quizzes").select("*").eq("id", s.quiz_id).maybeSingle();
  const { data: qs } = await db.from("quiz_questions").select("id,marks,negative_marks").eq("quiz_id", s.quiz_id);
  const { data: ans } = await db.from("quiz_bot_answers").select("*").eq("session_id", s.id);
  const { data: polls } = await db.from("quiz_bot_polls").select("question_id,opened_at").eq("session_id", s.id);
  const qm = new Map<string, any>((qs || []).map((q: any) => [String(q.id), q]));
  const opened = new Map<string, number>((polls || []).map((p: any) => [p.question_id, Date.parse(p.opened_at)]));
  const asked: string[] = (s.q_order as string[]).slice(0, Math.max(0, s.idx + 1));
  const totalMarks = asked.reduce((t, id) => t + effMarks(qm.get(id), z), 0);

  const users = new Map<string, any>();
  for (const a of ans || []) {
    const u = users.get(a.user_id) ?? { id: a.user_id, name: a.display_name, score: 0, correct: 0, wrong: 0, time: 0 };
    const q = qm.get(a.question_id);
    if (a.is_correct) { u.correct++; u.score += effMarks(q, z); } else { u.wrong++; u.score -= effNeg(q, z); }
    u.time += Math.max(0, (Date.parse(a.answered_at) - (opened.get(a.question_id) ?? Date.parse(a.answered_at))) / 1000);
    users.set(a.user_id, u);
  }
  const board = [...users.values()].sort((a, b) => b.score - a.score || a.time - b.time);
  if (board.length) { // same table the Mini App reads, so one leaderboard covers all three formats
    await db.from("quiz_attempts").insert(board.map((u) => ({
      quiz_id: String(s.quiz_id), telegram_id: u.id, display_name: u.name, status: "submitted", layout: {},
      started_at: s.started_at, submitted_at: new Date().toISOString(), score: Math.round(u.score * 100) / 100,
      total_marks: Math.round(totalMarks * 100) / 100, correct_count: u.correct, wrong_count: u.wrong,
      unanswered_count: Math.max(0, asked.length - u.correct - u.wrong), time_taken_seconds: Math.round(u.time),
      source: s.chat_type === "private" ? "bot" : "group", chat_id: s.chat_type === "private" ? null : s.chat_id,
    })));
  }
  const code = s.quiz_code;
  if (s.chat_type === "private") {
    const me = board[0];
    const text = me
      ? `🏁 <b>Quiz finished!</b>\n${esc(s.title)}\n\n<b>Score: ${fmtNum(me.score)} / ${fmtNum(totalMarks)}</b>\n✅ ${me.correct} correct · ❌ ${me.wrong} wrong · ⏭ ${Math.max(0, asked.length - me.correct - me.wrong)} skipped\n⏱ ${fmtTime(me.time)}`
      : `🏁 <b>Quiz finished!</b>\nYou did not answer any question.`;
    await say(s.chat_id, text, { reply_markup: { inline_keyboard: [
      [{ text: "📱 Review in Mini App", web_app: { url: `${MINI}?code=${code}` } }],
      [{ text: "🏆 Leaderboard", callback_data: `lb:${code}` }]] } });
  } else {
    const lines = board.slice(0, 10).map((u, i) =>
      `${MEDALS[i] ?? `${i + 1}.`} ${esc(u.name)} — ${fmtNum(u.score)}/${fmtNum(totalMarks)} (✅${u.correct} ❌${u.wrong}) · ${fmtTime(u.time)}`);
    await say(s.chat_id, `🏁 <b>Quiz finished!</b>\n${esc(s.title)}\n\n${lines.join("\n") || "No one answered."}`,
      { reply_markup: { inline_keyboard: [[{ text: "🏆 Group leaderboard", callback_data: `lb:${code}` }]] } });
  }
}

// ---------- Telegram updates ----------
async function isAdmin(chatId: number, chatType: string, userId: string) {
  if (chatType === "private" || userId === OWNER || userId === "anonymous-admin") return true;
  try {
    const m = await tg("getChatMember", { chat_id: chatId, user_id: Number(userId) });
    return m.status === "creator" || m.status === "administrator";
  } catch (_) { return false; }
}

const HELP = "📖 <b>Commands</b>\n\n▶️ <b>Open a quiz</b>\n• Open a quiz link, or\n• Send the quiz code in this chat, or use /quiz CODE\nNeed a quiz code? Visit the Mini App 📱\n\n👤 <b>In this chat</b>\n/create – make a quiz (opens the Mini App)\n/pause – pause your quiz (the timer stops too)\n/resume – continue where you stopped\n/stop – stop and submit the quiz\n/leaderboard CODE – top scores\n\n👥 <b>In groups</b>\n/quiz CODE – open a quiz (admins tap ▶️ Start)\n/time 30 – change the timer (admins), /time auto to reset\n/stop – stop the quiz (admins)\n/leaderboard CODE – this group's top scores\n\n📱 Anything you attempt here also shows up in the\nMini App, with review and leaderboard.";
const startText = (name: string) => `🎯 <b>Welcome to EDGE QUIZES!</b> 🚀
Think · Solve · Grow

Hi ${esc(name)}! Here is what I can do:

✨ Create quizzes from Excel or TXT files
▶️ Play solo in this chat or compete in groups
⚙️ Set timers, shuffles and result visibility
📊 Review every answer after each quiz
🏆 Quiz, group and overall leaderboards
⏸ Pause here, continue in the Mini App

Send a quiz code or open a quiz link to begin.
Use /create to make a quiz or /help for all commands.`;
const START_GROUP = "Send /quiz CODE to open a quiz. Admins tap ▶️ Start.\nAll commands: /help";
const NEED_CODE = "Send the quiz code after the command, like /quiz ABC123.\nNeed a quiz code? Visit the Mini App 📱";
const CREATE_TEXT = "➕ <b>Create a quiz</b>\n\n1. Open the <b>Create</b> tab in the Mini App\n2. Add a title and set the time per question\n3. Import your questions from an Excel or TXT file (templates are in the same tab)\n\nYou get the quiz code and the bot and group links as soon as it is created.";
const MINI_CREATE_BTN = { inline_keyboard: [[{ text: "➕ Open Create tab", web_app: { url: `${MINI}?tab=create` } }]] };
const MINI_BTN = { inline_keyboard: [[{ text: "📱 Open Mini App", web_app: { url: MINI } }]] };

async function onMessage(msg: any) {
  const chat = msg.chat, from = msg.from;
  // An anonymous group admin posts as "GroupAnonymousBot" with sender_chat = the group itself. Telegram only lets admins do that.
  const anon = from?.username === "GroupAnonymousBot" && msg.sender_chat?.id === chat.id;
  if (!anon && (!from || from.is_bot)) return;
  const uid = anon ? "anonymous-admin" : String(from.id), isPrivate = chat.type === "private";
  const text = String(msg.text || "").trim();
  if (!text) return;
  if (!text.startsWith("/")) {
    if (!isPrivate) return;
    const z = await findQuiz(text, uid);
    if (z) await sendCard(chat.id, true, z); else await say(chat.id, "❌ I could not find a quiz with that code. Check the code or open a quiz link.\nNeed a quiz code? Visit the Mini App 📱\nAll commands: /help", { reply_markup: MINI_BTN });
    return;
  }
  const [rawCmd, ...rest] = text.split(/\s+/);
  const cmd = rawCmd.split("@")[0].toLowerCase();
  const arg = rest.join(" ").replace(/^quiz_/i, "");
  switch (cmd) {
    case "/start": case "/quiz": case "/play": {
      if (!arg) {
        if (!isPrivate) { await say(chat.id, cmd === "/start" ? START_GROUP : NEED_CODE); return; }
        await say(chat.id, cmd === "/start" ? startText(from?.first_name || "there") : NEED_CODE, { reply_markup: MINI_BTN });
        return;
      }
      const z = await findQuiz(arg, uid);
      if (!z) { await say(chat.id, "❌ Quiz not found. Check the code."); return; }
      await sendCard(chat.id, isPrivate, z);
      return;
    }
    case "/create": {
      if (!isPrivate) { await say(chat.id, "Quizzes are created in the Mini App. Open the bot in a private chat and send /create."); return; }
      await say(chat.id, CREATE_TEXT, { reply_markup: MINI_CREATE_BTN });
      return;
    }
    case "/help": {
      await say(chat.id, HELP, isPrivate ? { reply_markup: MINI_BTN } : {});
      return;
    }
    case "/leaderboard": case "/top": {
      const z = await findQuiz(arg, uid);
      if (!z) { await say(chat.id, "Usage: /leaderboard CODE"); return; }
      await sendLeaderboard(chat.id, z, !isPrivate);
      return;
    }
    case "/time": {
      const s = await runningSession(chat.id);
      if (!s) { await say(chat.id, "No quiz is running here."); return; }
      if (!(await isAdmin(chat.id, chat.type, uid))) { await say(chat.id, "Only group admins can change the timer."); return; }
      const n = /^auto$/i.test(arg) ? 0 : Number(arg);
      if (!Number.isFinite(n) || (n !== 0 && (n < 5 || n > 120))) { await say(chat.id, "Usage: /time 30 (5 to 120 seconds) or /time auto"); return; }
      await db.from("quiz_bot_sessions").update({ secs_override: n || null }).eq("id", s.id);
      await say(chat.id, n ? `⏱ Timer set to <b>${n}s</b> per question, from the next question.` : "⏱ Timer is back to automatic.");
      return;
    }
    case "/pause": {
      if (!isPrivate) { await say(chat.id, "⏸ Pause works in your private chat with the bot."); return; }
      const s = await runningSession(chat.id);
      if (!s?.attempt_id) { await say(chat.id, "No quiz is running right now."); return; }
      await db.from("quiz_bot_sessions").update({ status: "paused", current_poll_id: null }).eq("id", s.id);
      await db.from("quiz_attempts").update({ paused_at: new Date().toISOString() }).eq("id", s.attempt_id);
      if (s.current_msg_id) await tg("stopPoll", { chat_id: chat.id, message_id: s.current_msg_id }).catch(() => {});
      await say(chat.id, "⏸ <b>Quiz paused.</b> Your time is stopped.\nSend /resume to continue here, or open the quiz in the Mini App.");
      return;
    }
    case "/resume": {
      if (!isPrivate) { await say(chat.id, "▶️ Resume works in your private chat with the bot."); return; }
      if (await runningSession(chat.id)) { await say(chat.id, "A quiz is already running. Send /pause to pause it."); return; }
      const { data: ats } = await db.from("quiz_attempts").select("*").eq("telegram_id", uid).eq("status", "in_progress").order("started_at", { ascending: false }).limit(1);
      const at = ats?.[0];
      if (!at) { await say(chat.id, "You have no paused quiz."); return; }
      const { data: zq } = await db.from("quiz_quizzes").select("*").eq("id", at.quiz_id).maybeSingle();
      if (!zq) { await say(chat.id, "That quiz no longer exists."); return; }
      if (zq.is_closed && String(zq.creator_telegram_id) !== uid && uid !== OWNER) { await say(chat.id, "🔒 This quiz is closed."); return; }
      await startPrivate(chat.id, uid, zq, 0, nameOf(from), at);
      return;
    }
    case "/stop": {
      const s = await runningSession(chat.id);
      if (!s) { await say(chat.id, "No quiz is running here."); return; }
      if (!(await isAdmin(chat.id, chat.type, uid))) { await say(chat.id, "Only group admins can stop the quiz."); return; }
      if (s.current_msg_id) await tg("stopPoll", { chat_id: chat.id, message_id: s.current_msg_id }).catch(() => {});
      await say(chat.id, "🛑 Quiz stopped.");
      await finishSession(s);
      return;
    }
    default:
      if (isPrivate) await say(chat.id, "I do not know that command. Send /help to see all commands.");
  }
}

async function onMyChatMember(u: any) {
  const chat = u.chat, st = u.new_chat_member?.status;
  if (chat?.type === "private" || !["member", "administrator"].includes(st)) return;
  await say(chat.id, "👋 <b>EDGE QUIZES bot is ready in this group.</b>\n\nTo start a quiz send: <code>/quiz CODE</code>\n(use the quiz code or the group link from the Library). Group admins press ▶️ Start.\n\nTip: make me an admin so polls and results work smoothly.");
}

async function onCallback(cb: any) {
  const chat = cb.message?.chat, from = cb.from;
  const [kind, code, extra] = String(cb.data || "").split(":");
  const answer = (text?: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: !!text }).catch(() => {});
  if (kind === "noop" || !chat) { await answer(); return; }
  const uid = String(from.id), isPrivate = chat.type === "private";
  const z = await findQuiz(code, uid);
  if (!z) { await answer("Quiz not found."); return; }
  const n = Number(extra), secs = n > 0 ? clampSecs(n) : 0;
  if (kind === "lb") { await answer(); await sendLeaderboard(chat.id, z, !isPrivate); return; }
  if (kind === "tm") { // timer buttons on the quiz card
    if (!(await isAdmin(chat.id, chat.type, uid))) { await answer("Only group admins can change the timer."); return; }
    await answer();
    const { text, kb } = await cardContent(z, isPrivate, secs);
    await tg("editMessageText", { chat_id: chat.id, message_id: cb.message.message_id, text, parse_mode: "HTML",
      link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: kb } }).catch(() => {});
    return;
  }
  if (z.is_closed && (kind === "pc" || kind === "gs")) { await answer("🔒 This quiz is closed."); return; }
  if (kind === "pc" && isPrivate) { await answer(); await startSession(chat.id, chat.type, uid, z, secs, nameOf(from)); return; }
  if (kind === "gs" && !isPrivate) {
    if (!(await isAdmin(chat.id, chat.type, uid))) { await answer("Only group admins can start the quiz."); return; }
    if (await runningSession(chat.id)) { await answer("A quiz is already running here. Admins can use /stop."); return; }
    await answer();
    await startSession(chat.id, chat.type, uid, z, secs);
    return;
  }
  await answer();
}

async function onPollAnswer(pa: any) {
  if (!pa.option_ids?.length || !pa.user) return;
  const { data: p } = await db.from("quiz_bot_polls").select("*").eq("poll_id", pa.poll_id).maybeSingle();
  if (!p) return;
  const { data: s } = await db.from("quiz_bot_sessions").select("chat_type,attempt_id").eq("id", p.session_id).maybeSingle();
  if (s?.attempt_id) {
    const { data: at } = await db.from("quiz_attempts").select("layout").eq("id", s.attempt_id).maybeSingle();
    const key = at?.layout?.o?.[p.question_id]?.[pa.option_ids[0]];
    if (key) await db.from("quiz_answers").upsert({ attempt_id: s.attempt_id, question_id: p.question_id, selected_option: key }, { onConflict: "attempt_id,question_id", ignoreDuplicates: true });
  } else {
    await db.from("quiz_bot_answers").upsert({
      session_id: p.session_id, user_id: String(pa.user.id), display_name: nameOf(pa.user), question_id: p.question_id,
      selected_option: pa.option_ids[0], is_correct: pa.option_ids[0] === p.correct_option,
    }, { onConflict: "session_id,user_id,question_id", ignoreDuplicates: true });
  }
  if (s?.chat_type === "private") await advance(p.session_id, pa.poll_id, 1500); // private: next question right after answering
}

async function onPoll(poll: any) {
  if (!poll.is_closed) return;
  const { data: p } = await db.from("quiz_bot_polls").select("session_id").eq("poll_id", poll.id).maybeSingle();
  if (p) await advance(p.session_id, poll.id);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    const q = new URL(req.url).searchParams;
    const json = (o: unknown) => new Response(JSON.stringify(o, null, 2), { headers: { "Content-Type": "application/json" } });
    if (!TOKEN) return json({ version: VERSION, error: "QUIZ_BOT_TOKEN secret is empty or missing" });
    if (q.get("setup")) { // connects Telegram to this function with the right secret; harmless to open again
      const r = await fetch(`https://api.telegram.org/bot${TOKEN}/setWebhook`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: SELF, secret_token: SECRET, drop_pending_updates: true,
          allowed_updates: ["message", "callback_query", "poll", "poll_answer", "my_chat_member"] }),
      });
      return json({ version: VERSION, telegram_says: await r.json() });
    }
    if (q.get("cleanup")) return json({ version: VERSION, ...(await cleanup()) });
    if (q.get("check")) { // health check, shows no secrets
      const out: Record<string, unknown> = { version: VERSION, owner_set: !!OWNER, supabase_url_set: !!SB_URL };
      try {
        const me = await tg("getMe", {});
        out.bot = "@" + me.username; out.can_read_all_group_messages = me.can_read_all_group_messages; out.can_join_groups = me.can_join_groups;
      } catch (e) { out.bot_error = String((e as any)?.message ?? e); }
      try {
        const w = await tg("getWebhookInfo", {});
        out.webhook_url = w.url; out.pending_updates = w.pending_update_count; out.last_error = w.last_error_message ?? null;
      } catch (e) { out.webhook_error = String((e as any)?.message ?? e); }
      try { const { error } = await db.from("quiz_bot_sessions").select("id").limit(1); out.database = error ? "ERROR: " + error.message : "ok"; }
      catch (e) { out.database = "ERROR: " + String((e as any)?.message ?? e); }
      out.recent_updates = recent;
      return json(out);
    }
    return new Response(`quiz-bot ${VERSION} is running. Open ?setup=1 to connect Telegram, ?check=1 to test.`);
  }
  if (!TOKEN || !SECRET) return new Response("not configured", { status: 500 });
  const sent = (req.headers.get("x-telegram-bot-api-secret-token") ?? req.headers.get("x-tick-secret") ?? "").trim();
  if (sent !== SECRET) {
    // lengths only (never the secret): 0 = Telegram sent no secret, different numbers = extra/missing characters
    console.warn(`403 secret mismatch: received length ${sent.length}, configured length ${SECRET.length}`);
    return new Response("forbidden", { status: 403 });
  }
  let update: any;
  try { update = await req.json(); } catch { return new Response("bad request", { status: 400 }); }
  try {
    const m = update.message ?? update.callback_query?.message ?? update.my_chat_member;
    recent.push(`${new Date().toISOString().slice(11, 19)} ${Object.keys(update).filter((k) => k !== "update_id")[0]} ${m?.chat?.type ?? ""} ${String(update.message?.text ?? update.callback_query?.data ?? "").slice(0, 30)}`);
    if (recent.length > 15) recent.shift();
    console.log(JSON.stringify({ update: Object.keys(update).filter((k) => k !== "update_id")[0], chat: m?.chat?.type, text: String(update.message?.text ?? update.callback_query?.data ?? "").slice(0, 40) }));
    if (update.tick) await advance(update.tick.session_id, update.tick.poll_id);
    else if (update.my_chat_member) await onMyChatMember(update.my_chat_member);
    else if (update.message) await onMessage(update.message);
    else if (update.callback_query) await onCallback(update.callback_query);
    else if (update.poll_answer) await onPollAnswer(update.poll_answer);
    else if (update.poll) await onPoll(update.poll);
  } catch (e) {
    console.error(e); // always answer 200 so Telegram does not keep retrying the same update
    const chatId = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
    const userId = update.message?.from?.id ?? update.callback_query?.from?.id;
    const why = esc(String((e as any)?.message ?? e).slice(0, 300));
    const posted = chatId ? await say(chatId, `⚠️ Something went wrong: ${why}`).then(() => true).catch(() => false) : false;
    if (!posted && userId) await say(userId, `⚠️ I could not reply in your group (chat ${chatId}). Reason: ${why}`).catch(() => {});
  }
  return new Response("ok");
});
