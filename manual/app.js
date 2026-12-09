(function () {
  "use strict";
  var M = window.MANUAL.mods;
  var CO = window.COURSE || { id: "snackManual", eyebrow: "LINKAGE LAB SNACK CURATION", name: "스낵큐레이션 매뉴얼 교육", garden: false };
  var NICK_KEY = CO.id + "Nick", PRE = CO.id + "2:";
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var nick = "", done = {}, finishedAt = "";
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function loadUser(n) {
    nick = n; done = {}; finishedAt = "";
    try { var o = JSON.parse(lsGet(PRE + n.toLowerCase()) || "{}"); done = o.done || {}; finishedAt = o.finishedAt || ""; } catch (e) {}
  }
  function save() { lsSet(PRE + nick.toLowerCase(), JSON.stringify({ nick: nick, done: done, finishedAt: finishedAt })); }
  var stamp = function () { return new Date().toISOString(); };
  function fmt(iso) { if (!iso) return ""; var d = new Date(iso); return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월 " + d.getDate() + "일"; }
  var id = function (m, l) { return m + "-" + l; };
  var pad = function (n) { return ("00" + n).slice(-3); };
  function total() { return M.reduce(function (n, m) { return n + m.lessons.length; }, 0); }
  function modCount(m) { return M[m].lessons.filter(function (_, l) { return done[id(m, l)]; }).length; }
  function nextOf(m, l) { if (l + 1 < M[m].lessons.length) return [m, l + 1]; if (m + 1 < M.length) return [m + 1, 0]; return null; }
  function firstTodo() { for (var m = 0; m < M.length; m++) for (var l = 0; l < M[m].lessons.length; l++) if (!done[id(m, l)]) return [m, l]; return null; }

  function allDone() { return !firstTodo(); }
  function renderHero() {
    var cnt = Object.keys(done).length, nx = firstTodo(), tot = total();
    var h = '<div class="hero__t"><p class="eyebrow">' + esc(CO.eyebrow) + '</p>';
    if (finishedAt) {
      h += '<h1>이수 완료!<br>' + esc(nick) + '님, 축하해요</h1><p class="hero__s">' + fmt(finishedAt) + '에 ' + esc(CO.name) + '을 모두 마쳤어요.</p>'
        + '<div class="nickrow"><span class="pill">이수 완료 ' + tot + ' / ' + tot + ' 수업</span><button type="button" class="resume" id="myBtn">내 교육 페이지 보기</button><button type="button" class="link" id="again">처음부터 다시 보기</button></div>';
    } else {
      h += '<h1>환영해요, ' + esc(nick) + '님!<br>같이 배워 봐요</h1>'
        + '<div class="hello"><div class="row"><div class="bub"><b class="nm">두두</b>안녕, 나는 두두야! 오늘부터 우리가 같이 일하는 법을 알려 줄게.</div></div>'
        + '<div class="row r"><div class="bub"><b class="nm">페피</b>나는 페피! 아래 목차에서 수업을 눌러 보세요. 끝까지 하면 이수 도장이 쾅!</div></div></div>'
        + '<div class="nickrow"><span class="pill">내 진도 ' + cnt + ' / ' + tot + ' 수업</span><button type="button" class="resume" id="resume">' + (cnt ? "이어서 배우기" : "첫 수업 시작하기") + '</button><button type="button" class="link" id="myBtn">내 교육 페이지</button></div>';
    }
    h += '<div class="nickrow"><span class="pill">닉네임 <b>' + esc(nick) + '</b></span><button type="button" class="link" id="chNick">닉네임 바꾸기</button></div></div>'
      + (CO.garden ? '<div class="hero__c"><img src="img/dudu-apron.png" alt="" class="h3"></div>' : '<div class="hero__c">' + popcorn("h2") + '</div>');
    h += '<div class="floaty" aria-hidden="true">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return '<i style="--n:' + n + '"></i>'; }).join("") + '</div>';
    $("hero").innerHTML = h;
    var pt = $("progTxt"); if (pt) { var cc = cnt; pt.innerHTML = "내 진도 <b id=\"cnum\">" + cc + "</b> / " + tot + " 수업"; countUp($("cnum"), cc, 700); }
    var ab = $("allbar"); ab.hidden = !(allDone() && !finishedAt);
    ab.innerHTML = '<div class="allbar__i ok"><p>와, 모든 수업을 다 배웠어요! 마지막으로 아래 버튼을 눌러 이수를 완료해요.</p><button type="button" id="finish">모두 완료했어요</button></div>';
    if ($("resume")) $("resume").onclick = function () { var t = nx || [0, 0]; open(t[0], t[1]); };
    if ($("myBtn")) $("myBtn").onclick = openMy;
    if ($("again")) $("again").onclick = function () { open(0, 0); };
    if ($("chNick")) $("chNick").onclick = function () { openGate(true); };
    if ($("finish")) $("finish").onclick = function () { finishedAt = stamp(); save(); renderList(); openMy(); };
  }
  /* ---------- 커리큘럼 목록 ---------- */
  function renderList() {
    $("cur").innerHTML = M.map(function (mod, mi) {
      var c = modCount(mi), n = mod.lessons.length;
      return '<section class="mod' + (c === n ? " got" : "") + '" style="--i:' + mi + '"><div class="mod__h"><div class="mod__n">' + (c === n ? "✓" : mi + 1) + '</div><div><h3>' + esc(mod.t) + '</h3><small>' + esc(mod.s) + '</small></div><span class="mod__c">' + c + " / " + n + '</span></div>'
        + '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + n + '" aria-valuenow="' + c + '"><i style="width:' + Math.round(c / n * 100) + '%"></i></div><div class="les">'
        + mod.lessons.map(function (les, li) {
          var d = done[id(mi, li)];
          return '<button type="button" data-m="' + mi + '" data-l="' + li + '" class="' + (d ? "d" : "") + '"><i>' + (d ? "✓" : li + 1) + '</i>' + esc(les.t)
            + '<span class="tag">' + (les.v ? "<span>영상</span>" : "") + (les.q ? '<span class="q">퀴즈</span>' : "") + '</span></button>';
        }).join("") + '</div></section>';
    }).join("");
    renderHero();
    document.querySelectorAll("#cur [data-m]").forEach(function (b) { b.onclick = function () { open(+b.dataset.m, +b.dataset.l, b); }; });
  }

  /* ---------- 팝업 ---------- */
  var S = null; // { m, l, cuts, i, opener, quizOk }
  function buildCuts(les) {
    var c = [{ t: "say", who: "D", text: les.d }, { t: "say", who: "P", text: les.p }];
    if (les.v) c.push({ t: "vid", v: les.v });
    if (les.q && les.qf) c.push({ t: "quiz", q: les.q });
    for (var n = les.pg ? les.pg[0] : 1; les.pg && n <= les.pg[1]; n++) {
      var T = (window.PAGES && window.PAGES[n] && window.PAGES[n].t) || [{ b: [0, 0, 1, 1], x: "사진과 설명을 잘 보고 따라 해요." }];
      c.push({ t: "page", n: n, k: -1, T: T });
      for (var k = 0; k < T.length; k++) c.push({ t: "page", n: n, k: k, T: T });
    }
    c.push({ t: "key", text: les.k });
    if (les.q && !les.qf) c.push({ t: "quiz", q: les.q });
    c.push({ t: "end" });
    return c;
  }
  function open(m, l, opener) {
    var les = M[m].lessons[l];
    if (!modsBefore) modsBefore = doneMods();
    S = { m: m, l: l, cuts: buildCuts(les), i: 0, opener: opener || (S && S.opener) || null, ok: false };
    S.ok = !!done[id(m, l)];
    $("dlg").hidden = false; document.body.classList.add("lock");
    if (location.hash !== "#/m/" + m + "/" + l) history.replaceState(null, "", "#/m/" + m + "/" + l);
    paint();
    $("nx").focus();
  }
  function doneMods() { var o = {}; M.forEach(function (_, i) { o[i] = modCount(i) === M[i].lessons.length; }); return o; }
  var modsBefore = null;
  function close() {
    stopSpeak(); $("dlg").hidden = true; document.body.classList.remove("lock");
    history.replaceState(null, "", location.pathname + location.search);
    renderList();
    if (modsBefore) { var nowM = doneMods(); Object.keys(nowM).forEach(function (k) { if (nowM[k] && !modsBefore[k]) { var card = document.querySelectorAll("#cur .mod")[k]; if (card) setTimeout(function () { confetti(card, 40); }, 200); } }); }
    if (S && S.opener && document.body.contains(S.opener)) { var sel = '#cur [data-m="' + S.m + '"][data-l="' + S.l + '"]'; var b = document.querySelector(sel); if (b) b.focus(); }
    S = null;
    var ab = $("allbar"); if (!ab.hidden) { window.scrollTo(0, 0); var f = $("finish"); if (f) f.focus(); }
  }
  function markDone() { var k = id(S.m, S.l); if (!done[k]) { done[k] = stamp(); save(); } }
  function cutText(c, les) {
    if (c.t === "say") return c.text;
    if (c.t === "key") return "핵심. " + c.text;
    if (c.t === "page") return pageSay(c).s;
    if (c.t === "quiz") return c.q.q;
    return "";
  }
  function pageSay(c) {
    var nr = (window.NARR && window.NARR[c.n]) || null;
    if (c.k < 0) { var n = c.T.length; return { s: (nr && nr.o ? nr.o + " " : "") + "중요한 포인트 " + n + "개를 노란 불빛으로 하나씩 짚어 줄게요. 따라와요!", g: "" }; }
    var p = nr && nr.p && nr.p[c.k];
    return { s: (p && p.s) || c.T[c.k].x, g: (p && p.g) || "" };
  }
  var pos = function (b) { return "left:" + b[0] * 100 + "%;top:" + b[1] * 100 + "%;width:" + b[2] * 100 + "%;height:" + b[3] * 100 + "%"; };
  function guideHtml(c) {
    var h = '<div class="cut guide" id="guide" data-n="' + c.n + '"><div class="pbwrap" id="pbwrap"><div class="pz" id="pz"><img id="pbimg" src="pages/p' + pad(c.n) + '.jpg?v=2" alt="매뉴얼 ' + c.n + '쪽">';
    c.T.forEach(function (t, i) {
      h += '<div class="idx" data-i="' + i + '" style="' + pos(t.b) + ';--i:' + i + '"><b>' + (i + 1) + '</b></div>';
      h += '<div class="hl' + (t.m && t.m.length ? " soft" : "") + '" data-i="' + i + '" style="' + pos(t.b) + '"></div>';
      (t.m || []).forEach(function (m, mi) { h += '<div class="mk" data-i="' + i + '" style="' + pos(m) + ';--d:' + (0.2 + mi * 0.22) + 's"></div>'; });
    });
    h += '<div class="beam" id="beam"><i></i><u></u><u></u><u></u></div></div><span class="ptn" id="ptn"></span></div>'
      + '<div class="coach"><img class="co talk" id="coP" src="' + pick("P", 0).src + '" alt=""></div>'
      + '<div class="gsay"><div class="bub2" id="bub2"><span class="who" id="who"></span><span id="sayTxt"></span></div></div></div>';
    return h;
  }
  function updateGuide(c, reuse) {
    var g = $("guide"); if (!g) return;
    var sy = pageSay(c), pepiSays = c.k % 2 === 0;
    g.dataset.ov = c.k < 0 ? "1" : "";
    g.querySelectorAll("[data-i]").forEach(function (e) { var i = +e.dataset.i; e.dataset.s = c.k < 0 ? "off" : i === c.k ? "now" : i < c.k ? "old" : "off"; });
    $("ptn").innerHTML = c.k >= 0 ? '포인트 ' + (c.k + 1) + ' / ' + c.T.length + (sy.g ? '<em>' + esc(sy.g) + '</em>' : "") : "이 쪽을 먼저 훑어봐요";
    var who = pick(pepiSays ? "P" : "D", 0), cp = $("coP"); if (cp.getAttribute("src") !== who.src) { cp.src = who.src; cp.alt = pepiSays ? "페피" : "두두"; }
    var b = $("bub2"); b.classList.toggle("p", pepiSays);
    $("who").textContent = (pepiSays ? "페피" : "두두") + ", 매뉴얼 " + c.n + "쪽";
    $("sayTxt").textContent = sy.s; wordsIn($("sayTxt"), 900);
    b.classList.remove("swap"); void b.offsetWidth; b.classList.add("swap");
  }
  function layoutGuide(c, reuse) {
    var wrap = $("pbwrap"), pz = $("pz"), im = $("pbimg"), beam = $("beam"); if (!wrap || !pz || !im || !im.naturalWidth) return;
    var cw = wrap.clientWidth, ch = wrap.clientHeight, fit = Math.min(cw / im.naturalWidth, ch / im.naturalHeight);
    var W = Math.floor(im.naturalWidth * fit), H = Math.floor(im.naturalHeight * fit), ox = (cw - W) / 2, oy = (ch - H) / 2;
    if (pz.style.width !== W + "px") { pz.style.width = W + "px"; pz.style.height = H + "px"; }
    pz.style.left = ox + "px"; pz.style.top = oy + "px";
    var sc = 1, tx = 0, ty = 0, t = c.k >= 0 ? c.T[c.k] : null;
    if (t) {
      var bw = t.b[2] * W, bh = t.b[3] * H;
      sc = Math.max(1, Math.min(cw * 0.8 / bw, ch * 0.72 / bh, 2.6));
      tx = cw / 2 - ox - sc * (t.b[0] + t.b[2] / 2) * W; ty = ch / 2 - oy - sc * (t.b[1] + t.b[3] / 2) * H;
      var e = 0.012; beam.style.cssText = "left:" + (t.b[0] - e) * 100 + "%;top:" + (t.b[1] - e * 1.4) * 100 + "%;width:" + (t.b[2] + e * 2) * 100 + "%;height:" + (t.b[3] + e * 2.8) * 100 + "%;opacity:1";
    } else { beam.style.opacity = 0; }
    pz.classList.toggle("still", !reuse);
    pz.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + sc + ")";
    if (!reuse) { void pz.offsetWidth; pz.classList.remove("still"); }
  }
  window.addEventListener("resize", function () { if (S && S.cuts[S.i].t === "page") { var pzz = $("pz"); if (pzz) pzz.classList.add("still"); layoutGuide(S.cuts[S.i], true); } });

  function paint() {
    stopSpeak();
    var mod = M[S.m], les = mod.lessons[S.l], c = S.cuts[S.i], n = S.cuts.length;
    $("dlgM").textContent = "단계 " + (S.m + 1) + ". " + mod.t;
    $("dlgT").textContent = les.t;
    $("cutN").textContent = (S.i + 1) + " / " + n + " 컷";
    $("dots").innerHTML = S.cuts.map(function (_, i) { return '<i class="' + (i < S.i ? "on" : i === S.i ? "now" : "") + '"></i>'; }).join("");
    var h = "", reuse = c.t === "page" && !!$("guide") && $("guide").dataset.n == c.n;
    if (c.t === "say") {
      var D = c.who === "D";
      h = '<div class="cut say-cut' + (D ? "" : " r") + '">' + charTag(pick(c.who, S.i), D ? "두두" : "페피") + '<div class="bub"><span class="who">' + (D ? "두두" : "페피") + '</span>' + esc(c.text) + '</div></div>';
    } else if (c.t === "vid") {
      h = '<div class="cut vid-cut">' + (c.v === "slot"
        ? '<div class="slot"><div><img src="img/dudu.png" alt=""><b>안내 영상 준비 중이에요</b><small>곧 두두와 페피가 영상으로 알려 줄게요. 다음 컷으로 넘어가요.</small></div></div>'
        : '<video controls playsinline preload="metadata" src="' + esc(c.v) + '"></video><p>두두와 페피의 안내 영상</p>') + '</div>';
    } else if (c.t === "page") {
      if (!reuse) h = guideHtml(c);
    } else if (c.t === "key") {
      h = '<div class="cut key-cut"><div class="burst">' + charTag(pick(S.i % 2 ? "D" : "P", 1), "") + '<svg class="spk" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2l4 12 12 4-12 4-4 12-4-12L4 18l12-4z"/></svg></div><small>핵심!</small><div class="k">' + esc(c.text) + '</div></div>';
    } else if (c.t === "quiz") {
      h = '<div class="cut quiz-cut">' + charTag(pick("P", 2), "", "qimg") + '<small>퀴즈!</small><div class="qq">' + esc(c.q.q) + '</div><div class="ans">' + c.q.a.map(function (a, i) { return '<button type="button" data-a="' + i + '">' + esc(a) + '</button>'; }).join("") + '</div><div class="fb" id="fb" role="status">' + (S.ok ? "이미 맞힌 퀴즈예요. 다음으로 가요." : "") + '</div></div>';
    } else {
      var nx = nextOf(S.m, S.l);
      h = '<div class="cut end-cut"><span class="stamp">✓</span><h3>' + esc(les.t) + ' 끝!</h3><p>수고했어요. 이 수업을 다 배웠어요.</p>' + (nx ? popcorn("endimg") : '<img class="endimg" src="img/pair-logo.png" alt="">') + '</div>';
    }
    if (!reuse) { $("stage").innerHTML = h; $("stage").scrollTop = 0; var ce = $("stage").firstElementChild; if (ce && S.dir) ce.classList.add(S.dir > 0 ? "dr" : "dl"); }
    if (c.t === "end" && !reuse) confetti($("stage"), 30);
    if (!reuse) $("stage").querySelectorAll(".say-cut .bub, .key-cut .k, .quiz-cut .qq").forEach(function (e) { wordsIn(e, 1100); });
    if (c.t === "page") { var im = $("pbimg"), go2 = function () { updateGuide(c, reuse); layoutGuide(c, reuse); }; if (im.complete) go2(); else im.onload = go2; }
    // 버튼
    var last = S.i === n - 1, nx2 = nextOf(S.m, S.l);
    $("pv").disabled = S.i === 0;
    var gate = c.t === "quiz" && !S.ok;
    $("nx").disabled = gate;
    $("nx").textContent = last ? (nx2 ? "다음 수업" : "목록으로") : "다음";
    $("say").hidden = !cutText(c, les);
    if (last) markDone();
    if (c.t === "quiz") {
      $("stage").querySelectorAll("[data-a]").forEach(function (b) {
        b.onclick = function () {
          var i = +b.dataset.a, ok = i === c.q.ans, fb = $("fb");
          $("stage").querySelectorAll("[data-a]").forEach(function (x) { x.classList.remove("ok", "no"); });
          b.classList.add(ok ? "ok" : "no");
          fb.textContent = ok ? "딩동댕! " + c.q.w : "땡! 다시 생각해 봐요. 이전 컷에서 핵심을 한 번 더 볼까요?";
          if (!ok) { b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake"); }
          if (ok) { confetti($("stage"), 28); var qi = $("stage").querySelector(".qimg"); if (qi) { qi.classList.remove("jump"); void qi.offsetWidth; qi.classList.add("jump"); } }
          if (ok) { S.ok = true; markDone(); $("nx").disabled = false; $("nx").focus(); }
        };
      });
    }
  }
  function next() {
    if (!S) return;
    var c = S.cuts[S.i];
    if (c.t === "quiz" && !S.ok) return;
    S.dir = 1;
    if (S.i < S.cuts.length - 1) { S.i++; paint(); return; }
    markDone();
    var nx = nextOf(S.m, S.l);
    if (nx) open(nx[0], nx[1]); else close();
  }
  function prev() { if (S && S.i > 0) { S.dir = -1; S.i--; paint(); } }

  /* 캐릭터 섞기: 단계와 수업, 컷마다 다른 자세를 골라요 */
  var MODIMG = CO.garden ? ["img/dudu-apron.png", "img/pepi-apron.png", "img/dudu.png", "img/pepi.png", "img/pepi-apron.png"] : ["img/dudu.png", "img/pepi-cart.png", "img/pair-snack.png", "img/pepi-apron.png", "img/pepi.png", "img/dudu-apron.png", "img/dudu.png", "img/pair-snack.png"];
  function pick(who, salt) {
    var m = S ? S.m : 0, l = S ? S.l : 0, n = (l + (salt || 0)) % 2;
    if (CO.garden) { return who === "D" ? { src: n === 0 ? "img/dudu-apron.png" : "img/dudu.png", flip: n === 1 } : { src: n === 0 ? "img/pepi-apron.png" : "img/pepi.png", flip: n === 1 }; }
    if (who === "D") { var apron = m === 3 || m === 5 || m === 6; return { src: apron && n === 0 ? "img/dudu-apron.png" : "img/dudu.png", flip: n === 1 }; }
    var cart = m === 1 || m === 2 || m === 5, ap = m === 3 || m === 6 || m === 7;
    return { src: cart && n === 0 ? "img/pepi-cart.png" : ap && n === 0 ? "img/pepi-apron.png" : "img/pepi.png", flip: n === 1 };
  }
  var charTag = function (p, alt, cls) { return '<img class="' + (cls || "") + (p.flip ? " flip" : "") + '" src="' + p.src + '" alt="' + alt + '">'; };

  function popcorn(cls) { var k = ""; for (var n = 1; n <= 8; n++) k += '<i class="kn k' + n + '"></i>'; return '<span class="m-pop ' + (cls || "") + '" aria-hidden="true"><img src="img/pair-snack.png" alt="">' + k + '</span>'; }
  function confetti(host, count) {
    if (!host || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    var wrap = document.createElement("div"); wrap.className = "cf"; wrap.setAttribute("aria-hidden", "true");
    var cols = ["#FFD54A", "#E0574A", "#3E8190", "#1F9D6B", "#F6A9A0", "#fff"];
    for (var i = 0; i < (count || 26); i++) {
      var p = document.createElement("i"), a = Math.random() * Math.PI * 2, d = 140 + Math.random() * 260;
      p.style.cssText = "--x:" + Math.round(Math.cos(a) * d) + "px;--y:" + Math.round(Math.sin(a) * d - 120) + "px;--r:" + Math.round(Math.random() * 720 - 360) + "deg;background:" + cols[i % cols.length] + ";animation-delay:" + (Math.random() * 0.12).toFixed(2) + "s;width:" + (7 + Math.round(Math.random() * 7)) + "px;height:" + (10 + Math.round(Math.random() * 8)) + "px";
      wrap.appendChild(p);
    }
    host.appendChild(wrap); setTimeout(function () { wrap.remove(); }, 1900);
  }

  var reduceMo = function () { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; };
  function wordsIn(el, ms) {
    if (!el || reduceMo()) return;
    var nodes = []; el.childNodes.forEach(function (n) { if (n.nodeType === 3 && n.textContent.trim()) nodes.push(n); });
    var total = nodes.reduce(function (a, n) { return a + n.textContent.trim().split(/\s+/).length; }, 0) || 1, step = Math.min(70, (ms || 1100) / total), k = 0;
    nodes.forEach(function (n) {
      var f = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach(function (w) {
        if (!w) return;
        if (/^\s+$/.test(w)) { f.appendChild(document.createTextNode(w)); return; }
        var sp = document.createElement("span"); sp.className = "w"; sp.textContent = w; sp.style.setProperty("--d", (k++ * step) + "ms"); f.appendChild(sp);
      });
      el.replaceChild(f, n);
    });
  }
  function countUp(el, to, ms) {
    if (!el) return; if (reduceMo() || !to) { el.textContent = to; return; }
    var t0 = performance.now(); (function f(t) { var p = Math.min(1, (t - t0) / (ms || 700)); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); })(t0);
  }
  document.addEventListener("pointerdown", function (e) {
    var b = e.target.closest && e.target.closest(".b, .resume, .ans button, .allbar__i button, .gate__go"); if (!b || reduceMo()) return;
    var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 1.6, rp = document.createElement("span");
    rp.className = "rip"; rp.style.cssText = "width:" + d + "px;height:" + d + "px;left:" + (e.clientX - r.left - d / 2) + "px;top:" + (e.clientY - r.top - d / 2) + "px";
    b.appendChild(rp); setTimeout(function () { rp.remove(); }, 600);
  });

  var speaking = false;
  function stopSpeak() { try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} speaking = false; var b = $("say"); if (b) { b.classList.remove("on"); b.querySelector("span").textContent = "소리로 듣기"; } }
  $("say").onclick = function () {
    if (!window.speechSynthesis || !S) return;
    if (speaking) { stopSpeak(); return; }
    var t = cutText(S.cuts[S.i]); if (!t) return;
    var u = new SpeechSynthesisUtterance(t); u.lang = "ko-KR"; u.rate = 0.95; u.onend = stopSpeak;
    speaking = true; this.classList.add("on"); this.querySelector("span").textContent = "멈추기"; speechSynthesis.speak(u);
  };
  $("nx").onclick = next; $("pv").onclick = prev;
  document.querySelectorAll("[data-close]").forEach(function (b) { b.onclick = close; });
  document.addEventListener("keydown", function (e) {
    if ($("dlg").hidden) return;
    if (e.key === "Escape") { close(); return; }
    if (e.key === "ArrowRight" && !$("nx").disabled) { next(); }
    else if (e.key === "ArrowLeft") { prev(); }
    else if (e.key === "Tab") { // 팝업 안에서만 탭 이동
      var f = $("dlg").querySelectorAll("button:not([disabled]):not([hidden]),video"); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  /* ---------- 닉네임 입장 ---------- */
  var NICK_RE = /^[A-Za-z0-9가-힣._-]{2,20}$/;
  function openGate(change) {
    var g = $("gate"); g.hidden = false; document.body.classList.add("lock");
    $("nick").value = change ? nick : (lsGet(NICK_KEY) || ""); $("nickErr").textContent = "";
    $("gateT").textContent = change ? "닉네임을 바꿀까요?" : "환영해요!";
    g.dataset.change = change ? "1" : ""; setTimeout(function () { $("nick").focus(); $("nick").select(); }, 30);
  }
  $("gateForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = $("nick").value.trim();
    if (!NICK_RE.test(v)) { $("nickErr").textContent = "영어, 숫자, 한글, 점(.), 밑줄(_), 하이픈(-)으로 2자에서 20자까지 적어 주세요. 예: jamie.4321"; $("nick").focus(); return; }
    lsSet(NICK_KEY, v); loadUser(v); $("gate").hidden = true; document.body.classList.remove("lock");
    renderList(); fromHash();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("gate").hidden && $("gate").dataset.change) { $("gate").hidden = true; document.body.classList.remove("lock"); } });

  /* ---------- 내 교육 페이지 ---------- */
  var lastFocus = null;
  function openMy() {
    lastFocus = document.activeElement;
    var cnt = Object.keys(done).length, tot = total(), fin = !!finishedAt, rows = "";
    M.forEach(function (m, mi) {
      var c = modCount(mi), n = m.lessons.length, last = "";
      m.lessons.forEach(function (_, li) { var d = done[id(mi, li)]; if (d && d > last) last = d; });
      rows += '<tr><td class="n">' + (mi + 1) + '</td><td>' + esc(m.t) + '</td><td>' + c + ' / ' + n + '</td><td class="' + (c === n ? "ok" : "") + '">' + (c === n ? "완료 " + fmt(last) : "진행 중") + '</td></tr>';
    });
    var quiz = 0; M.forEach(function (m, mi) { m.lessons.forEach(function (l, li) { if (l.q && done[id(mi, li)]) quiz++; }); });
    var cert = fin
      ? '<div class="cert"><span class="stamp">✓</span><h3>이수 완료</h3><p><b>' + esc(nick) + '</b>님은<br>' + esc(CO.name) + ' ' + tot + '개 수업을<br><b>' + fmt(finishedAt) + '</b>에 모두 이수했어요.</p><img class="certimg" src="img/pair-logo.png" alt=""></div>'
      : '<div class="cert no"><h3>아직 배우는 중이에요</h3><p><b>' + esc(nick) + '</b>님은 ' + tot + '개 수업 중 <b>' + cnt + '개</b>를 마쳤어요.<br>' + (cnt === tot ? "첫 화면에서 모두 완료했어요 버튼을 눌러 주세요." : "남은 수업 " + (tot - cnt) + "개, 조금만 더 힘내요!") + '</p><img src="img/dudu.png" alt=""> <img src="img/pepi.png" alt=""></div>';
    $("myBox").innerHTML = '<div class="my__top"><h2 id="myT">내 교육 페이지</h2><button type="button" class="x" data-myclose>닫기</button></div>' + cert
      + '<table class="mytb"><thead><tr><th>단계</th><th>내용</th><th>수업</th><th>상태</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '<p style="margin-top:14px;font-weight:700;color:#5b6a62">퀴즈 ' + quiz + '개를 맞혔어요.</p>'
      + '<div class="my__act">' + (fin ? '<button type="button" class="b" id="prt">인쇄하기</button>' : "") + '<button type="button" class="b go" data-myclose>닫기</button></div>';
    $("my").hidden = false; document.body.classList.add("lock");
    if (fin) setTimeout(function () { confetti($("myBox"), 40); }, 250);
    $("myBox").querySelectorAll("[data-myclose]").forEach(function (b) { b.onclick = closeMy; });
    if ($("prt")) $("prt").onclick = function () { window.print(); };
    if (location.hash !== "#/my") history.replaceState(null, "", "#/my");
    $("myBox").querySelector(".x").focus();
  }
  function closeMy() { $("my").hidden = true; document.body.classList.remove("lock"); history.replaceState(null, "", location.pathname + location.search); if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  document.querySelectorAll("[data-myclose]").forEach(function (b) { b.onclick = closeMy; });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("my").hidden) closeMy(); });

  function fromHash() {
    if (location.hash === "#/my") { openMy(); return; }
    var h = location.hash.match(/^#\/m\/(\d+)\/(\d+)/); if (h && M[+h[1]] && M[+h[1]].lessons[+h[2]]) open(+h[1], +h[2]);
  }
  window.addEventListener("hashchange", function () { if (!nick) return; if ($("dlg").hidden && $("my").hidden) fromHash(); });
  var saved = lsGet(NICK_KEY);
  if (saved && NICK_RE.test(saved)) { loadUser(saved); renderList(); fromHash(); }
  else { openGate(false); }
})();
