// Dynamic lesson/letter config from URL (?lesson=Alphabets&letter=A), with local questions.js fallback
const urlParams = new URLSearchParams(location.search);
const ACTIVE_LESSON = (urlParams.get('lesson') || 'Alphabets').trim();
const ACTIVE_LETTER = (
  urlParams.get('letter') ||
  (location.pathname.match(/letter-([a-z])-quiz\/[^/]*$/i)?.[1] || 'A')
).trim().toUpperCase();

const IMAGES = {};
let TOTAL = 0;
function applyQuestions(list){
  Object.keys(IMAGES).forEach((k) => delete IMAGES[k]);
  list.forEach((q, i) => { IMAGES[i + 1] = { right: q.correct, left: q.other }; });
  TOTAL = list.length;
}
if (typeof QUESTIONS !== 'undefined' && Array.isArray(QUESTIONS) && QUESTIONS.length && ACTIVE_LETTER === 'A') {
  applyQuestions(QUESTIONS);
}
const CHEERS = ["Awesome!","Great job!","Hooray!","You got it!","Well done!","Super!","Fantastic!","Yay! Correct!"];
const CHEER_WORDS_SHOWN_AS = w => w.toUpperCase();
const $ = s => document.querySelector(s);

/* ---------- sound (all client-side, zero server round-trip) ---------- */
let muted = false;
try { muted = localStorage.getItem('qmute') === '1'; } catch(e){}
let ac = null;
function audio(){
  if(!ac){ try{ ac = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} }
  if(ac && ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, t0, dur, type='sine', vol=.22){
  const c = audio(); if(!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, c.currentTime+t0);
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime+t0+.02);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime+t0+dur);
  o.connect(g).connect(c.destination); o.start(c.currentTime+t0); o.stop(c.currentTime+t0+dur+.05);
}
function noise(t0, dur, filt, freq, vol, q=1){
  const c = audio(); if(!c) return;
  const n = Math.floor(c.sampleRate*dur), buf = c.createBuffer(1,n,c.sampleRate), d = buf.getChannelData(0);
  for(let i=0;i<n;i++) d[i] = Math.random()*2-1;
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = filt; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001,c.currentTime+t0);
  g.gain.exponentialRampToValueAtTime(vol,c.currentTime+t0+Math.min(.05,dur/3));
  g.gain.exponentialRampToValueAtTime(0.0001,c.currentTime+t0+dur);
  src.connect(f).connect(g).connect(c.destination); src.start(c.currentTime+t0);
}
function clapSound(){  return;
  for(let i=0;i<9;i++){ const t = i*.2 + Math.random()*.05; noise(t,.09,'bandpass',1800+Math.random()*900,.5,.8); noise(t+.02,.06,'highpass',4000,.25); }
  noise(0,1.9,'bandpass',900,.16,.6);   // crowd cheer swell
}
const sfx = {
  good(){ if(muted) return; [523,659,784,1047].forEach((f,i)=>tone(f,i*.08,.28,'triangle',.25)); },
  bad(){ if(muted) return; tone(300,0,.16,'sine',.2); tone(220,.14,.26,'sine',.2); },
  next(){ if(muted) return; tone(660,0,.07,'sine',.12); }
};

