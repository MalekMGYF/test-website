// Style reminder: audio is the centre of the game; local IndexedDB makes the test self-contained while the UI keeps the phrase and answer state immediately legible.

const app = document.querySelector("#app");
const QUESTIONS_KEY = "song-complete-demo-questions-v1";
const DB_NAME = "song-complete-demo-audio-v1";
const STORE_NAME = "clips";
const MAX_AUDIO_BYTES = 3_500_000;

const SAMPLE_QUESTION = {
  id: "demo-question-1",
  title: "سؤال تجريبي",
  prompt: "بس آه لفيت حياتي دوران\nمن الإسكندرية للقاهرة لـ…",
  fullLine: "بس آه لفيت حياتي دوران من الإسكندرية للقاهرة لـ أسوان.",
  choices: ["أسوان", "المطارات", "آخر شارع", "نهاية المشوار"],
  correctIndex: 0,
  introAudioId: null,
  answerAudioId: null,
  createdAt: Date.now()
};

let questions = readQuestions();
let activeIndex = 0;
let answeredIndex = null;
let currentAudio = null;
let toastTimer = null;

function escapeHTML(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function readQuestions() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUESTIONS_KEY) || "[]");
    return Array.isArray(saved) && saved.length ? saved : [structuredClone(SAMPLE_QUESTION)];
  } catch {
    return [structuredClone(SAMPLE_QUESTION)];
  }
}

function saveQuestions() {
  localStorage.setItem(QUESTIONS_KEY, JSON.stringify(questions));
}

function openAudioDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveAudio(file) {
  if (!file) return null;
  if (!file.type.startsWith("audio/")) throw new Error("ارفع ملف صوت فقط.");
  if (file.size > MAX_AUDIO_BYTES) throw new Error("المقطع كبير للتجربة المحلية. خلّيه أقل من 3.5 ميجابايت.");
  const id = `clip-${crypto.randomUUID()}`;
  const db = await openAudioDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(file, id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return id;
}

async function getAudio(id) {
  if (!id) return null;
  const db = await openAudioDB();
  const clip = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return clip;
}

async function deleteAudio(id) {
  if (!id) return;
  const db = await openAudioDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

function activeQuestion() {
  if (!questions.length) return null;
  activeIndex = Math.min(activeIndex, questions.length - 1);
  return questions[activeIndex];
}

function showToast(message) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.remove(), 3100);
}

function stopAudio() {
  if (!currentAudio) return;
  currentAudio.pause();
  if (currentAudio.src.startsWith("blob:")) URL.revokeObjectURL(currentAudio.src);
  currentAudio = null;
  document.querySelector(".audio-console")?.classList.remove("is-playing");
  document.querySelector("#audio-status")?.classList.remove("is-playing");
  const status = document.querySelector("#audio-status");
  if (status) status.textContent = "جاهز للتشغيل";
}

async function playQuestionAudio(kind) {
  const question = activeQuestion();
  if (!question) return;
  const id = kind === "intro" ? question.introAudioId : question.answerAudioId;
  if (!id) {
    showToast(kind === "intro" ? "لسه مفيش مقطع مرفوع للسؤال ده." : "لسه مفيش مقطع كامل مرفوع للسؤال ده.");
    return;
  }
  try {
    stopAudio();
    const blob = await getAudio(id);
    if (!blob) throw new Error("المقطع غير موجود في هذا المتصفح.");
    const audio = new Audio(URL.createObjectURL(blob));
    currentAudio = audio;
    const consoleCard = document.querySelector(".audio-console");
    const status = document.querySelector("#audio-status");
    consoleCard?.classList.add("is-playing");
    status?.classList.add("is-playing");
    if (status) status.textContent = kind === "intro" ? "شغال: الجزء الناقص" : "شغال: الجملة الكاملة";
    audio.onended = () => stopAudio();
    audio.onerror = () => { stopAudio(); showToast("تعذر تشغيل المقطع. جرّب ترفعه من جديد."); };
    await audio.play();
  } catch (error) {
    stopAudio();
    showToast(error.message || "حصلت مشكلة في تشغيل الصوت.");
  }
}

function gameHeader() {
  return `
    <header class="topbar">
      <a class="brand" href="#play" aria-label="العودة للعبة">
        <span class="brand-mark">▶</span>
        <span><strong>كمل الأغنية</strong><small>نسخة تجربة مستقلة</small></span>
      </a>
      <nav class="top-nav" aria-label="التنقل">
        <a href="#play" data-route="play">اللعبة</a>
        <a href="#admin" data-route="admin">إدارة الأسئلة</a>
      </nav>
    </header>
  `;
}

