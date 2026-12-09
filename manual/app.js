(function () {
  "use strict";
  var M = window.MANUAL.mods;
  var KEY = "snackManualDone";
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var done = {};
  try { (JSON.parse(localStorage.getItem(KEY) || "[]") || []).forEach(function (k) { done[k] = 1; }); } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(Object.keys(done))); } catch (e) {} }
  function id(m, l) { return m + "-" + l; }
  function total() { return M.reduce(function (n, m) { return n + m.lessons.length; }, 0); }
  function modDone(m) { return M[m].lessons.every(function (_, l) { return done[id(m, l)]; }); }
  function pad(n) { return ("00" + n).slice(-3); }
  function nextLesson(m, l) { if (l + 1 < M[m].lessons.length) return [m, l + 1]; if (m + 1 < M.length) return [m + 1, 0]; return null; }
  function prevLesson(m, l) { if (l > 0) return [m, l - 1]; if (m > 0) return [m - 1, M[m - 1].lessons.length - 1]; return null; }
  function firstTodo() { for (var m = 0; m < M.length; m++) for (var l = 0; l < M[m].lessons.length; l++) if (!done[id(m, l)]) return [m, l]; return [0, 0]; }
  function parse() { var h = location.hash.match(/^#\/m\/(\d+)\/(\d+)/); if (h && M[+h[1]] && M[+h[1]].lessons[+h[2]]) return [+h[1], +h[2]]; return firstTodo(); }
  function go(m, l) { location.hash = "#/m/" + m + "/" + l; }

  var speaking = null;
  function stopSpeak() { try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} speaking = null; var b = document.querySelector(".say"); if (b) { b.classList.remove("on"); b.querySelector("span").textContent = "소리로 듣기"; } }
  function speak(text, btn) {
    if (!window.speechSynthesis) return;
    if (speaking) { stopSpeak(); return; }
    var u = new SpeechSynthesisUtterance(text); u.lang = "ko-KR"; u.rate = 0.95;
    u.onend = function () { stopSpeak(); };
    speaking = u; btn.classList.add("on"); btn.querySelector("span").textContent = "멈추기"; speechSynthesis.speak(u);
  }

  function render() {
    stopSpeak();
    var p = parse(), mi = p[0], li = p[1], mod = M[mi], les = mod.lessons[li], key = id(mi, li);
    document.title = les.t + " | 스낵큐레이션 매뉴얼";
    // 위쪽 진도
    var cnt = Object.keys(done).length;
    $("progTxt").textContent = "내 진도 " + cnt + " / " + total() + " 수업";
    $("stamps").innerHTML = M.map(function (m, i) {
      return '<button type="button" data-m="' + i + '" class="' + (modDone(i) ? "got " : "") + (i === mi ? "cur" : "") + '" aria-label="' + (i + 1) + '단계 ' + esc(m.t) + (modDone(i) ? ", 완료" : "") + '" title="' + esc(m.t) + '">' + (modDone(i) ? "✓" : i + 1) + '</button>';
    }).join("");
    // 채팅 본문
    var h = '<span class="chip">단계 ' + (mi + 1) + ". " + esc(mod.t) + '</span><h2>' + esc(les.t) + '</h2>'
      + '<button type="button" class="say" id="say"><span>소리로 듣기</span></button>'
      + '<div class="row"><img src="img/dudu.png" alt="두두"><div class="bub">' + esc(les.d) + '</div></div>'
      + '<div class="row r"><img src="img/pepi.png" alt="페피"><div class="bub">' + esc(les.p) + '</div></div>'
      + '<div class="pages">';
    for (var n = les.pg[0]; n <= les.pg[1]; n++) {
      h += '<button type="button" class="pg" data-pg="' + n + '"><img loading="lazy" src="pages/p' + pad(n) + '.jpg" alt="매뉴얼 ' + n + '쪽 사진과 설명"><span>매뉴얼 ' + n + '쪽, 눌러서 크게 보기</span></button>';
    }
    h += '</div><div class="row"><img src="img/dudu.png" alt="두두"><div class="bub"><b>핵심!</b> ' + esc(les.k) + '</div></div>';
    if (les.q) {
      h += '<div class="quiz"><p>퀴즈! ' + esc(les.q.q) + '</p><div class="ans">' + les.q.a.map(function (a, i) { return '<button type="button" data-a="' + i + '">' + esc(a) + '</button>'; }).join("") + '</div><div class="fb" id="fb" role="status"></div></div>';
    }
    h += '<button type="button" class="done" id="doneBtn"' + (done[key] ? " disabled" : "") + (les.q && !done[key] ? ' hidden' : '') + '>' + (done[key] ? "이 수업은 다 봤어요 ✓" : "다 봤어요") + '</button>';
    var pv = prevLesson(mi, li), nx = nextLesson(mi, li);
    h += '<div class="nav"><button type="button" id="pv"' + (pv ? "" : " disabled") + '>이전 수업</button><button type="button" id="nx" class="go"' + (nx ? "" : " disabled") + '>' + (nx ? "다음 수업" : "마지막 수업") + '</button></div>';
    $("chat").innerHTML = h; $("chat").scrollTop = 0;
    // TV
    var tv = $("tv");
    if (les.v && les.v !== "slot") { tv.className = "tv"; tv.innerHTML = '<video controls playsinline preload="metadata" src="' + esc(les.v) + '"></video><p>두두와 페피의 안내 영상</p>'; }
    else if (les.v === "slot") { tv.className = "tv"; tv.innerHTML = '<div class="slot"><div><img src="img/dudu.png" alt=""> <img src="img/pepi.png" alt=""><b>안내 영상 준비 중이에요</b><small>곧 두두와 페피가 영상으로 알려 줄게요</small></div></div>'; }
    else { tv.className = "tv plain"; tv.innerHTML = '<small>오늘의 한 줄</small><p>' + esc(les.k) + '</p>'; }
    // 수업 순서
    $("course").innerHTML = '<h3>단계 ' + (mi + 1) + ". " + esc(mod.t) + ' 수업 순서</h3><div class="lst">' + mod.lessons.map(function (x, i) {
      var d = done[id(mi, i)];
      return '<button type="button" data-l="' + i + '" class="' + (d ? "d " : "") + (i === li ? "c" : "") + '"><i>' + (d ? "✓" : i + 1) + '</i>' + esc(x.t) + (i === li ? "<small>지금 여기</small>" : x.v ? "<small>영상</small>" : "") + '</button>';
    }).join("") + '</div>';
    bind(mi, li, les, key, nx, pv);
  }
  function bind(mi, li, les, key, nx, pv) {
    var chat = $("chat");
    $("say").onclick = function () { speak([les.d, les.p, "핵심. " + les.k].join(" "), this); };
    chat.querySelectorAll("[data-pg]").forEach(function (b) { b.onclick = function () { var z = $("zoom"); z.querySelector("img").src = "pages/p" + pad(+b.dataset.pg) + ".jpg"; z.hidden = false; z.querySelector("button").focus(); }; });
    var mark = function () { done[key] = 1; save(); render(); };
    if ($("doneBtn")) $("doneBtn").onclick = function () { if (!done[key]) mark(); };
    chat.querySelectorAll("[data-a]").forEach(function (b) {
      b.onclick = function () {
        var i = +b.dataset.a, ok = i === les.q.ans, fb = $("fb");
        chat.querySelectorAll("[data-a]").forEach(function (x) { x.classList.remove("ok", "no"); });
        b.classList.add(ok ? "ok" : "no");
        fb.textContent = ok ? "딩동댕! " + les.q.w : "땡! 다시 생각해 봐요. 사진과 핵심을 한 번 더 볼까요?";
        if (ok) { done[key] = 1; save(); document.getElementById("progTxt").textContent = "내 진도 " + Object.keys(done).length + " / " + total() + " 수업"; var d = $("doneBtn"); d.hidden = false; d.disabled = true; d.textContent = "이 수업은 다 봤어요 ✓"; $("stamps").innerHTML = $("stamps").innerHTML; refreshSide(mi, li); }
      };
    });
    if ($("pv")) $("pv").onclick = function () { if (pv) go(pv[0], pv[1]); };
    if ($("nx")) $("nx").onclick = function () { if (nx) go(nx[0], nx[1]); };
    $("stamps").querySelectorAll("button").forEach(function (b) { b.onclick = function () { go(+b.dataset.m, 0); }; });
    $("course").querySelectorAll("[data-l]").forEach(function (b) { b.onclick = function () { go(mi, +b.dataset.l); }; });
  }
  function refreshSide(mi, li) {
    var cnt = Object.keys(done).length; $("progTxt").textContent = "내 진도 " + cnt + " / " + total() + " 수업";
    var btns = $("stamps").querySelectorAll("button"); btns.forEach(function (b, i) { var g = modDone(i); b.classList.toggle("got", g); b.textContent = g ? "✓" : i + 1; });
    $("course").querySelectorAll("[data-l]").forEach(function (b, i) { var d = done[id(mi, i)]; b.classList.toggle("d", !!d); b.querySelector("i").textContent = d ? "✓" : i + 1; });
  }
  $("zoom").onclick = function (e) { if (e.target === this || e.target.closest(".zoom__x")) this.hidden = true; };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") $("zoom").hidden = true; });
  window.addEventListener("hashchange", render);
  render();
})();