/* voice: pre-recorded MP3 clips from ../audio src/, with speechSynthesis fallback. */
const AUDIO_DIR = '../audio src/';
const CHEER_AUDIO = {
  'Awesome!': AUDIO_DIR + 'cheer_awesome.mp3.mp3',
  'Great job!': AUDIO_DIR + 'cheer_great_job.mp3.mp3',
  'Hooray!': AUDIO_DIR + 'cheer_hooray.mp3.mp3',
  'You got it!': AUDIO_DIR + 'cheer_you_got_it.mp3.mp3',
  'Well done!': AUDIO_DIR + 'cheer_well_done.mp3.mp3',
  'Super!': AUDIO_DIR + 'cheer_super.mp3.mp3',
  'Fantastic!': AUDIO_DIR + 'cheer_fantastic.mp3.mp3',
  'Yay! Correct!': AUDIO_DIR + 'cheer_yay_correct.mp3.mp3'
};
const FINISH_AUDIO = AUDIO_DIR + 'finish.mp3.mp3';
const WRONG_AUDIO = AUDIO_DIR + 'ah-ah-ah-sound-effect(wrong answer sound).mp3';
const ACHIEVEMENT_AUDIO = AUDIO_DIR + 'achivement-sound.mp3';
const clipCache = {};
let activeClip = null;
let voices = [], pickedVoice = null;
function loadVoices(){
  if(!('speechSynthesis' in window)) return;
  voices = speechSynthesis.getVoices();
  pickedVoice = voices.find(v=>/^en-IN$/i.test(v.lang)) || voices.find(v=>/^en-GB/i.test(v.lang)) || voices.find(v=>/^en/i.test(v.lang)) || null;
}
if('speechSynthesis' in window){ loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function speakFallback(text){
  if(muted || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-IN'; u.rate = .95; u.pitch = 1.35; u.volume = 1;
  if(pickedVoice) u.voice = pickedVoice;
  speechSynthesis.speak(u);
}
function playClip(src, fallbackText, onEnded){
  silence();
  if(muted) return;
  if(!src){
    if(fallbackText) speakFallback(fallbackText);
    if(onEnded) onEnded();
    return;
  }
  let clip = clipCache[src];
  if(!clip){ clip = new Audio(src); clip.preload = 'auto'; clipCache[src] = clip; }
  clip.currentTime = 0;
  clip.onended = onEnded ? () => { clip.onended = null; onEnded(); } : null;
  activeClip = clip;
  const p = clip.play();
  if(p && typeof p.catch === 'function'){
    p.catch(()=>{
      clip.onended = null;
      if(fallbackText) speakFallback(fallbackText);
      if(onEnded) onEnded();
    });
  }
}
function playSfxClip(src, fallbackFn){
  if(muted) return;
  if(!src){ if(fallbackFn) fallbackFn(); return; }
  let clip = clipCache[src];
  if(!clip){ clip = new Audio(src); clip.preload = 'auto'; clipCache[src] = clip; }
  clip.currentTime = 0;
  const p = clip.play();
  if(p && typeof p.catch === 'function'){ p.catch(()=>{ if(fallbackFn) fallbackFn(); }); }
}
let cheerBag = [], lastCheer = null;
function nextCheerWord(){
  if(!cheerBag.length){
    cheerBag = CHEERS.slice();
    for(let i=cheerBag.length-1;i>0;i--){
      const j = Math.floor(Math.random()*(i+1));
      [cheerBag[i], cheerBag[j]] = [cheerBag[j], cheerBag[i]];
    }
    if(cheerBag.length > 1 && cheerBag[cheerBag.length-1] === lastCheer){
      [cheerBag[0], cheerBag[cheerBag.length-1]] = [cheerBag[cheerBag.length-1], cheerBag[0]];
    }
  }
  lastCheer = cheerBag.pop();
  return lastCheer;
}
function cheer(){
  const word = nextCheerWord();
  if(!muted) playClip(CHEER_AUDIO[word], word);
  return word;
}
function silence(){
  if(activeClip){ try{ activeClip.onended = null; activeClip.pause(); activeClip.currentTime = 0; }catch(e){} activeClip = null; }
  try{ if(speechSynthesis.speaking||speechSynthesis.pending) speechSynthesis.cancel(); }catch(e){}
}
/* warm the speech engine on the first tap so the first cheer isn't late */
function warm(){
  audio();
  if('speechSynthesis' in window){
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
  }
  removeEventListener('pointerdown', warm);
}
addEventListener('pointerdown', warm);

/* ---------- confetti ---------- */
const cv = $('#fx'), cx = cv.getContext('2d'); let parts = [], raf = 0;
function resize(){ cv.width = innerWidth*devicePixelRatio; cv.height = innerHeight*devicePixelRatio; }
addEventListener('resize', resize); resize();
function confetti(n=110){
  const cols = ['#FF6B6B','#FFC83D','#2ED08A','#4DA3FF','#8B6CFF','#FF9FB5'];
  for(let i=0;i<n;i++) parts.push({x:innerWidth/2+(Math.random()-.5)*160, y:innerHeight*.45,
    vx:(Math.random()-.5)*16, vy:-Math.random()*16-4, r:Math.random()*7+4, c:cols[i%cols.length],
    rot:Math.random()*6, vr:(Math.random()-.5)*.4, life:0, shape:i%3});
  if(!raf) raf = requestAnimationFrame(tick);
}
function tick(){
  cx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0); cx.clearRect(0,0,innerWidth,innerHeight);
  parts.forEach(p=>{ p.vy+=.45; p.vx*=.99; p.x+=p.vx; p.y+=p.vy; p.rot+=p.vr; p.life++;
    cx.save(); cx.translate(p.x,p.y); cx.rotate(p.rot); cx.fillStyle=p.c; cx.globalAlpha=Math.max(0,1-p.life/110);
    if(p.shape===0) cx.fillRect(-p.r,-p.r/2,p.r*2,p.r); else if(p.shape===1){cx.beginPath();cx.arc(0,0,p.r/1.5,0,7);cx.fill();}
    else {cx.beginPath();cx.moveTo(0,-p.r);cx.lineTo(p.r,p.r);cx.lineTo(-p.r,p.r);cx.fill();}
    cx.restore(); });
  parts = parts.filter(p=>p.life<110);
  raf = parts.length ? requestAnimationFrame(tick) : 0;
  if(!parts.length) cx.clearRect(0,0,innerWidth,innerHeight);
}

/* ---------- celebration: balloons, chocolate shower, colour papers, clapping hands ---------- */
const fxl = $('#fxlayer');
const rnd = (a,b)=>a+Math.random()*(b-a);
const COLS = ['#FF6B6B','#FFC83D','#2ED08A','#4DA3FF','#8B6CFF','#FF9FB5'];
function add(el, ms){ fxl.appendChild(el); setTimeout(()=>el.remove(), ms); }
function balloons(n=12){
  for(let i=0;i<n;i++){
    const c = COLS[i%COLS.length], d = rnd(3.8,5.6), el = document.createElement('div');
    el.className = 'balloon';
    el.style.cssText = `left:${rnd(2,92)}%;--d:${d}s;--dl:${rnd(0,1.1)}s;--sw:${rnd(-50,50)}px;width:${rnd(54,84)}px`;
    el.innerHTML = `<svg viewBox="0 0 70 120"><ellipse cx="35" cy="36" rx="28" ry="34" fill="${c}"/>
      <ellipse cx="25" cy="22" rx="7" ry="11" fill="#fff" opacity=".45" transform="rotate(-25 25 22)"/>
      <path d="M31 69h8l-4 7z" fill="${c}"/><path d="M35 76q-8 14 0 24t0 20" fill="none" stroke="#6B6A99" stroke-width="2"/></svg>`;
    add(el,(d+1.2)*1000);
  }
}
function chocolates(n=22){
  const items = ['🍫','🍫','🍬','🍭','🍩','🍪','🧁'];
  for(let i=0;i<n;i++){
    const d = rnd(2.4,3.8), el = document.createElement('div');
    el.className = 'drop'; el.textContent = items[i%items.length];
    el.style.cssText = `left:${rnd(1,95)}%;--d:${d}s;--dl:${rnd(.1,1.4)}s;--rt:${rnd(-360,360)}deg;font-size:${rnd(28,46)}px`;
    add(el,(d+1.6)*1000);
  }
}
function papers(n=40){            // coloured papers that fade in while falling
  for(let i=0;i<n;i++){
    const d = rnd(2.6,4.2), el = document.createElement('div');
    el.className = 'paper';
    el.style.cssText = `left:${rnd(0,98)}%;--d:${d}s;--dl:${rnd(0,1.6)}s;--rt:${rnd(-540,540)}deg;background:${COLS[i%COLS.length]};border-radius:${i%3?'2px':'50%'}`;
    add(el,(d+1.8)*1000);
  }
}
function clapHands(){ const el = document.createElement('div'); el.className='clap'; el.textContent='👏'; add(el,1900); }
function banner(word){ const el = document.createElement('div'); el.className='banner'; el.textContent = word.toUpperCase(); add(el,2300); }
function celebrate(word){ banner(word); balloons(); chocolates(); papers(); clapHands(); clapSound(); confetti(60); }

/* ---------- icons ---------- */
const STAR = '<svg class="star" viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
const ICON_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
const TICK = '<svg class="tick" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CROSS = '<svg class="x" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const HAND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11V5a1.6 1.6 0 0 1 3.2 0v5l4.3.9a2 2 0 0 1 1.5 2.3L17 19a2 2 0 0 1-2 1.7H11a2 2 0 0 1-1.6-.8L5.5 14.5a1.5 1.5 0 0 1 2.3-1.9L9 14"/></svg>';
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

/* ---------- game state ---------- */
let order = [], idx = 0, locked = false, firstTry = [];
const MOUTH = {smile:'M48 80 Q60 94 72 80', open:'M46 78 Q60 102 74 78 Z', oops:'M48 90 Q60 78 72 90'};
function mouth(kind){ const m=$('#mouth'); m.setAttribute('d',MOUTH[kind]); m.setAttribute('fill', kind==='open'?'#FF6B6B':'none'); }
function setMascot(cls){ const m=$('#mascot'); m.classList.remove('cheer','oops'); void m.getBoundingClientRect(); if(cls) m.classList.add(cls); }

let savedFinishedCount = 0;

function loadSavedProgress(){
  import('../landing-page/progress-service.js')
    .then(({ getLetterFinishedTask }) =>
      getLetterFinishedTask({ lesson_name: ACTIVE_LESSON, letter_name: ACTIVE_LETTER })
    )
    .then((count) => {
      savedFinishedCount = Number(count) || 0;
      drawStars();
    })
    .catch(() => {});
}

function drawStars(){
  const prevDone = Math.min(savedFinishedCount, TOTAL);
  $('#stars').innerHTML = Array.from({length:TOTAL},(_,i)=>
    STAR.replace('class="star"',`class="star ${i<prevDone?'done-prev':''} ${i<idx?'on':''} ${i===idx?'now':''}"`)).join('');
}
function newGame(){
  order = Array.from({length:TOTAL},()=>Math.random()<.5?'left':'right'); // side holding the correct picture
  idx = 0; firstTry = []; parts = []; fxl.innerHTML = '';
  $('#finish').classList.add('hidden'); $('#game').classList.remove('hidden');
  render();
}
function render(){
  locked = false; mouth('smile'); setMascot(null); drawStars();
  const q = idx+1, correctSide = order[idx];
  const sides = ['left','right'];
  const asset = s => s===correctSide ? 'right' : 'left';   // "right" source image = the A picture
  $('#choices').innerHTML = sides.map(s=>`
    <button class="card ${s==='left'?'l':'r'}" data-side="${s}" aria-label="Picture ${s==='left'?1:2}">
      <div class="pic"><img alt="" src="${IMAGES[q][asset(s)]}" draggable="false"></div>
      <span class="badge">${TICK}${CROSS}</span>
    </button>`).join('');
  $('#actions').innerHTML = `<div class="hint">${HAND} Tap a picture</div>`;
  document.querySelectorAll('.card').forEach(b=>b.addEventListener('click',()=>answer(b)));
  // preload next question's images so the switch is instant
  if(IMAGES[q+1]) [IMAGES[q+1].left,IMAGES[q+1].right].forEach(u=>{const i=new Image();i.src=u;});
}
function trackFinishedTask(){
  import('../landing-page/progress-service.js')
    .then(({ incrementLetterTask }) =>
      incrementLetterTask({ lesson_name: ACTIVE_LESSON, letter_name: ACTIVE_LETTER })
    )
    .then((res) => {
      if (res?.updated && typeof res.finsihed_task === 'number') {
        savedFinishedCount = res.finsihed_task;
        drawStars();
      }
    })
    .catch((err) => console.warn('Progress task update skipped:', err));
}
function answer(btn){
  if(locked) return;
  const side = btn.dataset.side;
  if(side === order[idx]){
    locked = true;
    btn.classList.add('ok');
    document.querySelectorAll('.card').forEach(c=>{ c.disabled = true; if(c!==btn){ c.classList.remove('bad'); c.classList.add('dim'); } });
    sfx.good(); celebrate(cheer()); mouth('open'); setMascot('cheer');
    if(firstTry[idx] === undefined) firstTry[idx] = true;
    const last = idx === TOTAL-1;
    $('#actions').innerHTML = `<span class="msg good">🌟 Awesome! Correct! 🌟</span><button class="btn" id="next">${last?'Finish':'Next'} ${ARROW}</button>`;
    $('#next').addEventListener('click',()=>{ trackFinishedTask(); silence(); fxl.innerHTML = ''; sfx.next(); idx++; idx>=TOTAL ? finish() : render(); });
    $('#next').focus({preventScroll:true});
  } else {
    playSfxClip(WRONG_AUDIO, () => sfx.bad()); firstTry[idx] = false;
    btn.classList.remove('bad'); void btn.offsetWidth; btn.classList.add('bad');
    mouth('oops'); setMascot('oops');
    $('#actions').innerHTML = `<span class="msg bad">Oops! Try the other one</span>`;
    setTimeout(()=>{ if(!locked){ btn.classList.remove('bad'); mouth('smile'); } }, 900);
  }
}
function finish(){
  drawStars();
  $('#game').classList.add('hidden'); $('#finish').classList.remove('hidden');
  $('#donestars').innerHTML = Array.from({length:TOTAL},()=>STAR.replace('class="star"','class="star on"')).join('');
  confetti(180); setTimeout(()=>confetti(120),500); balloons(16); chocolates(26); papers(50); clapHands(); clapSound();
  if(!muted){
    playClip(ACHIEVEMENT_AUDIO, '', () => {
      if(!muted) playClip(FINISH_AUDIO, 'Fantastic work! You did it!');
    });
  }
  sfx.good();
}
function applyLessonChrome(promptText){
  document.title = `Letter ${ACTIVE_LETTER} Picture Quiz`;
  const logoEl = $('.logo');
  if (logoEl) logoEl.textContent = ACTIVE_LETTER;
  const bigAEl = $('.bigA');
  if (bigAEl) bigAEl.textContent = ACTIVE_LETTER;
  const finishTextEl = $('#finish p');
  if (finishTextEl) finishTextEl.textContent = `All pictures with the letter ${ACTIVE_LETTER} found!`;

  const headingEl = $('.bubble h1');
  if (headingEl) {
    const text = promptText || `Which picture starts with ${ACTIVE_LETTER}?`;
    const escaped = text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    headingEl.innerHTML = escaped.replace(new RegExp(`\\b(${ACTIVE_LETTER})\\b`), '<b>$1</b>');
  }
}

const nextLetterBtn = $('#nextLetter');
if(nextLetterBtn){
  const code = ACTIVE_LETTER.toLowerCase().charCodeAt(0);
  if(code >= 97 && code < 122){
    const next = String.fromCharCode(code + 1).toUpperCase();
    nextLetterBtn.href = `?lesson=${encodeURIComponent(ACTIVE_LESSON)}&letter=${next}`;
    nextLetterBtn.innerHTML = `Next: Letter ${next} ${ARROW}`;
  } else {
    nextLetterBtn.href = '../landing-page/lessons.html#alphabet';
    nextLetterBtn.innerHTML = `All Lessons ${ARROW}`;
  }
}
$('#again').addEventListener('click',()=>{ silence(); newGame(); });
function paintMute(){ $('#mute').innerHTML = muted ? ICON_OFF : ICON_ON; }
$('#mute').addEventListener('click',()=>{ muted=!muted; try{localStorage.setItem('qmute',muted?'1':'0');}catch(e){} if(muted) silence(); paintMute(); });

const exitModal = $('#exitModal');
const exitBtn = $('#exitBtn');
const exitYes = $('#exitYes');
const exitNo = $('#exitNo');
function closeExitModal(){
  if(!exitModal) return;
  exitModal.classList.add('hidden');
  exitBtn?.focus({preventScroll:true});
}
if(exitBtn && exitModal){
  exitBtn.addEventListener('click',()=>{
    exitModal.classList.remove('hidden');
    exitNo?.focus({preventScroll:true});
  });
  exitNo?.addEventListener('click', closeExitModal);
  exitYes?.addEventListener('click',()=>{
    silence();
    window.location.href = '../landing-page/lessons.html#alphabet';
  });
  exitModal.addEventListener('click',(e)=>{ if(e.target === exitModal) closeExitModal(); });
  document.addEventListener('keydown',(e)=>{
    if(e.key === 'Escape' && !exitModal.classList.contains('hidden')) closeExitModal();
  });
}

paintMute();
applyLessonChrome();

function showQuizSkeleton(){
  if (!TOTAL) {
    $('#stars').innerHTML = Array.from({length:6},()=>STAR).join('');
  } else {
    drawStars();
  }
  $('#choices').innerHTML = `
    <div class="card-skeleton" aria-hidden="true"><div class="card-skeleton__inner"></div></div>
    <div class="card-skeleton" aria-hidden="true"><div class="card-skeleton__inner"></div></div>`;
  $('#actions').innerHTML = `<div class="hint skeleton-pill" role="status" aria-live="polite">Loading quiz…</div>`;
}

async function initQuiz(){
  showQuizSkeleton();
  try {
    const { requireAuth } = await import('../landing-page/auth-service.js');
    const authedUser = await requireAuth('../landing-page/SOLO Kids Login Page (1).html');
    if (!authedUser) return;
  } catch (err) {
    window.location.replace('../landing-page/SOLO Kids Login Page (1).html');
    return;
  }
  try {
    const { fetchLessonQuestions } = await import('../landing-page/lesson-service.js');
    const lessonData = await fetchLessonQuestions({
      lesson: ACTIVE_LESSON,
      letter_name: ACTIVE_LETTER,
      assetPrefix: '../'
    });
    if (lessonData && lessonData.questions.length) {
      applyQuestions(lessonData.questions);
      applyLessonChrome(lessonData.prompt);
      newGame();
      loadSavedProgress();
      return;
    }
  } catch (err) {
    console.warn('Could not fetch Firestore Lesson, using local fallback if available:', err);
  }

  if (TOTAL > 0) {
    newGame();
    loadSavedProgress();
  } else {
    $('#choices').innerHTML = `<div class="msg bad" style="grid-column:1/-1">No questions found in Firestore for ${ACTIVE_LESSON} (${ACTIVE_LETTER}) yet.</div>`;
  }
}

initQuiz();