function waveform() {
  const heights = [18, 31, 44, 24, 38, 17, 46, 31, 40, 21, 35, 16, 28];
  return `<div class="wave" aria-hidden="true">${heights.map((height, index) => `<span style="--h:${height}px;--d:${index * .05}s"></span>`).join("")}</div>`;
}

function renderPlay() {
  stopAudio();
  const question = activeQuestion();
  if (!question) {
    app.innerHTML = `<main class="app-shell">${gameHeader()}<section class="empty-state"><span class="brand-mark">♪</span><h2>لسه مفيش أسئلة</h2><p>ادخل لوحة الإدارة، واكتب السؤال وارفع المقطعين الصوتيين، وبعدها ارجع اختبر اللعب فورًا.</p><a class="play-button" href="#admin">افتح لوحة الإدارة</a></section></main>`;
    return;
  }
  const routeLinks = document.querySelectorAll("[data-route]");
  const result = answeredIndex === null ? "" : renderResult(question);
  app.innerHTML = `
    <main class="app-shell">
      ${gameHeader()}
      <section class="game-intro">
        <div>
          <span class="eyebrow">تحدي السطر التالي</span>
          <h1>اسمع الجزء… وكمل السطر.</h1>
          <p>اختار التكملة الصحيحة من أربع إجابات. بعد إجابتك الجملة كاملة تظهر، ولو رفعت المقطع الكامل هيتشغل تلقائيًا.</p>
        </div>
        <span class="round-chip">سؤال ${activeIndex + 1} من ${questions.length}</span>
      </section>
      <section class="game-layout">
        <article class="lyric-card">
          <div class="song-meta"><i></i><span>${escapeHTML(question.title || "بدون عنوان")}</span></div>
          <div class="lyric-line">${escapeHTML(question.prompt).replace("…", '<span class="blank-word">؟</span>')}</div>
          <div class="answers">
            ${question.choices.map((choice, index) => `<button class="answer ${answerClass(question, index)}" type="button" data-answer="${index}" data-key="${["أ", "ب", "ج", "د"][index]}" ${answeredIndex !== null ? "disabled" : ""}>${escapeHTML(choice)}</button>`).join("")}
          </div>
          ${result}
        </article>
        <aside class="audio-console ${currentAudio ? "is-playing" : ""}">
          <div class="console-top"><div><span class="eyebrow">المقطع الصوتي</span><h2>اسمع قبل ما تختار</h2></div><span id="audio-status" class="audio-status">جاهز للتشغيل</span></div>
          <div class="wave-stage"><div class="disc"></div>${waveform()}</div>
          <div class="audio-actions">
            <button class="play-button" id="play-intro" type="button">▶ شغّل الجزء الناقص</button>
            ${answeredIndex !== null ? `<button class="next-button" id="play-full" type="button">♫ اسمع الجملة الكاملة</button>` : ""}
            <button class="next-button" id="next-question" type="button">السؤال اللي بعده ←</button>
          </div>
          <p class="audio-hint">المقاطع تترفع من لوحة الإدارة وتحفظ داخل نفس المتصفح في نسخة التجربة.</p>
          <p class="mini-note"><strong>للتجربة فقط:</strong> استخدم مقاطع تملك حق استخدامها أو لديك إذن بها.</p>
        </aside>
      </section>
    </main>
  `;
  routeLinks.forEach((link) => link.classList.toggle("active", link.dataset.route === "play"));
  document.querySelectorAll("[data-answer]").forEach((button) => button.addEventListener("click", () => answerQuestion(Number(button.dataset.answer))));
  document.querySelector("#play-intro")?.addEventListener("click", () => playQuestionAudio("intro"));
  document.querySelector("#play-full")?.addEventListener("click", () => playQuestionAudio("full"));
  document.querySelector("#next-question")?.addEventListener("click", nextQuestion);
}

function answerClass(question, index) {
  if (answeredIndex === null) return "";
  if (index === question.correctIndex) return "correct";
  if (index === answeredIndex) return "wrong";
  return "";
}

function renderResult(question) {
  const isCorrect = answeredIndex === question.correctIndex;
  return `
    <div class="result-panel ${isCorrect ? "" : "wrong"}">
      <span class="result-icon">${isCorrect ? "✓" : "!"}</span>
      <span><strong>${isCorrect ? "صح! حافظ السطر كويس." : "مش دي… بس الجملة الكاملة ظهرت."}</strong><small>${escapeHTML(question.fullLine)}</small></span>
    </div>`;
}

