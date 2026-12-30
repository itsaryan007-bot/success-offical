// EDGE QUIZES - Telegram bot (webhook). Private-chat and group quizzes with native quiz polls.
// Deployed as the Supabase function "quiz-bot" (Verify JWT OFF) via a one-line import of this file.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const TOKEN = (Deno.env.get("QUIZ_BOT_TOKEN") ?? "").trim();
const VERSION = "v20";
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
async function quizSecsOf(z: any) { // the time per question stored with the quiz (set in Create or Edit)
  const own = (await db.from("quiz_questions").select("time_limit_seconds").eq("quiz_id", z.id).limit(1)).data?.[0]?.time_limit_seconds;
  return own ? clampSecs(own) : DEFAULT_SECS;
}

async function cardContent(z: any, isPrivate: boolean, secs: number) {
  const code = z.quiz_code;
  if (z.is_closed) {
    return { text: `🎯 <b>${esc(z.title)}</b>\n🔒 This quiz is closed.`, kb: [[{ text: "🏆 Leaderboard", callback_data: `lb:${code}` }]] };
  }
  if (z.kind === "mock") { // a mock has one total timer and many sections: it runs only in the Mini App
    const t = `🧪 <b>${esc(z.title)}</b>\nThis is a full mock test with one total timer. It runs only in the Mini App.`;
    return { text: t, kb: [[isPrivate ? { text: "📱 Open in Mini App", web_app: { url: `${MINI}?code=${code}` } } : { text: "📱 Open in the bot", url: `https://t.me/EdgeQuiz_bot?start=${code}` }]] };
  }
  const { count } = await db.from("quiz_questions").select("id", { count: "exact", head: true }).eq("quiz_id", z.id);
  const own = (await db.from("quiz_questions").select("time_limit_seconds").eq("quiz_id", z.id).limit(1)).data?.[0]?.time_limit_seconds;
  const quizSecs = own ? clampSecs(own) : DEFAULT_SECS; // the time set when the quiz was created or edited
  const timer = secs ? `${secs}s for every question` : `${quizSecs}s per question`;
  const text = `🎯 <b>${esc(z.title)}</b>\n${count ?? 0} questions · +${fmtNum(num(z.marks_per_question, 1))} / −${fmtNum(num(z.negative_marks, 0))} marking\n⏱ ${timer}`;
  const base = secs || quizSecs;
  const timerRow = [
    { text: "➖ 5s", callback_data: `tm:${code}:${clampSecs(base - 5)}` },
    { text: `⏱ ${secs ? secs : quizSecs}s`, callback_data: "noop" },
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
    : `🎯 <b>${esc(z.title)}</b> starts in 5 seconds…\n${order.length} questions · ${secs || await quizSecsOf(z)}s per question.\nSend /pause to pause any time.`);
  await sleep(resumed ? 2000 : 5000);
  await sendQuestion(s, first);
}