function answerQuestion(index) {
  if (answeredIndex !== null) return;
  answeredIndex = index;
  renderPlay();
  const question = activeQuestion();
  if (question?.answerAudioId) window.setTimeout(() => playQuestionAudio("full"), 420);
}

function nextQuestion() {
  stopAudio();
  activeIndex = (activeIndex + 1) % questions.length;
  answeredIndex = null;
  renderPlay();
}

function formTemplate(question = null) {
  const item = question || { title: "", prompt: "", fullLine: "", choices: ["", "", "", ""], correctIndex: 0 };
  return `
    <form id="question-form">
      <input type="hidden" name="id" value="${escapeHTML(question?.id || "")}" />
      <div class="form-grid">
        <div class="field full"><label for="title">اسم الأغنية أو عنوان داخلي</label><input id="title" name="title" value="${escapeHTML(item.title)}" placeholder="مثال: سؤال الأسبوع الأول" required /></div>
        <div class="field"><label for="prompt">السطر قبل الكلمة الناقصة</label><textarea id="prompt" name="prompt" placeholder="اكتب السطر وانتهِ بـ …" required>${escapeHTML(item.prompt)}</textarea><small>اكتب علامة «…» في مكان الكلمة أو الجملة الناقصة.</small></div>
        <div class="field"><label for="fullLine">الجملة الكاملة بعد الإجابة</label><textarea id="fullLine" name="fullLine" placeholder="اكتب السطر كاملًا كما سيظهر بعد الإجابة" required>${escapeHTML(item.fullLine)}</textarea><small>دي هتظهر للّاعب بعد الصح أو الغلط.</small></div>
        <div class="field full"><label>الاختيارات الأربعة</label><div class="choice-builder">${item.choices.map((choice, index) => `<span class="choice-input"><span>${["أ", "ب", "ج", "د"][index]}</span><input name="choice${index}" value="${escapeHTML(choice)}" placeholder="الاختيار ${index + 1}" required /></span>`).join("")}</div></div>
        <div class="field full"><label>الإجابة الصحيحة</label><div class="correct-pick">${[0, 1, 2, 3].map((index) => `<label><input type="radio" name="correctIndex" value="${index}" ${Number(item.correctIndex) === index ? "checked" : ""} /> الاختيار ${["أ", "ب", "ج", "د"][index]}</label>`).join("")}</div></div>
        <div class="field"><label>مقطع قبل الإجابة</label><div class="audio-upload"><strong>${question?.introAudioId ? "مقطع تم رفعه بالفعل" : "ارفع الجزء الذي يسمعه اللاعب أولًا"}</strong><span>MP3 أو M4A أو WAV، بحد أقصى 3.5 ميجابايت.</span><input name="introAudio" type="file" accept="audio/*" /></div></div>
        <div class="field"><label>المقطع الكامل بعد النتيجة</label><div class="audio-upload"><strong>${question?.answerAudioId ? "مقطع تم رفعه بالفعل" : "ارفع الجملة كاملة"}</strong><span>يشتغل تلقائيًا بعد الإجابة لو تم رفعه.</span><input name="answerAudio" type="file" accept="audio/*" /></div></div>
      </div>
      <div class="admin-actions"><button class="save-button" type="submit">${question ? "حفظ التعديلات" : "إضافة السؤال للمكتبة"}</button><button class="subtle-button" type="button" id="clear-form">سؤال جديد</button></div>
    </form>`;
}

function questionListTemplate() {
  if (!questions.length) return `<div class="empty-state"><h2>المكتبة فاضية</h2><p>أضف أول سؤال من النموذج عشان يظهر هنا.</p></div>`;
  return `<div class="library-list">${questions.map((question, index) => `
    <article class="question-item">
      <div class="question-item-top"><div><h3>${escapeHTML(question.title)}</h3><p>${escapeHTML(question.prompt)}</p></div><span class="round-chip">${index + 1}</span></div>
      <div class="question-badges"><span>${question.introAudioId ? "✓ مقطع البداية" : "— بدون مقطع بداية"}</span><span>${question.answerAudioId ? "✓ مقطع كامل" : "— بدون مقطع كامل"}</span><span>صح: ${["أ", "ب", "ج", "د"][question.correctIndex]}</span></div>
      <div class="question-actions"><button class="icon-button" type="button" data-edit="${question.id}">تعديل</button><button class="icon-button danger" type="button" data-delete="${question.id}">حذف</button></div>
    </article>`).join("")}</div>`;
}