async function startSession(chatId: number, chatType: string, userId: string, z: any, secs = 0, displayName = "Learner") {
  if (z.is_closed) { await say(chatId, "🔒 This quiz is closed."); return; }
  if (z.kind === "mock") { await say(chatId, "🧪 Mock tests run only in the Mini App.", { reply_markup: MINI_BTN }); return; }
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
  await say(chatId, `🎯 <b>${esc(z.title)}</b> starts in 5 seconds…\n${ids.length} questions · ${secs || await quizSecsOf(z)}s per question.\nAnswer each poll before the timer ends.`);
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

const HELP = "📖 <b>Commands</b>\n\n▶️ <b>Open a quiz</b>\n• Open a quiz link, or\n• Send the quiz code in this chat, or use /quiz CODE\nNeed a quiz code? Visit the Mini App 📱\n\n👤 <b>In this chat</b>\n/create – make a quiz (opens the Mini App)\n/pause – pause your quiz (the timer stops too)\n/resume – continue where you stopped\n/stop – stop and submit the quiz\n/leaderboard CODE – top scores\n\n👥 <b>In groups</b>\n/quiz CODE – open a quiz (admins tap ▶️ Start)\n/time 30 – change the timer (admins), /time auto to reset\n/stop – stop the quiz (admins)\n/leaderboard CODE – this group's top scores\n/autopost off | on – (admins) stop or start the hourly quiz here\n\n🧩 <b>Hourly quiz + 📖 Word of the Day (groups)</b>\nA new MCQ or word jumble is posted on a schedule. Answer first to win bonus points.\n/daily /weekly /alltime – points leaderboards\n/mypoints – your points\n\n📱 Anything you attempt here also shows up in the\nMini App, with review and leaderboard.";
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
  if (msg.document && isPrivate && uid === OWNER) { // /import: the owner sends a TXT or JSON file
    const s0 = await getAuto();
    if (s0?.import_until && Date.parse(s0.import_until) > Date.now()) {
      try { await importFile(msg); } catch (e) { await say(chat.id, `⚠️ Import failed: ${esc(String((e as any)?.message ?? e).slice(0, 300))}`); }
      return;
    }
  }
  const text = String(msg.text || "").trim();
  if (!text) return;
  if (!text.startsWith("/")) {
    if (!isPrivate) { if (!anon) await onAutoJumble(msg).catch((e) => console.error(e)); return; }
    const z = await findQuiz(text, uid);
    if (z) await sendCard(chat.id, true, z); else await say(chat.id, "❌ I could not find a quiz with that code. Check the code or open a quiz link.\nNeed a quiz code? Visit the Mini App 📱\nAll commands: /help", { reply_markup: MINI_BTN });
    return;
  }
  const [rawCmd, ...rest] = text.split(/\s+/);
  const body = text.slice(rawCmd.length).trim();
  const ownerOnly = async () => { if (uid === OWNER) { await getAuto(); return true; } await say(chat.id, "🔒 This command is for the bot owner."); return false; };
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
    case "/daily": await sendPointsBoard(chat.id, "daily", !isPrivate); return;
    case "/weekly": await sendPointsBoard(chat.id, "weekly", !isPrivate); return;
    case "/alltime": await sendPointsBoard(chat.id, "alltime", !isPrivate); return;
    case "/mypoints": case "/mystats": {
      if (anon) { await say(chat.id, "Turn off anonymous admin mode to see your points."); return; }
      await sendMyPoints(chat.id, from, !isPrivate); return;
    }
    case "/admin": case "/owner": {
      if (!(await ownerOnly())) return;
      if (!isPrivate) { await say(chat.id, "Open the panel in a private chat with me. Send /admin there."); return; }
      const p = await adminPanel(); await say(chat.id, p.text, { reply_markup: { inline_keyboard: p.kb } }); return;
    }
    case "/autoon": {
      if (!(await ownerOnly())) return;
      const s = await getAuto(), iv = s?.interval_minutes ?? 60, next = nextSlot(iv);
      await db.from("auto_settings").update({ enabled: true, next_run_at: new Date(next).toISOString() }).eq("id", 1);
      const { count } = await db.from("auto_targets").select("chat_id", { count: "exact", head: true }).eq("enabled", true);
      await say(chat.id, `✅ <b>Auto-post is ON</b>\nEvery <b>${iv} min</b> · next post: <b>${fmtIst(next)}</b>\nGroups: ${count ?? 0}`); return;
    }
    case "/autooff": {
      if (!(await ownerOnly())) return;
      await db.from("auto_settings").update({ enabled: false }).eq("id", 1);
      await say(chat.id, "⏸ <b>Auto-post is OFF.</b> Send /autoon to start again."); return;
    }
    case "/settime": {
      if (!(await ownerOnly())) return;
      const mins = parseMinutes(arg);
      if (!mins) { await say(chat.id, "Usage: /settime 60 (minutes) or /settime 2h. Allowed: 5 minutes to 24 hours."); return; }
      const s = await getAuto(), next = nextSlot(mins);
      await db.from("auto_settings").update({ interval_minutes: mins, ...(s?.enabled ? { next_run_at: new Date(next).toISOString() } : {}) }).eq("id", 1);
      await say(chat.id, `⏱ Interval set to <b>${mins} min</b>.${s?.enabled ? `\nNext post: <b>${fmtIst(next)}</b>` : "\nAuto-post is OFF. Send /autoon to start."}`); return;
    }
    case "/setorder": {
      if (!(await ownerOnly())) return;
      const mode = arg.toLowerCase();
      if (!["random", "sequential"].includes(mode)) { await say(chat.id, "Usage: /setorder random  or  /setorder sequential"); return; }
      await db.from("auto_settings").update({ order_mode: mode, order_ids: [], order_pos: 0 }).eq("id", 1);
      await say(chat.id, `🔀 Order set to <b>${mode}</b>. It starts from the beginning of the bank.`); return;
    }
    case "/setgroup": {
      if (!(await ownerOnly())) return;
      if (isPrivate) { await say(chat.id, "Send /setgroup inside the group you want to add."); return; }
      await db.from("auto_targets").upsert({ chat_id: chat.id, title: chat.title || null, enabled: true }, { onConflict: "chat_id" });
      await say(chat.id, "✅ This group will get the hourly quiz."); return;
    }
    case "/removegroup": {
      if (!(await ownerOnly())) return;
      if (isPrivate) { await say(chat.id, "Send /removegroup inside the group."); return; }
      await db.from("auto_targets").update({ enabled: false }).eq("chat_id", chat.id);
      await say(chat.id, "🛑 The hourly quiz will no longer be posted in this group."); return;
    }
    case "/groups": {
      if (!(await ownerOnly())) return;
      const rows = (await db.from("auto_targets").select("*").order("added_at", { ascending: true })).data || [];
      await say(chat.id, rows.length ? `👥 <b>Groups (${rows.length})</b>\n\n${rows.map((r: any, i: number) => `${i + 1}. ${r.enabled ? "✅" : "⏸"} ${esc(r.title || r.chat_id)}`).join("\n")}` : "No groups yet. Add the bot to a group or send /setgroup there."); return;
    }
    case "/postnow": {
      if (!(await ownerOnly())) return;
      const res = await postRound(arg.toLowerCase() === "here" && !isPrivate ? chat.id : undefined);
      await say(chat.id, `📤 Posted to <b>${res.posted}</b> group(s)${res.failed ? `, failed: ${res.failed}` : ""}.${(res as any).note ? "\n" + (res as any).note : ""}`); return;
    }
    case "/reveal": {
      if (isPrivate) { await say(chat.id, "Send /reveal inside the group."); return; }
      if (!(await isAdmin(chat.id, chat.type, uid))) { await say(chat.id, "Only group admins can do this."); return; }
      if (!(await revealActive(chat.id))) await say(chat.id, "There is no open question here."); return;
    }
    case "/autostatus": {
      if (!(await ownerOnly())) return;
      const s = await getAuto();
      const cnt = async (t: string) => (await db.from("auto_questions").select("id", { count: "exact", head: true }).eq("qtype", t)).count ?? 0;
      const [m, j] = [await cnt("mcq"), await cnt("jumble")];
      const all = (await db.from("auto_targets").select("enabled")).data || [];
      await say(chat.id, `⚙️ <b>Auto-post status</b>\n\nState: <b>${s?.enabled ? "ON ✅" : "OFF ⏸"}</b>\nInterval: <b>${s?.interval_minutes ?? 60} min</b> · Order: <b>${s?.order_mode ?? "random"}</b> (${s?.order_pos ?? 0}/${(s?.order_ids || []).length})\nNext post: <b>${s?.next_run_at ? fmtIst(Date.parse(s.next_run_at)) : "-"}</b>\nLast post: ${s?.last_run_at ? fmtIst(Date.parse(s.last_run_at)) : "-"}\nGroups: <b>${all.filter((x: any) => x.enabled).length}</b> active of ${all.length}\nQuestions: <b>${m}</b> MCQ + <b>${j}</b> jumble`); return;
    }
    case "/addmcq": {
      if (!(await ownerOnly())) return;
      const p = parseBank(body);
      if (!p.items.length) { await say(chat.id, "Send it like this:\n\n<code>/addmcq Select the correct spelling.\nA) Parliment\nB) Parliament\nC) Perliament\nD) Parliamant\nAns: B</code>\n\nYou can send several questions, separated by a blank line."); return; }
      const r = await insertQuestions(p.items, uid);
      await say(chat.id, `✅ Added <b>${r.added}</b> question(s). Duplicates skipped: ${r.dup}${p.bad ? `, unreadable: ${p.bad}` : ""}.`); return;
    }
    case "/addjumble": {
      if (!(await ownerOnly())) return;
      const rows: Row[] = [];
      for (const line of body.split("\n")) {
        const t = line.trim(); if (!t) continue;
        const bar = t.indexOf("|"), left = (bar < 0 ? t : t.slice(0, bar)).trim(), hint = bar < 0 ? "" : t.slice(bar + 1).trim(), eq = left.indexOf("=");
        const row = toRow({ type: "jumble", scrambled: eq < 0 ? "" : left.slice(0, eq).trim(), answer: eq < 0 ? left : left.slice(eq + 1).trim(), hint });
        if (row) rows.push(row);
      }
      if (!rows.length) { await say(chat.id, "Send it like this:\n\n<code>/addjumble IGHTL = Light | Opposite of dark\n/addjumble Planet | Earth is one</code>\n\nOne per line. Without a scrambled word I scramble the answer for you."); return; }
      const r = await insertQuestions(rows, uid);
      await say(chat.id, `✅ Added <b>${r.added}</b> jumble(s). Duplicates skipped: ${r.dup}.`); return;
    }
    case "/listquiz": {
      if (!(await ownerOnly())) return;
      const page = Math.max(1, Number(arg) || 1), per = 15;
      const { data, count } = await db.from("auto_questions").select("id,qtype,question,scrambled,answer", { count: "exact" }).order("id", { ascending: true }).range((page - 1) * per, page * per - 1);
      const lines = (data || []).map((r: any) => r.qtype === "mcq" ? `#${r.id} 📝 ${esc(String(r.question).slice(0, 60))} → ${esc(r.answer)}` : `#${r.id} 🔤 ${esc(r.scrambled)} → ${esc(r.answer)}`);
      await say(chat.id, lines.length ? `📚 <b>Questions</b> (page ${page} of ${Math.max(1, Math.ceil((count ?? 0) / per))})\n\n${lines.join("\n")}\n\nDelete: /delquiz ID` : "No questions on this page."); return;
    }
    case "/delquiz": {
      if (!(await ownerOnly())) return;
      const id = Number(arg); if (!id) { await say(chat.id, "Usage: /delquiz ID (see /listquiz)"); return; }
      const { data } = await db.from("auto_questions").delete().eq("id", id).select("id");
      await say(chat.id, data?.length ? `🗑 Deleted question #${id}.` : "No question with that ID."); return;
    }
    case "/import": {
      if (!(await ownerOnly())) return;
      if (!isPrivate) { await say(chat.id, "Send /import in a private chat with me."); return; }
      await db.from("auto_settings").update({ import_until: new Date(Date.now() + 10 * 60000).toISOString() }).eq("id", 1);
      await say(chat.id, "📥 <b>Import</b>\nSend the file now (within 10 minutes):\n\n• <b>TXT</b> – MCQ blocks (Q: / A) B) C) D) / Ans:) and jumble blocks (JUMBLE: SCRAMBLED / Ans: Word / Hint: ...), blank line between questions\n• <b>JSON</b> – the file made from the old bot (questions, groups, scores)"); return;
    }
    case "/autopost": { // a group admin can stop or start the hourly quiz and the Word of the Day in their own group
      if (isPrivate) { await say(chat.id, "Use this inside a group: /autopost off  or  /autopost on"); return; }
      if (!(await isAdmin(chat.id, chat.type, uid))) { await say(chat.id, "Only group admins can do this."); return; }
      const a = arg.toLowerCase();
      if (a !== "on" && a !== "off") {
        const { data } = await db.from("auto_targets").select("enabled").eq("chat_id", chat.id).maybeSingle();
        await say(chat.id, `🧩 The hourly quiz is <b>${data?.enabled ? "ON ✅" : "OFF ⏸"}</b> in this group.\nAdmins: /autopost off  or  /autopost on`); return;
      }
      await db.from("auto_targets").upsert({ chat_id: chat.id, title: chat.title || null, enabled: a === "on", kind: chat.type }, { onConflict: "chat_id" });
      await say(chat.id, a === "on" ? "✅ The hourly quiz and the Word of the Day are <b>ON</b> in this group." : "⏸ The hourly quiz and the Word of the Day are <b>OFF</b> in this group.\nAdmins can send /autopost on to start again."); return;
    }
    case "/wordon": case "/wordoff": {
      if (!(await ownerOnly())) return;
      await db.from("auto_settings").update({ wotd_on: cmd === "/wordon" }).eq("id", 1);
      const s = await getAuto();
      await say(chat.id, cmd === "/wordon" ? `✅ Word of the Day is <b>ON</b> — every day at <b>${s?.wotd_time} IST</b>.` : "⏸ Word of the Day is <b>OFF</b>."); return;
    }
    case "/wordtime": {
      if (!(await ownerOnly())) return;
      const m = arg.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
      if (!m) { await say(chat.id, "Usage: /wordtime 07:30 (24-hour, India time)"); return; }
      const t = `${m[1].padStart(2, "0")}:${m[2]}`;
      await db.from("auto_settings").update({ wotd_time: t }).eq("id", 1);
      await say(chat.id, `🕖 Word of the Day time set to <b>${t} IST</b>.`); return;
    }
    case "/wordmsg": {
      if (!(await ownerOnly())) return;
      const s = await getAuto();
      if (!body) { await say(chat.id, `Current greeting line:\n<i>${esc(s?.wotd_greeting || WOTD_GREETING)}</i>\n\nChange it: <code>/wordmsg Good Morning Champs 🌄</code>\nReset: <code>/wordmsg reset</code>`); return; }
      const g = body.toLowerCase() === "reset" ? WOTD_GREETING : body.slice(0, 150);
      await db.from("auto_settings").update({ wotd_greeting: g }).eq("id", 1);
      await say(chat.id, `✅ Greeting line set:\n<i>${esc(g)}</i>`); return;
    }
    case "/addword": case "/bulkword": {
      if (!(await ownerOnly())) return;
      const p = parseWords(body);
      if (!p.items.length) { await say(chat.id, ADD_WORD_HELP); return; }
      const r = await insertWords(p.items, uid);
      await say(chat.id, `✅ Added <b>${r.added}</b> word(s). Duplicates skipped: ${r.dup}${p.bad ? `, unreadable: ${p.bad}` : ""}.`); return;
    }
    case "/listwords": {
      if (!(await ownerOnly())) return;
      const page = Math.max(1, Number(arg) || 1), per = 30;
      const { data, count } = await db.from("wotd_words").select("id,word", { count: "exact" }).order("id", { ascending: true }).range((page - 1) * per, page * per - 1);
      await say(chat.id, (data || []).length ? `📚 <b>Words</b> (page ${page} of ${Math.max(1, Math.ceil((count ?? 0) / per))}, total ${count ?? 0})\n\n${(data || []).map((w: any) => `#${w.id} ${esc(w.word)}`).join("\n")}\n\nDelete: /delword ID` : "No words on this page."); return;
    }
    case "/delword": {
      if (!(await ownerOnly())) return;
      const id = Number(arg); if (!id) { await say(chat.id, "Usage: /delword ID (see /listwords)"); return; }
      const { data } = await db.from("wotd_words").delete().eq("id", id).select("id");
      await say(chat.id, data?.length ? `🗑 Deleted word #${id}.` : "No word with that ID."); return;
    }
    case "/wotd": {
      if (!(await ownerOnly())) return;
      const r: any = await postWotd(arg.toLowerCase() === "here" && !isPrivate ? chat.id : undefined);
      await say(chat.id, `📤 Word of the Day sent to <b>${r.posted}</b> group(s)${r.word ? ` (${esc(r.word)})` : ""}.${r.note ? "\n" + r.note : ""}`); return;
    }
    case "/help": {
      await say(chat.id, HELP, isPrivate ? { reply_markup: MINI_BTN } : {});
      return;
    }
    case "/leaderboard": case "/top": {
      if (!arg) { await say(chat.id, "🏆 <b>Leaderboards</b>\nChoose one. For a quiz's leaderboard send /leaderboard CODE", { reply_markup: POINTS_MENU }); return; }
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
      if (zq.kind === "mock") { await say(chat.id, "🧪 Mock tests continue only in the Mini App.", { reply_markup: MINI_BTN }); return; }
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
  if (chat?.type !== "group" && chat?.type !== "supergroup") return; // private chats and channels are never used
  if (["left", "kicked"].includes(st)) { await db.from("auto_targets").update({ enabled: false }).eq("chat_id", chat.id); return; }
  if (!["member", "administrator"].includes(st)) return;
  await db.from("auto_targets").upsert({ chat_id: chat.id, title: chat.title || null, enabled: true, kind: chat.type }, { onConflict: "chat_id" }); // joins the hourly quiz
  await say(chat.id, "👋 <b>EDGE QUIZES bot is ready in this group.</b>\n\n🧩 A new MCQ or word jumble is posted here on a schedule. Answer to earn points: /daily /weekly /alltime /mypoints\n\n▶️ To start a quiz send: <code>/quiz CODE</code> (admins tap ▶️ Start)\n\nTip: make me an admin so polls and results work smoothly.");
}

async function onCallback(cb: any) {
  const chat = cb.message?.chat, from = cb.from;
  const [kind, code, extra] = String(cb.data || "").split(":");
  const answer = (text?: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: !!text }).catch(() => {});
  if (kind === "noop" || !chat) { await answer(); return; }
  if (kind === "am") { await onAutoMcq(cb, code ?? ""); return; }
  if (kind === "ad") { await onAdmin(cb, code ?? "", extra ?? ""); return; }
  if (kind === "cl") { await answer(); await tg("deleteMessage", { chat_id: chat.id, message_id: cb.message.message_id }).catch(() => {}); return; }
  if (kind === "pt") { await answer(); const g = chat.type !== "private"; if (code === "me") await sendMyPoints(chat.id, from, g); else await sendPointsBoard(chat.id, code, g); return; }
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


// ============================================================================
// Hourly auto-post: one MCQ or word jumble per round in every target group, with points
// (ported from the old TeleCreator bot). A cron job calls  ?autopost=1&key=AUTOPOST_KEY  every minute.
// ============================================================================
const AUTOPOST_KEY = (Deno.env.get("AUTOPOST_KEY") ?? "").trim();
const CHANNEL_BTN = [{ text: "📢 Our Channel", url: "https://t.me/+aoW_8O6eMOc1NGU1" }];
const IST = 19800000; // India time, UTC+5:30
const istDate = (ms = Date.now()) => new Date(ms + IST).toISOString().slice(0, 10);
const normAns = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean).join(" ");
const isOwnerId = (id: string) => id === OWNER;
const fmtIst = (ms: number) => new Date(ms + IST).toISOString().replace("T", " ").slice(0, 16) + " IST";

async function fetchAll(make: () => any) { // the database returns at most 1000 rows per request
  const rows: any[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}
async function getAuto() {
  const { data } = await db.from("auto_settings").select("*").eq("id", 1).maybeSingle();
  if (data) return data;
  await db.from("auto_settings").upsert({ id: 1 }, { onConflict: "id", ignoreDuplicates: true }); // the row was missing: create it
  return (await db.from("auto_settings").select("*").eq("id", 1).maybeSingle()).data;
}
const cronLog: { at: string; result: string }[] = []; // the last calls the cron job made (shown by ?check=1)
const nextSlot = (intervalMin: number, now = Date.now()) => { // fixed grid from 00:00 IST, so hourly posts land on :00
  const iv = Math.max(1, intervalMin) * 60000, dayStart = Math.floor((now + IST) / 86400000) * 86400000 - IST;
  return dayStart + (Math.floor((now - dayStart) / iv) + 1) * iv;
};

// ---------- question bank ----------
type Row = { qtype: string; question?: string; option_a?: string; option_b?: string; option_c?: string; option_d?: string; answer: string; scrambled?: string; hint?: string };
function scramble(word: string) {
  const letters = [...word.replace(/\s+/g, "").toUpperCase()];
  for (let i = 0; i < 12; i++) { const s = shuffle(letters).join(""); if (s !== letters.join("") || letters.length < 2) return s; }
  return letters.join("");
}
function toRow(q: any): Row | null { // accepts the TeleCreator format and our own
  const type = String(q.type ?? q.qtype ?? "").toLowerCase();
  if (type === "mcq") {
    const o = q.options || {}, A = q.option_a ?? o.A, B = q.option_b ?? o.B, C = q.option_c ?? o.C, D = q.option_d ?? o.D;
    const ans = String(q.answer ?? "").trim().toUpperCase();
    if (!q.question || !A || !B || !C || !D || !"ABCD".includes(ans) || ans.length !== 1) return null;
    return { qtype: "mcq", question: String(q.question), option_a: String(A), option_b: String(B), option_c: String(C), option_d: String(D), answer: ans };
  }
  if (type === "jumble") {
    const ans = String(q.answer ?? "").trim(), scr = String(q.scrambled ?? "").trim() || (ans ? scramble(ans) : "");
    if (!ans || !scr) return null;
    return { qtype: "jumble", scrambled: scr, answer: ans, hint: String(q.hint ?? "").trim() };
  }
  return null;
}
function parseBank(text: string) { // TXT:  "JUMBLE: IGHTL / Ans: Light / Hint: ..."   or an MCQ block  "Q: ... / A) ... / Ans: B"
  const items: Row[] = []; let bad = 0;
  for (const block of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    if (!block.trim()) continue;
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const o: any = { opts: {} as Record<string, string>, q: [] as string[] }; let kind = "mcq", m: RegExpMatchArray | null;
    for (const line of lines) {
      if ((m = line.match(/^jumble\s*[:\-]\s*(.+)$/i))) { kind = "jumble"; o.scr = m[1].trim(); continue; }
      if ((m = line.match(/^hint\s*[:\-]\s*(.*)$/i))) { o.hint = m[1].trim(); continue; }
      if ((m = line.match(/^(?:ans|answer)\s*[:\-]\s*(.+)$/i))) { o.ans = m[1].trim(); continue; }
      if ((m = line.match(/^\(?([A-Da-d])[\).:]\s+(.+)$/))) { o.opts[m[1].toUpperCase()] = m[2].trim(); continue; }
      o.q.push(line.replace(/^(?:mcq|q\d*)\s*[:.)\-]\s*/i, ""));
    }
    const row = kind === "jumble" ? toRow({ type: "jumble", scrambled: o.scr, answer: o.ans, hint: o.hint })
      : toRow({ type: "mcq", question: o.q.join(" "), options: o.opts, answer: o.ans });
    if (row) items.push(row); else bad++;
  }
  return { items, bad };
}
const qKey = (r: any) => r.qtype === "jumble" ? `jumble|${normAns(r.answer)}` : `mcq|${normAns(r.question)}|${normAns(r.answer)}`; // a jumble is a duplicate when its answer already exists
async function insertQuestions(rows: Row[], by: string) {
  const have = new Set((await fetchAll(() => db.from("auto_questions").select("qtype,question,scrambled,answer").order("id", { ascending: true }))).map(qKey));
  const fresh: any[] = []; let dup = 0;
  for (const r of rows) { const k = qKey(r); if (have.has(k)) { dup++; continue; } have.add(k); fresh.push({ ...r, created_by: by }); }
  const ids: any[] = [];
  for (let i = 0; i < fresh.length; i += 200) {
    const { data, error } = await db.from("auto_questions").insert(fresh.slice(i, i + 200)).select("id");
    if (error) throw error;
    ids.push(...(data || []).map((r: any) => r.id));
  }
  if (ids.length) { // new questions join the current round of the order
    const s = await getAuto();
    if (s && Array.isArray(s.order_ids) && s.order_ids.length) await db.from("auto_settings").update({ order_ids: [...s.order_ids, ...ids] }).eq("id", 1);
  }
  return { added: ids.length, dup };
}
async function pickQuestion() {
  const s = await getAuto(); if (!s) return null;
  let order: any[] = Array.isArray(s.order_ids) ? s.order_ids : [], pos = Number(s.order_pos) || 0;
  for (let round = 0; round < 3; round++) {
    if (!order.length || pos >= order.length) {
      order = (await fetchAll(() => db.from("auto_questions").select("id").order("id", { ascending: true }))).map((r: any) => r.id);
      if (!order.length) return null;
      if (s.order_mode !== "sequential") order = shuffle(order);
      pos = 0;
    }
    while (pos < order.length) {
      const id = order[pos++];
      const { data: q } = await db.from("auto_questions").select("*").eq("id", id).maybeSingle();
      if (q) { await db.from("auto_settings").update({ order_ids: order, order_pos: pos }).eq("id", 1); return q; }
    }
  }
  return null;
}

// ---------- posting ----------
async function sendAuto(chatId: number, q: any) {
  let text: string, markup: any;
  if (q.qtype === "mcq") {
    text = `<b>📝 MCQ QUESTION</b>\n\n<b>${esc(q.question)}</b>\n\nA) ${esc(q.option_a)}\nB) ${esc(q.option_b)}\nC) ${esc(q.option_c)}\nD) ${esc(q.option_d)}\n\n<blockquote>👆 Tap an option below to answer! First correct gets 5 bonus points.</blockquote>`;
    markup = { inline_keyboard: [[{ text: "A", callback_data: "am:A" }, { text: "B", callback_data: "am:B" }], [{ text: "C", callback_data: "am:C" }, { text: "D", callback_data: "am:D" }], CHANNEL_BTN] };
  } else {
    text = `<b>🔤 WORD JUMBLE</b>\n\n<b>${esc(q.scrambled)}</b>\n\n${q.hint ? `<blockquote>💡 Hint: ${esc(q.hint)}</blockquote>\n` : ""}<blockquote>💬 Reply in this group with your answer! First correct earns 5 points.</blockquote>`;
    markup = { inline_keyboard: [CHANNEL_BTN] };
  }
  const m = await tg("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", reply_markup: markup, link_preview_options: { is_disabled: true } });
  const opts = q.qtype === "mcq" ? { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d } : null;
  await db.from("auto_active").upsert({
    chat_id: chatId, question_id: q.id, qtype: q.qtype, message_id: m.message_id, answered_users: [], tried_users: [], first_correct_uid: null,
    first_correct_name: null, closed: false, created_at: new Date().toISOString(), snap: { question: q.question, scrambled: q.scrambled, answer: q.answer, options: opts },
  }, { onConflict: "chat_id" });
}
async function revealActive(chatId: number) {
  const { data: a } = await db.from("auto_active").select("*").eq("chat_id", chatId).maybeSingle();
  if (!a || a.closed) return false;
  const { data: won } = await db.from("auto_active").update({ closed: true }).eq("chat_id", chatId).eq("closed", false).select("chat_id");
  if (!won?.length) return false; // someone else just revealed it
  const s = a.snap || {}, winner = a.first_correct_name ? esc(a.first_correct_name) : "";
  let t = "<b>✅ ANSWER REVEALED</b>\n\n";
  if (a.qtype === "jumble") {
    t += `<b>${esc(s.scrambled)}</b> → <b>${esc(s.answer)}</b>\n`;
    t += winner ? `\n<blockquote>🏆 First correct: <b>${winner}</b> — +5 points</blockquote>` : "\n<blockquote>😶 No one cracked it this time.</blockquote>";
  } else {
    const L = String(s.answer ?? "").toUpperCase();
    t += `<b>${esc(s.question)}</b>\n\n✅ Correct Answer: <b>${esc(L)}) ${esc(s.options?.[L] ?? "")}</b>\n`;
    t += winner ? `\n<blockquote>🏆 First correct: <b>${winner}</b> — +7 points (2+5 bonus)</blockquote>` : "\n<blockquote>😶 No one answered correctly this time.</blockquote>";
  }
  const base = { chat_id: chatId, text: t, parse_mode: "HTML", link_preview_options: { is_disabled: true } };
  try { await tg("sendMessage", { ...base, reply_to_message_id: a.message_id, allow_sending_without_reply: true }); } catch (_) { await tg("sendMessage", base); }
  return true;
}
async function postRound(onlyChat?: number) {
  const q = await pickQuestion();
  if (!q) return { posted: 0, note: "The question bank is empty. Use /import or /addmcq first." };
  const rows = onlyChat !== undefined ? [{ chat_id: onlyChat, kind: "group" }] : await activeTargets();
  let ok = 0, failed = 0;
  for (const t of rows) {
    if (!(await isGroupTarget(t))) continue; // channels are never used
    try { await revealActive(t.chat_id).catch(() => {}); await sendAuto(t.chat_id, q); ok++; }
    catch (e) {
      failed++;
      if (/kicked|not found|deactivated|blocked|can't write|have no rights|forbidden/i.test(String((e as any)?.message ?? e)))
        await db.from("auto_targets").update({ enabled: false }).eq("chat_id", t.chat_id); // bot was removed from that group
    }
    await sleep(80);
  }
  return { posted: ok, failed, question_id: q.id, type: q.qtype };
}
async function autopostTick(force = false) {
  if (force) return await quizTick(true);
  const w = await wotdTick().catch((e) => { console.error(e); return null; }); // Word of the Day has its own daily time
  const q: any = await quizTick(false);
  return w ? { ...q, wotd: w } : q;
}
async function quizTick(force = false) {
  if (force) return await postRound();
  const s = await getAuto();
  if (!s?.enabled) return { skipped: "auto-post is off" };
  const now = Date.now();
  if (!s.next_run_at) { // auto-post is ON but no next time was saved: schedule it now
    const nx = nextSlot(s.interval_minutes || 60, now);
    await db.from("auto_settings").update({ next_run_at: new Date(nx).toISOString() }).eq("id", 1).eq("enabled", true);
    return { skipped: "next post time was empty, now set", next: fmtIst(nx) };
  }
  if (s.next_run_at && Date.parse(s.next_run_at) > now) return { skipped: "not due yet", next: fmtIst(Date.parse(s.next_run_at)) };
  const { data: claimed } = await db.from("auto_settings").update({ next_run_at: new Date(nextSlot(s.interval_minutes || 60, now)).toISOString(), last_run_at: new Date(now).toISOString() })
    .eq("id", 1).eq("enabled", true).lte("next_run_at", new Date(now).toISOString()).select("id"); // only one run can claim a slot
  if (!claimed?.length) return { skipped: "slot already claimed" };
  return await postRound();
}

// ---------- answers and points ----------
async function addScore(chatId: number, user: any, points: number, qid: any, qtype: string) {
  await db.from("auto_scores").insert({ uid: String(user.id), name: user.first_name || user.username || "Player", points, chat_id: chatId, qid: String(qid), qtype, day: istDate() });
}
const who = (u: any) => esc(u.first_name || u.username || "Player");
async function onAutoMcq(cb: any, letter: string) {
  const chat = cb.message?.chat, from = cb.from;
  const answer = (text?: string, alert = false) => tg("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: alert }).catch(() => {});
  if (!chat || chat.type === "private" || letter.length !== 1 || !"ABCD".includes(letter)) { await answer(); return; }
  const { data: a } = await db.from("auto_active").select("*").eq("chat_id", chat.id).maybeSingle();
  if (!a || a.closed || a.qtype !== "mcq" || a.message_id !== cb.message.message_id) { await answer("❌ This quiz is already closed.", true); return; }
  const uid = String(from.id), answered: string[] = a.answered_users || [], tried: string[] = a.tried_users || [];
  if (tried.includes(uid) || answered.includes(uid)) { await answer("⚠️ You already used your one attempt on this question.", true); return; }
  if (letter !== String(a.snap?.answer ?? "").toUpperCase()) { // wrong: the single attempt is used up and nothing is revealed
    await db.from("auto_active").update({ tried_users: [...tried, uid] }).eq("chat_id", chat.id).eq("closed", false);
    await answer("❌ Wrong answer! Your one attempt is used. The correct option is shown when the quiz closes.", true); return;
  }
  const nm = await publicName(chat.id, from), upd = { answered_users: [...answered, uid], tried_users: [...tried, uid] };
  const { data: won } = await db.from("auto_active").update({ ...upd, first_correct_uid: uid, first_correct_name: nm }).eq("chat_id", chat.id).eq("closed", false).is("first_correct_uid", null).select("chat_id");
  const first = !!won?.length;
  if (!first) await db.from("auto_active").update(upd).eq("chat_id", chat.id);
  await addScore(chat.id, { id: from.id, first_name: nm }, first ? 7 : 2, a.question_id, "mcq");
  await answer(first ? "🎉 Correct! First answer! +7 points" : "✅ Correct! +2 points");
  await say(chat.id, first ? `🎉 <b>${esc(nm)}</b> — ✅ <b>Correct! First answer! +7 points</b>` : `✅ <b>${esc(nm)}</b> — <b>Correct! +2 points</b>`);
}
async function onAutoJumble(msg: any) { // a group message that may answer the open word jumble
  const chat = msg.chat, from = msg.from, text = String(msg.text || "");
  const { data: a } = await db.from("auto_active").select("*").eq("chat_id", chat.id).maybeSingle();
  if (!a || a.closed || a.qtype !== "jumble") return;
  const uid = String(from.id), answered: string[] = a.answered_users || [];
  if (answered.includes(uid)) return;
  const aw = normAns(a.snap?.answer).split(" ").filter(Boolean), uw = normAns(text).split(" ").filter(Boolean);
  if (!aw.length || !uw.length) return;
  const an = aw.join(" ");
  if (!(an === uw.join(" ") || (aw.length === 1 && uw.length <= 3 && uw.includes(an)))) return; // wrong answers stay silent and never lock anyone out
  const upd = { answered_users: [...answered, uid] };
  const { data: won } = await db.from("auto_active").update({ ...upd, first_correct_uid: uid, first_correct_name: from.first_name || from.username || "Player" })
    .eq("chat_id", chat.id).eq("closed", false).is("first_correct_uid", null).select("chat_id");
  if (won?.length) { await addScore(chat.id, from, 5, a.question_id, "jumble"); await say(chat.id, `🎉 <b>${who(from)}</b> — ✅ <b>Correct! First answer! +5 points</b>`); }
  else { await db.from("auto_active").update(upd).eq("chat_id", chat.id); await say(chat.id, `✅ <b>${who(from)}</b> — Correct, but someone was faster. 0 points.`); }
}

// ---------- leaderboards ----------
const CLOSE_KB = { inline_keyboard: [[{ text: "✖️ Close", callback_data: "cl:x" }]] };
const POINTS_MENU = { inline_keyboard: [[{ text: "📅 Daily", callback_data: "pt:daily" }, { text: "📆 Weekly", callback_data: "pt:weekly" }], [{ text: "🥇 All-Time", callback_data: "pt:alltime" }, { text: "📊 My Points", callback_data: "pt:me" }]] };
async function scoreTotals(since: string | null, chatId: number | null) {
  const rows = await fetchAll(() => { let q = db.from("auto_scores").select("uid,name,points"); if (since) q = q.gte("day", since); if (chatId !== null) q = q.eq("chat_id", chatId); return q.order("id", { ascending: true }); });
  const t = new Map<string, { name: string; pts: number }>();
  for (const r of rows) { const e = t.get(r.uid) ?? { name: "Player", pts: 0 }; e.pts += Number(r.points); if (r.name) e.name = r.name; t.set(r.uid, e); }
  return [...t.entries()].map(([uid, v]) => ({ uid, ...v })).sort((a, b) => b.pts - a.pts);
}
async function sendPointsBoard(chatId: number, kind: string, group: boolean) {
  const today = istDate(), since = kind === "daily" ? today : kind === "weekly" ? istDate(Date.now() - 6 * 86400000) : null;
  const board = await scoreTotals(since, group ? chatId : null);
  const title = kind === "daily" ? `📅 <b>Daily Leaderboard</b>` : kind === "weekly" ? `📆 <b>Weekly Leaderboard</b> (last 7 days)` : `🥇 <b>All-Time Leaderboard</b>`;
  const scope = group ? " - This Group" : " (Global)";
  if (!board.length) { await say(chatId, `${title}${scope}\n\n😶 No points yet. Be the first!`, { reply_markup: CLOSE_KB }); return; }
  const lines = board.slice(0, 10).map((r, i) => `${MEDALS[i] ?? `${i + 1}.`} ${esc(r.name)} — <b>${r.pts} pts</b>`);
  await say(chatId, `${title}${scope}${kind === "daily" ? ` (${today} IST)` : ""}\n\n${lines.join("\n")}`, { reply_markup: CLOSE_KB });
}
async function sendMyPoints(chatId: number, user: any, group: boolean) {
  const scope = group ? chatId : null, uid = String(user.id), pick = (b: any[]) => b.find((r) => r.uid === uid)?.pts ?? 0;
  const [d, w, all] = await Promise.all([scoreTotals(istDate(), scope), scoreTotals(istDate(Date.now() - 6 * 86400000), scope), scoreTotals(null, scope)]);
  const pos = all.findIndex((r) => r.uid === uid);
  await say(chatId, `📊 <b>Your points</b> — ${who(user)}${group ? " (this group)" : ""}\n\n📅 Today: <b>${pick(d)}</b>\n📆 This week: <b>${pick(w)}</b>\n🥇 All-time: <b>${pick(all)}</b>${pos >= 0 ? `\n🏅 Rank: <b>#${pos + 1}</b> of ${all.length}` : ""}`, { reply_markup: CLOSE_KB });
}

// ---------- import (owner): TXT, or the JSON made from the old bot ----------
async function importFile(msg: any) {
  const chatId = msg.chat.id, doc = msg.document;
  const f = await tg("getFile", { file_id: doc.file_id });
  const text = await (await fetch(`https://api.telegram.org/file/bot${TOKEN}/${f.file_path}`)).text();
  let qs: any[] = [], groups: any[] = [], scores: any[] = [], words: any[] = [], bad = 0;
  if (/\.json$/i.test(doc.file_name || "") || /^\s*[\[{]/.test(text)) {
    const j = JSON.parse(text);
    if (Array.isArray(j)) qs = j; else { qs = j.questions || []; groups = j.groups || []; scores = j.scores || []; words = j.words || []; }
  } else if (/^\s*word\s*:/im.test(text)) { const p = parseWords(text); words = p.items; bad = p.bad; }
  else { const p = parseBank(text); qs = p.items; bad = p.bad; }
  const rows: Row[] = []; for (const q of qs) { const r = toRow(q); if (r) rows.push(r); else bad++; }
  const res = await insertQuestions(rows, String(msg.from.id));
  const wr = words.length ? await insertWords(words, String(msg.from.id)) : null;
  let g = 0; for (const x of groups) if (x?.chat_id) { await db.from("auto_targets").upsert({ chat_id: x.chat_id, title: x.title || null, enabled: true }, { onConflict: "chat_id", ignoreDuplicates: true }); g++; } // a group that switched the quiz off stays off
  let sc = 0, scNote = "";
  if (scores.length) {
    const { count } = await db.from("auto_scores").select("id", { count: "exact", head: true });
    if (count) scNote = "\n⚠️ Scores skipped: the score table already has data.";
    else {
      const out = scores.map((s) => ({ uid: String(s.uid), name: s.name || "Player", points: Number(s.points), chat_id: s.chat_id ?? null, qid: s.qid ? String(s.qid) : null, qtype: s.qtype ?? null, day: s.day, ts: typeof s.ts === "number" ? new Date(s.ts * 1000).toISOString() : s.ts }));
      for (let i = 0; i < out.length; i += 500) { const { error } = await db.from("auto_scores").insert(out.slice(i, i + 500)); if (error) throw error; }
      sc = out.length;
    }
  }
  await db.from("auto_settings").update({ import_until: null }).eq("id", 1);
  await say(chatId, `✅ <b>Import done</b>\n\nQuestions added: <b>${res.added}</b> (duplicates skipped: ${res.dup}, invalid: ${bad})${wr ? `\nWords added: <b>${wr.added}</b> (duplicates skipped: ${wr.dup})` : ""}${groups.length ? `\nGroups added: <b>${g}</b>` : ""}${sc ? `\nScore rows added: <b>${sc}</b>` : ""}${scNote}\n\nSend /autostatus to see the setup.`);
}
function parseMinutes(s: string) {
  const m = s.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?)?$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] && m[2][0] === "h" ? 60 : 1);
  return Number.isFinite(n) && n >= 5 && n <= 1440 ? Math.round(n) : null;
}
const OWNER_HELP = "🛠 <b>Owner commands</b>\n\n<b>Hourly quiz</b>\n/autoon · /autooff · /settime 60 (or 2h) · /setorder random|sequential\n/postnow (/postnow here) · /reveal · /autostatus\n\n<b>Groups</b>\n/groups · /setgroup · /removegroup\n(group admins: /autopost off | on)\n\n<b>Questions</b>\n/addmcq · /addjumble · /import (TXT or JSON)\n/listquiz · /delquiz ID\n\n<b>Word of the Day</b>\n/wordon · /wordoff · /wordtime 07:30 · /wordmsg Good Morning 🌄\n/addword · /bulkword · /listwords · /delword ID · /wotd (post now)\n\nOr just send /admin for the button panel.";
// ---------- targets: groups only (channels are ignored), and a hidden name for anonymous admins ----------
async function isGroupTarget(t: any) {
  if (t.kind === "group" || t.kind === "supergroup") return true;
  if (t.kind) return false;
  try {
    const info = await tg("getChat", { chat_id: t.chat_id });
    await db.from("auto_targets").update({ kind: info.type, ...(info.type === "channel" ? { enabled: false } : {}) }).eq("chat_id", t.chat_id);
    return info.type === "group" || info.type === "supergroup";
  } catch (_) { return true; } // if the chat cannot be checked, the normal send below decides
}
async function activeTargets() { return ((await db.from("auto_targets").select("chat_id,kind").eq("enabled", true)).data || []).filter((t: any) => t.kind !== "channel"); }
async function publicName(chatId: number, user: any) { // an admin who chose "remain anonymous" stays anonymous in the answer messages
  try {
    const m = await tg("getChatMember", { chat_id: chatId, user_id: user.id });
    if ((m.status === "administrator" || m.status === "creator") && m.is_anonymous) return "Anonymous Admin";
  } catch (_) { /* fall back to the real name */ }
  return user.first_name || user.username || "Player";
}

// ---------- Word of the Day ----------
const WOTD_GREETING = "Good Morning Aspirants 🌄";
function wotdText(w: any, greeting: string) {
  let t = `${esc(greeting || WOTD_GREETING)}\n\n📚 <b>WORD OF THE DAY</b>  !!\n\nWord : <b>${esc(w.word)}</b>\n\nMeaning : ${esc(w.meaning)}\n`;
  if (w.hindi) t += `${esc(w.hindi)}\n`;
  t += "\n";
  const ex = Array.isArray(w.examples) ? w.examples : [];
  if (ex.length) t += "Example :\n" + ex.slice(0, 5).map((e: string) => `• <i>${esc(e)}</i>`).join("\n") + "\n\n";
  if (w.synonyms) t += `Synonyms : ${esc(w.synonyms)}\n`;
  if (w.antonyms) t += `Antonyms : ${esc(w.antonyms)}\n`;
  return t;
}
function parseWords(text: string) { // WORD: / MEANING: / HINDI: / EXAMPLE: / SYNONYMS: / ANTONYMS:  (a new WORD: starts the next word)
  const items: any[] = []; let cur: any = null, bad = 0;
  const flush = () => { if (cur) { if (cur.word && cur.meaning) items.push(cur); else bad++; } cur = null; };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim(); if (!line || line.startsWith("#") || line === "---") continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const label = line.slice(0, i).trim().toLowerCase(), val = line.slice(i + 1).trim();
    if (label === "word" || label === "w") { flush(); cur = { word: val, meaning: "", hindi: "", examples: [], synonyms: "", antonyms: "" }; continue; }
    if (!cur) continue;
    if (["meaning", "m", "eng", "english", "en"].includes(label)) cur.meaning = val;
    else if (["hindi", "hi", "h"].includes(label)) cur.hindi = val;
    else if (["example", "examples", "ex", "e"].includes(label)) cur.examples.push(val);
    else if (["synonyms", "synonym", "syn", "s"].includes(label)) cur.synonyms = val;
    else if (["antonyms", "antonym", "ant", "a"].includes(label)) cur.antonyms = val;
  }
  flush();
  return { items, bad };
}
async function insertWords(words: any[], by: string) { // no limit on how many words you add
  const have = new Set((await fetchAll(() => db.from("wotd_words").select("word").order("id", { ascending: true }))).map((r: any) => String(r.word).trim().toLowerCase()));
  const fresh: any[] = []; let dup = 0;
  for (const w of words) { const k = String(w.word).trim().toLowerCase(); if (!k || have.has(k)) { dup++; continue; } have.add(k); fresh.push({ word: String(w.word).trim(), meaning: w.meaning || "", hindi: w.hindi || "", examples: w.examples || [], synonyms: w.synonyms || "", antonyms: w.antonyms || "", added_by: by }); }
  for (let i = 0; i < fresh.length; i += 200) { const { error } = await db.from("wotd_words").insert(fresh.slice(i, i + 200)); if (error) throw error; }
  return { added: fresh.length, dup };
}
async function postWotd(onlyChat?: number) {
  const s = await getAuto();
  const words = await fetchAll(() => db.from("wotd_words").select("*").order("id", { ascending: true }));
  if (!words.length) return { posted: 0, note: "No words yet. Use /addword or /bulkword first." };
  const idx = (Number(s?.wotd_index) || 0) % words.length, w = words[idx];
  const targets = onlyChat !== undefined ? [{ chat_id: onlyChat, kind: "group" }] : await activeTargets();
  let ok = 0;
  for (const t of targets) {
    if (!(await isGroupTarget(t))) continue;
    try { await tg("sendMessage", { chat_id: t.chat_id, text: wotdText(w, s?.wotd_greeting), parse_mode: "HTML", reply_markup: { inline_keyboard: [CHANNEL_BTN] }, link_preview_options: { is_disabled: true } }); ok++; } catch (_) { /* group removed the bot */ }
    await sleep(80);
  }
  await db.from("auto_settings").update({ wotd_index: idx + 1 }).eq("id", 1);
  return { posted: ok, word: w.word };
}
async function wotdTick() { // every minute: post once per day at the time the owner set (IST)
  const s = await getAuto(); if (!s?.wotd_on) return null;
  const now = new Date(Date.now() + IST), today = now.toISOString().slice(0, 10);
  const [hh, mm] = String(s.wotd_time || "07:00").split(":").map(Number);
  if (now.getUTCHours() * 60 + now.getUTCMinutes() < hh * 60 + mm) return null;
  const { data: claimed } = await db.from("auto_settings").update({ wotd_last_date: today }).eq("id", 1).neq("wotd_last_date", today).select("id");
  return claimed?.length ? await postWotd() : null;
}

// ---------- owner texts (used by the commands and by the /admin buttons) ----------
async function textAutoOn() {
  const s = await getAuto(), iv = s?.interval_minutes ?? 60, next = nextSlot(iv);
  await db.from("auto_settings").update({ enabled: true, next_run_at: new Date(next).toISOString() }).eq("id", 1);
  if (!(await getAuto())?.enabled) return "⚠️ I could not save the setting. Please run phase8_migration.sql in Supabase and try /autoon again.";
  return `✅ <b>Auto-post is ON</b>\nEvery <b>${iv} min</b> · next post: <b>${fmtIst(next)}</b>\nGroups: ${(await activeTargets()).length}`;
}
async function textAutoOff() { await db.from("auto_settings").update({ enabled: false }).eq("id", 1); return "⏸ <b>Auto-post is OFF.</b>"; }
async function textInterval(mins: number) {
  const s = await getAuto(), next = nextSlot(mins);
  await db.from("auto_settings").update({ interval_minutes: mins, ...(s?.enabled ? { next_run_at: new Date(next).toISOString() } : {}) }).eq("id", 1);
  return `⏱ Interval set to <b>${mins} min</b>.${s?.enabled ? `\nNext post: <b>${fmtIst(next)}</b>` : "\nAuto-post is OFF."}`;
}
async function textOrder(mode: string) { await db.from("auto_settings").update({ order_mode: mode, order_ids: [], order_pos: 0 }).eq("id", 1); return `🔀 Order set to <b>${mode}</b>. It starts from the beginning of the bank.`; }
async function textGroups() {
  const rows = (await db.from("auto_targets").select("*").order("added_at", { ascending: true })).data || [];
  return rows.length ? `👥 <b>Groups (${rows.length})</b>\n\n${rows.map((r: any, i: number) => `${i + 1}. ${r.enabled ? "✅" : "⏸"} ${esc(r.title || r.chat_id)}`).join("\n")}` : "No groups yet. Add the bot to a group.";
}
async function textStatus() {
  const s = await getAuto();
  const cnt = async (t: string) => (await db.from("auto_questions").select("id", { count: "exact", head: true }).eq("qtype", t)).count ?? 0;
  const [m, j] = [await cnt("mcq"), await cnt("jumble")];
  const all = (await db.from("auto_targets").select("enabled,kind")).data || [];
  const nw = (await db.from("wotd_words").select("id", { count: "exact", head: true })).count ?? 0;
  return `⚙️ <b>Auto-post status</b>\n\nHourly quiz: <b>${s?.enabled ? "ON ✅" : "OFF ⏸"}</b> · every <b>${s?.interval_minutes ?? 60} min</b> · order <b>${s?.order_mode ?? "random"}</b> (${s?.order_pos ?? 0}/${(s?.order_ids || []).length})\nNext post: <b>${s?.next_run_at ? fmtIst(Date.parse(s.next_run_at)) : "-"}</b>\nGroups: <b>${all.filter((x: any) => x.enabled && x.kind !== "channel").length}</b> active of ${all.length}\nQuestions: <b>${m}</b> MCQ + <b>${j}</b> jumble\n\n📖 Word of the Day: <b>${s?.wotd_on ? "ON ✅" : "OFF ⏸"}</b> at <b>${s?.wotd_time ?? "07:00"} IST</b> · words: <b>${nw}</b>`;
}
async function closeAll() { let n = 0; for (const t of await activeTargets()) if (await revealActive(t.chat_id).catch(() => false)) n++; return `🔒 Closed and revealed <b>${n}</b> open question(s).`; }

// ---------- /admin: the owner panel with buttons ----------
const kbBack = [{ text: "⬅️ Back", callback_data: "ad:menu" }];
async function adminPanel() {
  const s = await getAuto(), nw = (await db.from("wotd_words").select("id", { count: "exact", head: true })).count ?? 0;
  const text = `👑 <b>OWNER CONTROL PANEL</b>\n<i>Only your ID can use this</i>\n\n${(await textStatus()).replace("⚙️ <b>Auto-post status</b>\n\n", "")}\n\n👇 <b>Choose a command:</b>`;
  void s; void nw;
  const kb = [
    [{ text: "⏰ Set Time", callback_data: "ad:time" }, { text: "⏱ Auto ON", callback_data: "ad:on" }],
    [{ text: "🛑 Auto OFF", callback_data: "ad:off" }, { text: "📊 Status", callback_data: "ad:status" }],
    [{ text: "🎯 Post Quiz", callback_data: "ad:post" }, { text: "🔒 Close Quiz", callback_data: "ad:close" }],
    [{ text: "📝 Add MCQ", callback_data: "ad:addmcq" }, { text: "🔤 Add Jumble", callback_data: "ad:addjumble" }],
    [{ text: "📦 Import", callback_data: "ad:import" }, { text: "📚 List", callback_data: "ad:list" }],
    [{ text: "👥 Groups", callback_data: "ad:groups" }, { text: "🔀 Order", callback_data: "ad:order" }],
    [{ text: "📖 Word of the Day", callback_data: "ad:wotd" }, { text: "❓ Text commands", callback_data: "ad:help" }],
  ];
  return { text, kb };
}
async function wotdPanel() {
  const s = await getAuto(), nw = (await db.from("wotd_words").select("id", { count: "exact", head: true })).count ?? 0;
  const text = `📖 <b>WORD OF THE DAY</b>\n\nState: <b>${s?.wotd_on ? "ON ✅" : "OFF ⏸"}</b>\nTime: <b>${s?.wotd_time ?? "07:00"} IST</b>\nWords in bank: <b>${nw}</b> (no limit)\nGreeting line: <i>${esc(s?.wotd_greeting || WOTD_GREETING)}</i>\n\nCustom time: <code>/wordtime 07:30</code>\nCustom greeting: <code>/wordmsg Good Morning Champs 🌄</code>`;
  const t = (hhmm: string) => ({ text: hhmm, callback_data: "ad:wt:" + hhmm.replace(":", "") });
  const kb = [
    [{ text: "✅ ON", callback_data: "ad:won" }, { text: "🛑 OFF", callback_data: "ad:woff" }, { text: "📤 Post now", callback_data: "ad:wpost" }],
    [t("06:00"), t("07:00"), t("08:00"), t("09:00")],
    [{ text: "➕ Add words", callback_data: "ad:wadd" }, { text: "📚 List words", callback_data: "ad:wlist" }],
    kbBack,
  ];
  return { text, kb };
}
const ADD_MCQ_HELP = "📝 <b>Add MCQ</b>\n\nSend a message like this:\n\n<code>/addmcq Select the correct spelling.\nA) Parliment\nB) Parliament\nC) Perliament\nD) Parliamant\nAns: B</code>\n\nSeveral questions in one message: leave a blank line between them.";
const ADD_JUMBLE_HELP = "🔤 <b>Add Jumble</b>\n\n<code>/addjumble IGHTL = Light | Opposite of dark\n/addjumble Planet | Earth is one</code>\n\nOne per line. Without a scrambled word I scramble the answer for you.";
const ADD_WORD_HELP = "📖 <b>Add words</b>\n\nSend:\n\n<code>/bulkword\nWORD: Ephemeral\nMEANING: Lasting a very short time\nHINDI: क्षणभंगुर\nEXAMPLE: Fame can be ephemeral.\nSYNONYMS: Fleeting, Brief\nANTONYMS: Eternal\n\nWORD: Candid\nMEANING: Honest and direct</code>\n\nAny number of words. Only WORD and MEANING are required. You can also send a TXT file after /import.";
async function onAdmin(cb: any, action: string, arg: string) {
  const chat = cb.message?.chat, from = cb.from;
  const answer = (text?: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, text, show_alert: !!text }).catch(() => {});
  if (String(from.id) !== OWNER) { await answer("🔒 Owner only."); return; }
  await getAuto();
  await answer();
  const edit = (text: string, kb: any[]) => tg("editMessageText", { chat_id: chat.id, message_id: cb.message.message_id, text: text.slice(0, 4000), parse_mode: "HTML", reply_markup: { inline_keyboard: kb }, link_preview_options: { is_disabled: true } }).catch(() => {});
  const back = [kbBack];
  switch (action) {
    case "menu": { const p = await adminPanel(); await edit(p.text, p.kb); return; }
    case "on": await edit(await textAutoOn(), back); return;
    case "off": await edit(await textAutoOff(), back); return;
    case "status": await edit(await textStatus(), back); return;
    case "post": { const r: any = await postRound(); await edit(`📤 Posted to <b>${r.posted}</b> group(s)${r.failed ? `, failed: ${r.failed}` : ""}.${r.note ? "\n" + r.note : ""}`, back); return; }
    case "close": await edit(await closeAll(), back); return;
    case "time": await edit("⏰ <b>How often should a question be posted?</b>\n\nCustom: <code>/settime 45</code> (minutes) or <code>/settime 2h</code>", [[30, 60, 120].map((m) => ({ text: m < 60 ? `${m} min` : `${m / 60} h`, callback_data: `ad:iv:${m}` })), [180, 360, 720].map((m) => ({ text: `${m / 60} h`, callback_data: `ad:iv:${m}` })), kbBack]); return;
    case "iv": { const m = Number(arg); if (m >= 5) await edit(await textInterval(m), back); return; }
    case "order": await edit("🔀 <b>Question order</b>", [[{ text: "🔀 Random", callback_data: "ad:ord:random" }, { text: "🔢 Sequential", callback_data: "ad:ord:sequential" }], kbBack]); return;
    case "ord": if (["random", "sequential"].includes(arg)) await edit(await textOrder(arg), back); return;
    case "groups": await edit(await textGroups(), back); return;
    case "addmcq": await edit(ADD_MCQ_HELP, back); return;
    case "addjumble": await edit(ADD_JUMBLE_HELP, back); return;
    case "import": {
      await db.from("auto_settings").update({ import_until: new Date(Date.now() + 10 * 60000).toISOString() }).eq("id", 1);
      await edit("📥 <b>Import</b>\nSend the file now in this chat (within 10 minutes):\n\n• <b>TXT</b> – MCQ blocks, jumble blocks (<code>JUMBLE: SCRAMBLED</code> / <code>Ans:</code> / <code>Hint:</code>) or words (<code>WORD:</code> / <code>MEANING:</code> ...)\n• <b>JSON</b> – the file made from the old bot", back); return;
    }
    case "list": {
      const { data, count } = await db.from("auto_questions").select("id,qtype,question,scrambled,answer", { count: "exact" }).order("id", { ascending: true }).range(0, 14);
      const lines = (data || []).map((r: any) => r.qtype === "mcq" ? `#${r.id} 📝 ${esc(String(r.question).slice(0, 50))} → ${esc(r.answer)}` : `#${r.id} 🔤 ${esc(r.scrambled)} → ${esc(r.answer)}`);
      await edit(`📚 <b>Questions</b> (first 15 of ${count ?? 0})\n\n${lines.join("\n") || "none"}\n\nMore: /listquiz 2 · Delete: /delquiz ID`, back); return;
    }
    case "help": await edit(OWNER_HELP, back); return;
    case "wotd": { const p = await wotdPanel(); await edit(p.text, p.kb); return; }
    case "won": case "woff": { await db.from("auto_settings").update({ wotd_on: action === "won" }).eq("id", 1); const p = await wotdPanel(); await edit(p.text, p.kb); return; }
    case "wt": { const t = `${arg.slice(0, 2)}:${arg.slice(2)}`; await db.from("auto_settings").update({ wotd_time: t }).eq("id", 1); const p = await wotdPanel(); await edit(p.text, p.kb); return; }
    case "wpost": { const r: any = await postWotd(); await edit(`📤 Word of the Day sent to <b>${r.posted}</b> group(s)${r.word ? ` (${esc(r.word)})` : ""}.${r.note ? "\n" + r.note : ""}`, [[{ text: "⬅️ Back", callback_data: "ad:wotd" }]]); return; }
    case "wadd": await edit(ADD_WORD_HELP, [[{ text: "⬅️ Back", callback_data: "ad:wotd" }]]); return;
    case "wlist": {
      const { data, count } = await db.from("wotd_words").select("id,word", { count: "exact" }).order("id", { ascending: true }).range(0, 29);
      await edit(`📚 <b>Words</b> (first 30 of ${count ?? 0})\n\n${(data || []).map((w: any) => `#${w.id} ${esc(w.word)}`).join("\n") || "none"}\n\nMore: /listwords 2 · Delete: /delword ID`, [[{ text: "⬅️ Back", callback_data: "ad:wotd" }]]); return;
    }
  }
}


Deno.serve(async (req) => {
  const u0 = new URL(req.url);
  if (u0.searchParams.get("autopost")) { // called by the cron job every minute
    const log = (result: string) => { cronLog.push({ at: new Date().toISOString(), result: result.slice(0, 80) }); if (cronLog.length > 5) cronLog.shift(); };
    if (!AUTOPOST_KEY || u0.searchParams.get("key") !== AUTOPOST_KEY) { log(AUTOPOST_KEY ? "403 wrong key" : "403 AUTOPOST_KEY secret is not set"); return new Response("forbidden", { status: 403 }); }
    const work = autopostTick(u0.searchParams.get("force") === "1").catch((e) => { console.error(e); return { error: String((e as any)?.message ?? e) }; });
    (globalThis as any).EdgeRuntime?.waitUntil?.(work);
    const res: any = await Promise.race([work, new Promise((r) => setTimeout(() => r({ status: "posting continues in the background" }), 3000))]);
    log(JSON.stringify(res));
    return new Response(JSON.stringify(res, null, 2), { headers: { "Content-Type": "application/json" } });
  }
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
      try {
        const s = await getAuto();
        out.autopost = { enabled: !!s?.enabled, every_minutes: s?.interval_minutes, next_post: s?.next_run_at ? fmtIst(Date.parse(s.next_run_at)) : null, time_now: fmtIst(Date.now()),
          active_groups: (await activeTargets()).length, questions: (await db.from("auto_questions").select("id", { count: "exact", head: true })).count ?? 0, autopost_key_secret_set: !!AUTOPOST_KEY };
      } catch (e) { out.autopost = "ERROR: " + String((e as any)?.message ?? e); }
      out.cron_calls_seen = cronLog.length ? cronLog : "none yet - the cron job has not reached this function";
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