function renderAdmin(editId = "") {
  stopAudio();
  const editingQuestion = questions.find((question) => question.id === editId) || null;
  app.innerHTML = `
    <main class="app-shell">
      ${gameHeader()}
      <section class="admin-intro"><div><span class="eyebrow">لوحة إدارة مستقلة</span><h1>حضّر أسئلة اللعبة ومقاطعها.</h1><p>كل سؤال فيه سطر ناقص وأربع اختيارات ومقطعين صوتيين اختياريين.</p></div><span class="local-badge">يحفظ داخل هذا المتصفح فقط</span></section>
      <div class="notice">هذه نسخة اختبار. الأسئلة والمقاطع تحفظ في متصفح الجهاز الذي رفعتها منه، ولا تنتقل تلقائيًا لأجهزة أخرى قبل ربطها بقاعدة البيانات والتخزين.</div>
      <section class="admin-grid">
        <article class="admin-card"><h2>${editingQuestion ? "تعديل سؤال" : "أضف سؤال جديد"}</h2><p>ارفع مقطع قصير قبل الإجابة، ومقطع كامل بعد النتيجة. يمكن إضافة السؤال من غير صوت ثم تعديله لاحقًا.</p>${formTemplate(editingQuestion)}</article>
        <aside class="library-card"><h2>مكتبة الأسئلة</h2><p>${questions.length} سؤال متاح للاختبار. اضغط تعديل أو حذف من أي بطاقة.</p>${questionListTemplate()}</aside>
      </section>
    </main>`;
  document.querySelector("[data-route='admin']")?.classList.add("active");
  document.querySelector("#question-form")?.addEventListener("submit", saveQuestionFromForm);
  document.querySelector("#clear-form")?.addEventListener("click", () => renderAdmin());
  document.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => renderAdmin(button.dataset.edit)));
  document.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => removeQuestion(button.dataset.delete)));
}

async function saveQuestionFromForm(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const id = String(data.get("id") || "");
  const existing = questions.find((question) => question.id === id);
  const introFile = data.get("introAudio");
  const answerFile = data.get("answerAudio");
  const submit = form.querySelector("button[type='submit']");
  submit.disabled = true;
  submit.textContent = "جاري الحفظ…";
  try {
    const introAudioId = introFile instanceof File && introFile.size ? await saveAudio(introFile) : existing?.introAudioId || null;
    const answerAudioId = answerFile instanceof File && answerFile.size ? await saveAudio(answerFile) : existing?.answerAudioId || null;
    if (existing?.introAudioId && introAudioId !== existing.introAudioId) await deleteAudio(existing.introAudioId);
    if (existing?.answerAudioId && answerAudioId !== existing.answerAudioId) await deleteAudio(existing.answerAudioId);
    const question = {
      id: existing?.id || `question-${crypto.randomUUID()}`,
      title: String(data.get("title") || "").trim(),
      prompt: String(data.get("prompt") || "").trim(),
      fullLine: String(data.get("fullLine") || "").trim(),
      choices: [0, 1, 2, 3].map((index) => String(data.get(`choice${index}`) || "").trim()),
      correctIndex: Number(data.get("correctIndex")),
      introAudioId,
      answerAudioId,
      createdAt: existing?.createdAt || Date.now()
    };
    if (!question.prompt.includes("…")) throw new Error("حط علامة «…» مكان الجزء الناقص في السطر.");
    if (question.choices.some((choice) => !choice)) throw new Error("اكتب الاختيارات الأربعة كاملة.");
    if (existing) questions = questions.map((item) => item.id === existing.id ? question : item);
    else questions = [question, ...questions];
    saveQuestions();
    activeIndex = 0;
    showToast(existing ? "اتحفظ تعديل السؤال." : "اتضاف السؤال للمكتبة.");
    renderAdmin();
  } catch (error) {
    submit.disabled = false;
    submit.textContent = existing ? "حفظ التعديلات" : "إضافة السؤال للمكتبة";
    showToast(error.message || "حصلت مشكلة أثناء الحفظ.");
  }
}

async function removeQuestion(id) {
  const item = questions.find((question) => question.id === id);
  if (!item || !confirm(`متأكد إنك عايز تحذف سؤال «${item.title}»؟`)) return;
  await deleteAudio(item.introAudioId);
  await deleteAudio(item.answerAudioId);
  questions = questions.filter((question) => question.id !== id);
  activeIndex = 0;
  saveQuestions();
  showToast("اتحذف السؤال والمقاطع المرتبطة به.");
  renderAdmin();
}

function renderRoute() {
  const route = location.hash === "#admin" ? "admin" : "play";
  if (route === "admin") renderAdmin();
  else {
    answeredIndex = null;
    renderPlay();
  }
}

window.addEventListener("hashchange", renderRoute);
window.addEventListener("beforeunload", stopAudio);
renderRoute();
