(function () {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmtDateTime(iso) { if (!iso) return ""; var d = new Date(iso); if (isNaN(d)) return iso; var p = function (n) { return ("0" + n).slice(-2); }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); }
  function toast(msg) {
    var el = document.createElement("div");
    el.className = "toast"; el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2200);
  }

  // 명단 등록 결과 안내 — 실제 추가된 인원과 중복으로 제외된 인원을 구분해서 보여준다.
  function rosterAddMsg_(res, requested) {
    var added = (res && typeof res.added === "number") ? res.added : requested;
    var skipped = (res && typeof res.skipped === "number") ? res.skipped : 0;
    if (added === 0) return "이미 등록된 인원이라 추가되지 않았습니다";
    return added + "명을 추가했습니다" + (skipped ? " · 이미 등록된 " + skipped + "명 제외" : "");
  }

  var CATEGORIES = ["정기 교육", "산업안전보건교육", "장애인 인식개선교육", "성희롱 예방교육", "개인정보보호교육", "퇴직연금교육", Consent.CATEGORY, "기타"];

  var shrinkPhoto = window.shrinkPhoto;   // js/photo.js

  /* ---------------- 엑셀(.xlsx) 내보내기 ----------------
     SheetJS 로 실제 엑셀 파일 생성 — 한글이 깨지지 않고 더블클릭으로 바로 열립니다. */
  function sigStatus_(r) { return (r && r.signature && String(r.signature).trim()) ? "서명완료" : "미서명"; }
  function safeFileName_(s) { return String(s || "").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim(); }
  function exportXlsx_(filename, sheetName, rows, colWidths) {
    if (!window.XLSX) { toast("엑셀 모듈을 불러오는 중입니다. 잠시 후 다시 시도해주세요."); return; }
    if (!rows.length) { toast("내보낼 명단이 없습니다."); return; }
    var ws = XLSX.utils.json_to_sheet(rows);
    if (colWidths) ws["!cols"] = colWidths;
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName || "Sheet1");
    XLSX.writeFile(wb, filename);
    toast("엑셀 파일을 다운로드했습니다");
  }

  /* SNACK&GARDEN OPS의 크루 목록을 명단 등록 시 참고용으로 불러온다 (이름 · 부서만 사용) */
  var CREW_SOURCE_URL = "https://script.google.com/macros/s/AKfycbxNV7X2fDwkEB3yXnbrXfkm6y-0kChB0uLzMBUx2jKEfG61QcJXDVujQiSN8V4eOYHX/exec";
  // 크루 명단: Supabase 복사본(edu_crews)을 먼저 바로 읽고, OPS 구글 시트는 뒤에서 확인해 복사본을 맞춘다
  //  (OPS 앱스스크립트는 가끔 수십 초씩 멈춰서 화면이 기다리지 않게)
  var crewListCache = null, crewSync = null;
  function tidyCrews(list) {
    return (list || []).filter(function (c) { return c.status === "재직"; })
      .map(function (c) { return { name: c.name, group: c.group || "", role: c.role || "" }; })
      .sort(function (a, b) { return (a.group || "").localeCompare(b.group || "", "ko") || a.name.localeCompare(b.name, "ko"); });
  }
  function fetchOpsCrews(waitMs) {
    return Promise.race([
      fetch(CREW_SOURCE_URL + "?action=crewnames").then(function (r) { return r.json(); }),
      new Promise(function (_, rej) { setTimeout(function () { rej(new Error("OPS 응답 없음")); }, waitMs || 30000); })
    ]);
  }
  // OPS → Supabase 맞추기 (한 화면 열림에 한 번). 바뀌었으면 true
  function syncCrewsFromOps(force) {
    if (crewSync && !force) return crewSync;
    var before = crewListCache;
    crewSync = fetchOpsCrews(30000).then(function (list) {
      return Store.syncCrews(list).catch(function (e) { console.warn("크루 명단 복사 실패", e); }).then(function () {
        var fresh = tidyCrews(list);
        return Promise.resolve(before).then(function (old) {
          crewListCache = Promise.resolve(fresh);
          return JSON.stringify(old || []) !== JSON.stringify(fresh);
        });
      });
    }).catch(function (e) { console.warn("OPS 크루 명단 확인 실패", e); crewSync = null; return false; });
    return crewSync;
  }
  function fetchCrewList() {
    if (crewListCache) return crewListCache;
    crewListCache = Store.listCrews().then(function (rows) {
      if (rows && rows.length) { syncCrewsFromOps(); return tidyCrews(rows); }
      // 복사본이 비었으면 OPS 를 직접 기다린다 (crewListCache 자신을 기다리면 멈춤)
      return fetchOpsCrews(30000).then(function (list) {
        Store.syncCrews(list).catch(function (e) { console.warn("크루 명단 복사 실패", e); });
        return tidyCrews(list);
      }).catch(function () { crewListCache = null; return []; });
    }).catch(function () {
      // 복사본 표가 아직 없으면 예전처럼 OPS 에서 바로
      return fetchOpsCrews(30000).then(tidyCrews).catch(function () { crewListCache = null; return []; });
    });
    return crewListCache;
  }

  /* ---------------- 교육일 기준 대상 크루 (명단 자동 세팅) ----------------
     OPS ?action=crewfor&date= → 입사일이 교육 달 말일까지 · 교육일 전에 퇴사했거나 교육일에 휴직 중인 크루 제외.
     OPS 앱스스크립트가 아직 옛 버전이면 null (→ 현재 재직 명단으로 대신) */
  var PART_ORDER = { "가든": 0, "스낵": 1, "총무지원": 2 };
  var AUTO_PARTS = { all: ["가든", "스낵", "총무지원"], garden: ["가든"], snack: ["스낵"], support: ["총무지원"] };
  var AUTO_LABEL = { all: "전체 크루", garden: "가든", snack: "스낵", support: "총무지원", none: "직접 등록" };
  var crewForCache = {};
  function partRank(g) { return PART_ORDER.hasOwnProperty(g) ? PART_ORDER[g] : 9; }
  function sortByPart(list, nameKey) {
    nameKey = nameKey || "name";
    return list.slice().sort(function (a, b) {
      return partRank(a.group != null ? a.group : a.dept) - partRank(b.group != null ? b.group : b.dept)
        || String(a[nameKey] || "").localeCompare(String(b[nameKey] || ""), "ko");
    });
  }
  function fetchCrewFor(date) {
    if (!date) return Promise.resolve(null);
    if (crewForCache[date]) return crewForCache[date];
    crewForCache[date] = Promise.race([
      fetch(CREW_SOURCE_URL + "?action=crewfor&date=" + encodeURIComponent(date)).then(function (r) { return r.json(); }),
      new Promise(function (_, rej) { setTimeout(function () { rej(new Error("OPS 응답 없음")); }, 30000); })
    ]).then(function (d) {
      if (!d || d.ok !== true || !Array.isArray(d.crews)) { delete crewForCache[date]; return null; }
      return sortByPart(d.crews.map(function (c) { return { name: c.name, group: c.group || "", role: c.role || "" }; }));
    }).catch(function () { delete crewForCache[date]; return null; });
    return crewForCache[date];
  }
  // 세션의 기준 명단: { list, exact } — exact=false 면 날짜 기준을 못 받아 현재 재직 명단으로 대신한 것
  function targetCrews(date, auto) {
    var parts = AUTO_PARTS[auto]; if (!parts) return Promise.resolve(null);
    return fetchCrewFor(date).then(function (list) {
      if (list) return { list: list.filter(function (c) { return parts.indexOf(c.group) > -1; }), exact: true };
      return fetchCrewList().then(function (cur) {
        return { list: sortByPart((cur || []).filter(function (c) { return parts.indexOf(c.group) > -1; })), exact: false };
      });
    });
  }
  function rosterDiff(roster, list) {
    var want = {}, have = {};
    list.forEach(function (c) { want[c.name] = c; });
    roster.forEach(function (r) { have[r.name] = r; });
    return {
      missing: list.filter(function (c) { return !have[c.name]; }),
      extra: roster.filter(function (r) { return !want[r.name]; })
    };
  }
  // 기준 명단대로 맞추기: 빠진 크루 추가 · (removeExtra 면) 대상 아닌 크루 삭제 · 연번을 파트·이름 순으로
  function applyRosterTarget(sessionId, list, removeExtra) {
    return Store.getSession(sessionId).then(function (d) {
      var diff = rosterDiff(d.roster || [], list);
      var add = diff.missing.length ? Store.bulkAddRoster(sessionId, diff.missing.map(function (c) { return { dept: c.group, name: c.name }; })) : Promise.resolve();
      return add.then(function () {
        if (!removeExtra) return;
        return diff.extra.reduce(function (p, r) { return p.then(function () { return Store.deleteRoster(r.id); }); }, Promise.resolve());
      }).then(function () { return Store.getSession(sessionId); }).then(function (d2) {
        var sorted = sortByPart(d2.roster || []), changes = [];
        sorted.forEach(function (r, i) { if (+r.seq !== i + 1) changes.push({ id: r.id, seq: i + 1 }); });
        return Store.setRosterSeqs(changes);
      }).then(function () { return { added: diff.missing.length, removed: removeExtra ? diff.extra.length : 0 }; });
    });
  }

  /* ---------------- 테마 ---------------- */
  var themeBtn = document.getElementById("themeToggle");
  var darkMq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function curTheme() { return document.documentElement.getAttribute("data-theme") || (darkMq && darkMq.matches ? "dark" : "light"); }
  function applyTheme(t) {
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
    themeBtn.querySelector(".lbl").textContent = curTheme() === "dark" ? "DARK" : "LIGHT";
  }
  try { applyTheme(localStorage.getItem("edusign-theme") || ""); } catch (e) { applyTheme(""); }
  themeBtn.addEventListener("click", function () {
    var next = curTheme() === "dark" ? "light" : "dark";
    localStorage.setItem("edusign-theme", next);
    applyTheme(next);
  });

  /* ---------------- 드라이브 사진 폴더 링크 / 모드 표시 ---------------- */
  var driveNavLink = document.getElementById("driveNavLink");
  var modeLabel = document.getElementById("modeLabel");
  var backendName = Store.backend ? Store.backend() : (Store.isLive() ? "gas" : "demo");
  if (modeLabel) modeLabel.textContent = backendName === "supabase" ? "LIVE · Supabase"
    : backendName === "gas" ? "LIVE · 구글시트 연동" : "DEMO · 목업 데이터";
  if (driveNavLink) {
    if (backendName === "supabase") {
      // Supabase 모드: 사진은 세션별로 앱 안에 저장 — 별도 드라이브 폴더 없음
      driveNavLink.classList.add("nav__item--disabled");
      driveNavLink.title = "Supabase 모드에서는 사진이 각 세션 상세에 저장됩니다";
      driveNavLink.addEventListener("click", function (e) { e.preventDefault(); });
    } else if (backendName !== "gas") {
      driveNavLink.classList.add("nav__item--disabled");
      driveNavLink.title = "구글시트 연동(라이브 모드) 후 사용할 수 있습니다";
      driveNavLink.addEventListener("click", function (e) { e.preventDefault(); });
    } else {
      Store.getRootFolderUrl().then(function (url) { if (url) driveNavLink.href = url; });
    }
  }

  function setCrumb(text) { var el = document.getElementById("viewTitle"); if (el) el.textContent = text; }

  /* ---------------- 로그인 · 권한 (js/auth.js) ----------------
     예전 코드가 쓰던 Admin.current() / isAuthed() 는 Auth 로 이어 준다 */
  var Admin = {
    current: function () { return (Auth.user && (Auth.user.name || Auth.user.id)) || ""; },
    isAuthed: function () { return Auth.can("delete"); },
    logout: function () { Auth.logout(); }
  };
  window.Admin = Admin;
  // 자료를 저장하면 가든 교육 홈의 숫자(임시보관함 등)도 새로
  document.addEventListener("edu-materials-changed", function () { if (/^#\/garden\/?$/.test(location.hash)) renderGardenHome(); });
  document.addEventListener("edu-auth", function () { if (document.documentElement.getAttribute("data-authed") === "1") route(); });

  /* ---------------- 라우팅 ---------------- */
  var view = document.getElementById("view");
  // #/                     에듀 홈 (팀 3개 파트)
  // #/sign                 교육 서명 관리 (파트 공통 — 가든 교육 밖 별도 메뉴)
  // #/sign/<id>            서명 세션 상세 (예전 #/s/<id> · #/garden/sign/<id> 는 여기로 옮김)
  // #/garden               가든 교육 홈 · #/garden/library 교육 자료실 · #/garden/progress 이수 현황
  // #/snack                스낵 교육 홈 · #/snack/library 교육 자료실(AI 스터디 강의 + 스낵 자료) · #/snack/progress 이수 현황(AI 스터디)
  //                        (예전 #/snack/ai-study → #/snack/progress)
  // #/legal                법정의무교육 (모든 크루 필수 · 년도별, js/legal.js · 크루용 공개 보기 legal.html)
  // #/support              총무지원 교육 홈 · #/support/library 교육 자료실 · #/support/progress 이수 현황 (가든과 같은 구조)
  var SIGN = "#/sign";
  function route() {
    var hash = location.hash.replace(/^#\/?/, "");
    var old = hash.match(/^(?:s|garden\/sign)(\/.*)?$/);
    if (old) { location.replace(SIGN + (old[1] || "")); return; }
    var m = hash.match(/^sign\/(.+)$/), im = hash.match(/^sign\/intern(?:\/(.+))?$/);
    window.scrollTo(0, 0);
    if (im) { setNav("sign"); if (im[1]) EduIntern.renderDetail(view, decodeURIComponent(im[1]), setCrumb); else EduIntern.renderList(view, setCrumb); }
    else if (m) { setNav("sign"); renderDetail(decodeURIComponent(m[1])); }
    else if (hash === "sign") { setNav("sign"); renderList(); }
    else if (hash === "garden") { setNav("garden"); renderGardenHome(); }
    else if (hash === "garden/library") { setNav("garden/library"); renderLibrary(); }
    else if (hash === "garden/progress") { setNav("garden/progress"); renderProgress(); }
    else if (hash === "legal") { setNav("legal"); renderLegal(); }
    else if (hash === "admin") { setNav("admin"); EduAuth.renderAccounts(view, setCrumb); }
    else if (hash === "snack") { setNav("snack"); renderSnackHome(); }
    else if (hash === "snack/ai-study") { location.replace("#/snack/progress"); return; }
    else if (hash === "snack/library") { setNav("snack/library"); renderSnackLibrary(); }
    else if (hash === "snack/progress") { setNav("snack/progress"); renderSnackProgress(); }
    else if (hash === "support") { setNav("support"); renderSupportHome(); }
    else if (hash === "support/library") { setNav("support/library"); renderSupportLibrary(); }
    else if (hash === "support/progress") { setNav("support/progress"); renderSupportProgress(); }
    else { setNav("home"); renderHome(); }
  }
  function setNav(key) {
    document.querySelectorAll(".nav [data-nav]").forEach(function (a) {
      if (a.dataset.nav === key) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  /* ---------------- 직무 교육 홈 · 가든 교육 홈 · 준비 중 ---------------- */
  function svg(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; }
  var IC = {
    leaf: svg('<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19c3-4 6-7 10-9"/>'),
    cup: svg('<path d="M5 8h12v5a6 6 0 0 1-12 0z"/><path d="M17 9h2a2 2 0 0 1 0 4h-2"/><path d="M8 3v2M12 3v2"/>'),
    box: svg('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>'),
    sign: svg('<path d="M4 19h16"/><path d="M6 15c2-5 4-8 5-8s0 6 2 6 2-3 3-3 1 2 2 2"/>'),
    book: svg('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M9 7h6"/>'),
    chk: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>'),
    arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>')
  };
  // 가든 교육 자료실에 들어갈 주제 (2단계에서 실제 자료로 채움)
  var GARDEN_TOPICS = ["장비 · 도구 관리", "식물 관리 기본", "병해충 · 이슈 대응", "안전 · 보건", "현장 매너 · 보안", "기록 앱 사용법"];
  var PARTS = [
    { key: "garden", name: "가든 직무 교육", desc: "장비 관리 · 식물 관리 · 안전 교육 자료", ic: IC.leaf, on: true },
    { key: "snack", name: "스낵큐레이션 직무 교육", desc: "AI 스터디 · 스낵바 운영 · 진열 · 위생 교육", ic: IC.cup, on: true },
    { key: "support", name: "총무지원 직무 교육", desc: "총무지원 업무 · 사무 지원 교육", ic: IC.box, on: true }
  ];
  function curMonth() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2); }
  function signStats(sessions) {
    var active = sessions.filter(function (x) { return !x.locked; });
    var month = sessions.filter(function (x) { return String(x.date || "").slice(0, 7) === curMonth(); });
    var tot = 0, sig = 0; active.forEach(function (x) { tot += x.total || 0; sig += x.signed || 0; });
    return { active: active, month: month, total: tot, signed: sig, waiting: tot - sig, pct: tot ? Math.round(sig / tot * 100) : 0 };
  }
  function paintNavCount(st) { var el = document.getElementById("navSignCount"); if (el) el.textContent = st.active.length ? st.active.length : ""; }
  function gardenSubnav(cur) {
    var items = [["garden", "가든 교육 홈"], ["garden/library", "교육 자료실"], ["garden/progress", "이수 현황"]];
    return '<nav class="subnav" aria-label="가든 교육 메뉴">' + items.map(function (x) {
      return '<a href="#/' + x[0] + '"' + (x[0] === cur ? ' aria-current="page"' : "") + '>' + x[1] + '</a>';
    }).join("") + '</nav>';
  }

  function renderHome() {
    setCrumb("EDU · 직무 교육 홈");
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · 직무 교육</p><h2>직무 교육 홈</h2>'
      + '<p class="sub">스낵큐레이션 · 가든 · 총무지원 크루가 현장에서 일하는 데 필요한 직무 교육을 한곳에서 관리해요.</p></div></div>'
      + '<div class="part-grid">' + PARTS.map(function (p) {
          var tag = p.on ? "a" : "div";
          return '<' + tag + ' class="part-card ' + (p.on ? "is-on" : "is-soon") + '"' + (p.on ? ' href="#/' + p.key + '"' : "") + '>'
            + '<div class="part-card__top"><span class="part-card__ic">' + p.ic + '</span>'
            + (p.on ? '<span class="pill pill--live">운영 중</span>' : '<span class="pill">준비 중</span>') + '</div>'
            + '<div><h3>' + p.name + '</h3><p>' + p.desc + '</p></div>'
            + '<div class="part-card__f" id="part-' + p.key + '">' + (p.on ? '<span>불러오는 중…</span>' + IC.arrow : '<span>교육 자료를 준비하고 있어요</span>') + '</div>'
            + '</' + tag + '>';
        }).join("") + '</div>'
      + '<div class="sec-h"><h3>진행 중인 교육 서명</h3><a href="' + SIGN + '">교육 서명 관리 →</a></div>'
      + partLegendHtml()
      + '<div id="homeSessions" class="session-grid"><div class="empty">불러오는 중…</div></div></div>';
    Store.listMaterials("garden").then(function (ms) {
      ms = ms.filter(function (x) { return !EduLib.isDraft(x); });
      var f = document.getElementById("part-garden");
      if (f) f.innerHTML = '<span>교육 자료 <b>' + ms.length + '건</b>' + (ms.some(function (x) { return x.needsSign; }) ? ' · 서명 받는 자료 <b>' + ms.filter(function (x) { return x.needsSign; }).length + '건</b>' : "") + '</span>' + IC.arrow;
    }).catch(function () { var f = document.getElementById("part-garden"); if (f) f.innerHTML = '<span>교육 자료실 열기</span>' + IC.arrow; });
    Store.listMaterials("support").then(function (ms) {
      ms = ms.filter(function (x) { return !EduLib.isDraft(x); });
      var f = document.getElementById("part-support");
      if (f) f.innerHTML = '<span>' + (ms.length ? '교육 자료 <b>' + ms.length + '건</b>' : '교육 자료실 열기') + '</span>' + IC.arrow;
    }).catch(function () { var f = document.getElementById("part-support"); if (f) f.innerHTML = '<span>교육 자료실 열기</span>' + IC.arrow; });
    EduSnackStudy.summary().then(function (st) {
      var f = document.getElementById("part-snack");
      if (f) f.innerHTML = '<span>AI 스터디 기준 달성 <b>' + st.goal + ' / ' + st.n + '명</b></span>' + IC.arrow;
    }).catch(function () {});
    sessionsWithParts().then(function (sessions) {
      var st = signStats(sessions); paintNavCount(st);
      var g = document.getElementById("homeSessions"); if (!g) return;
      g.innerHTML = st.active.length ? st.active.map(sessionCardHtml).join("")
        : '<div class="empty" style="grid-column:1/-1">진행 중인 교육 서명이 없어요.<br><a href="' + SIGN + '"><b>교육 서명 관리</b></a>에서 새 교육을 만들 수 있어요.</div>';
    });
  }

  function renderGardenHome() {
    setCrumb("EDU · 가든 교육");
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · GARDEN</p><h2>가든 교육</h2>'
      + '<p class="sub">링키지랩 가드너가 알아야 할 장비 관리 · 식물 관리 · 안전 교육 자료를 모아요.</p></div>'
      + '<div class="head-acts"><button class="btn btn--draftbox" id="gDraftBox">임시보관함 <span class="draft-n" data-draft-n>–</span></button><button class="btn btn--primary" id="gNewMat">+ 교육 자료 만들기</button></div></div>'
      + gardenSubnav("garden")
      + '<dl class="summary" id="gSummary">'
        + '<div><dt>교육 자료</dt><dd>–</dd></div><div><dt>서명 받는 자료</dt><dd>–</dd></div>'
        + '<div><dt>임시보관함</dt><dd>–</dd></div><div><dt>사진</dt><dd>–</dd></div></dl>'
      + '<div class="sec-h"><h3>바로가기</h3></div>'
      + '<div class="quick-grid">'
        + '<a class="quick" href="aquapocket/"><div class="quick__h">' + IC.book + '<b>아쿠아포켓 사용법 교육</b><span class="pill pill--live">신규</span></div>'
          + '<p>두두와 페피가 그림을 짚어 주며 알려 줘요. 다음 버튼으로 한 컷씩 넘기고 퀴즈도 풀어요.</p>'
          + '<div class="chips"><span>8개 수업</span><span>퀴즈</span><span>이수 확인</span></div></a>'
        + '<a class="quick" href="safety/"><div class="quick__h">' + IC.book + '<b>옥외조경 안전작업 교육</b><span class="pill pill--live">신규</span></div>'
          + '<p>O X 퀴즈를 풀고 정답 설명을 한 컷씩 봐요. 멈춤 3단계까지 배워요.</p>'
          + '<div class="chips"><span>퀴즈 8문제</span><span>멈춤 3단계</span><span>이수 확인</span></div></a>'
        + '<a class="quick" href="#/garden/library"><div class="quick__h">' + IC.book + '<b>교육 자료실</b><span class="pill pill--live">운영 중</span></div>'
          + '<div class="chips">' + GARDEN_TOPICS.map(function (t) { return '<span>' + t + '</span>'; }).join("") + '</div></a>'
        + '<a class="quick" href="' + SIGN + '"><div class="quick__h">' + IC.sign + '<b>교육 서명 관리</b><span class="pill">파트 공통</span></div>'
          + '<p>서명이 필요한 교육은 자료를 만들 때 서명 세션과 연결돼요.</p></a>'
        + '<a class="quick" href="#/garden/progress"><div class="quick__h">' + IC.chk + '<b>이수 현황</b><span class="pill pill--live">운영 중</span></div>'
          + '<p>크루별로 어떤 교육을 마쳤는지 한눈에 봐요.</p></a>'
      + '</div>'
      + '<div class="sec-h"><h3>최근 교육 자료</h3><a href="#/garden/library">전체 보기 →</a></div>'
      + '<div id="gMats"></div></div>';
    var opts = { admin: Auth.can("material:garden"), part: "garden", by: Admin.current(), limit: 6, noTopics: true };
    if (!opts.admin) document.getElementById("gNewMat").hidden = document.getElementById("gDraftBox").hidden = true;
    document.getElementById("gDraftBox").onclick = function () { EduLib.showDrafts(); location.hash = "#/garden/library"; };
    document.getElementById("gNewMat").onclick = function () { EduLib.openCreate(opts); };
    EduLib.mountList(document.getElementById("gMats"), opts).then(function (ms) {
      var sm = document.getElementById("gSummary"); if (!sm) return;
      var drafts = ms.filter(EduLib.isDraft).length; ms = ms.filter(function (x) { return !EduLib.isDraft(x); });
      var photos = 0, topics = {}; ms.forEach(function (x) { photos += (x.steps || []).filter(function (s) { return s.u; }).length; if (x.topic) topics[x.topic] = 1; });
      sm.innerHTML = '<div><dt>교육 자료</dt><dd>' + ms.length + '<small>건</small></dd></div>'
        + '<div><dt>서명 받는 자료</dt><dd>' + ms.filter(function (x) { return x.needsSign; }).length + '<small>건</small></dd></div>'
        + '<div><dt>임시보관함</dt><dd>' + drafts + '<small>건</small></dd></div>'
        + '<div><dt>사진</dt><dd>' + photos + '<small>장</small></dd></div>';
    });
    Store.listSessions().then(function (s) { paintNavCount(signStats(s)); }).catch(function () {});
  }

  /* ---------------- 스낵큐레이션 교육 · AI 스터디 (js/snack-study.js) ---------------- */
  var SNACK_TOPICS = EduLib.topicsOf ? EduLib.topicsOf("snack") : [];
  function snackSubnav(cur) {
    var items = [["snack", "스낵 교육 홈"], ["manual", "매뉴얼 교육", "manual/"], ["snack/library", "교육 자료실"], ["snack/progress", "이수 현황"]];
    return '<nav class="subnav" aria-label="스낵 교육 메뉴">' + items.map(function (x) {
      return '<a href="' + (x[2] || "#/" + x[0]) + '"' + (x[0] === cur ? ' aria-current="page"' : "") + '>' + x[1] + '</a>';
    }).join("") + '</nav>';
  }
  function renderSnackHome() {
    setCrumb("EDU · 스낵큐레이션 교육");
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · SNACK</p><h2>스낵큐레이션 교육</h2>'
      + '<p class="sub">스낵&가든사업팀 AI 스터디와 스낵바 운영 · 진열 · 위생 교육 자료를 모아요.</p></div></div>'
      + snackSubnav("snack")
      + '<div class="sec-h"><h3>바로가기</h3></div>'
      + '<div class="quick-grid">'
        + '<a class="quick" href="manual/"><div class="quick__h">' + IC.book + '<b>스낵큐레이션 매뉴얼 교육</b><span class="pill pill--live">신규</span></div>'
          + '<p>두두와 페피가 한 컷씩 짚어 주는 운영 매뉴얼 교육이에요. 닉네임으로 입장해서 끝까지 하면 이수가 기록돼요.</p>'
          + '<div class="chips"><span>8단계</span><span>수업 49개</span><span>안내 영상</span><span>퀴즈</span></div></a>'
        + '<a class="quick" href="#/snack/library"><div class="quick__h">' + IC.book + '<b>교육 자료실</b><span class="pill pill--live">운영 중</span></div>'
          + '<p>AI 스터디 추천 강의 5개와 스낵 교육 자료를 봐요.</p>'
          + '<div class="chips">' + SNACK_TOPICS.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join("") + '</div></a>'
        + '<a class="quick" href="' + SIGN + '"><div class="quick__h">' + IC.sign + '<b>교육 서명 관리</b><span class="pill">파트 공통</span></div>'
          + '<p>서명이 필요한 교육은 교육 서명 관리에서 만들어요.</p></a>'
        + '<a class="quick" href="#/snack/progress"><div class="quick__h">' + IC.chk + '<b>이수 현황</b><span class="pill pill--live">운영 중</span></div>'
          + '<p id="snackStudyLine">AI 스터디 — 강의 5개 중 2개 이상 보면 달성</p></a>'
      + '</div></div>';
    EduSnackStudy.summary().then(function (st) {
      var el = document.getElementById("snackStudyLine");
      if (el) el.innerHTML = 'AI 스터디 달성 <b>' + st.goal + ' / ' + st.n + '명</b> (' + st.pct + '%) · 강의 5개 중 2개 이상 보면 달성';
    }).catch(function () {});
  }
  function renderSnackLibrary() {
    setCrumb("EDU · 스낵큐레이션 교육 · 교육 자료실");
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · SNACK</p><h2>교육 자료실</h2>'
      + '<p class="sub">AI 스터디 추천 강의와 스낵바 운영 · 진열 · 위생 교육 자료를 모아요.</p></div>'
      + '<div class="head-acts"><button class="btn btn--draftbox" id="sDraftBox">임시보관함 <span class="draft-n" data-draft-n>–</span></button><button class="btn btn--primary" id="sNewMat">+ 교육 자료 만들기</button></div></div>'
      + snackSubnav("snack/library")
      + '<div class="sec-h"><h3>AI 스터디 · 추천 강의</h3><span class="ss-sub">Gemini 업무 활용 · YouTube</span></div>'
      + '<div id="sCourses"></div>'
      + '<div class="sec-h"><h3>스낵 교육 자료</h3></div>'
      + '<div id="sLibList"></div></div>';
    var opts = { admin: Auth.can("material:snack"), part: "snack", by: Admin.current() };
    if (!opts.admin) document.getElementById("sNewMat").hidden = document.getElementById("sDraftBox").hidden = true;
    document.getElementById("sDraftBox").onclick = function () { EduLib.showDrafts(); var l = document.getElementById("sLibList"); if (l) l.scrollIntoView({ behavior: "smooth", block: "start" }); };
    document.getElementById("sNewMat").onclick = function () { EduLib.openCreate(opts); };
    EduSnackStudy.mountCourses(document.getElementById("sCourses"));
    EduLib.mountList(document.getElementById("sLibList"), opts);
  }
  function renderSnackProgress() {
    setCrumb("EDU · 스낵큐레이션 교육 · 이수 현황");
    EduSnackStudy.render(view, { canEdit: Auth.can("material:snack"), by: Admin.current(),
      head: '<div class="page-head"><div><p class="eyebrow">EDU · SNACK</p><h2>이수 현황</h2>'
        + '<p class="sub">AI 스터디는 강의 체크로 이수를 확인해요. 강의 5개 중 2개 이상 보면 달성이에요.</p></div></div>'
        + snackSubnav("snack/progress") });
  }

  /* ---------------- 총무지원 교육 (가든과 같은 구조: 홈 · 교육 자료실 · 이수 현황) ---------------- */
  var SUPPORT_TOPICS = EduLib.topicsOf ? EduLib.topicsOf("support") : [];
  function supportSubnav(cur) {
    var items = [["support", "총무지원 교육 홈"], ["support/library", "교육 자료실"], ["support/progress", "이수 현황"]];
    return '<nav class="subnav" aria-label="총무지원 교육 메뉴">' + items.map(function (x) {
      return '<a href="#/' + x[0] + '"' + (x[0] === cur ? ' aria-current="page"' : "") + '>' + x[1] + '</a>';
    }).join("") + '</nav>';
  }
  function renderSupportHome() {
    setCrumb("EDU · 총무지원 교육");
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · SUPPORT</p><h2>총무지원 교육</h2>'
      + '<p class="sub">총무지원 크루가 알아야 할 업무 · 사무 지원 · 안전 교육 자료를 모아요.</p></div>'
      + '<div class="head-acts"><button class="btn btn--draftbox" id="uDraftBox">임시보관함 <span class="draft-n" data-draft-n>–</span></button><button class="btn btn--primary" id="uNewMat">+ 교육 자료 만들기</button></div></div>'
      + supportSubnav("support")
      + '<dl class="summary" id="uSummary">'
        + '<div><dt>교육 자료</dt><dd>–</dd></div><div><dt>서명 받는 자료</dt><dd>–</dd></div>'
        + '<div><dt>임시보관함</dt><dd>–</dd></div><div><dt>사진</dt><dd>–</dd></div></dl>'
      + '<div class="sec-h"><h3>바로가기</h3></div>'
      + '<div class="quick-grid">'
        + '<a class="quick" href="#/support/library"><div class="quick__h">' + IC.book + '<b>교육 자료실</b><span class="pill pill--live">운영 중</span></div>'
          + '<div class="chips">' + SUPPORT_TOPICS.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join("") + '</div></a>'
        + '<a class="quick" href="' + SIGN + '"><div class="quick__h">' + IC.sign + '<b>교육 서명 관리</b><span class="pill">파트 공통</span></div>'
          + '<p>서명이 필요한 교육은 자료를 만들 때 서명 세션과 연결돼요.</p></a>'
        + '<a class="quick" href="#/support/progress"><div class="quick__h">' + IC.chk + '<b>이수 현황</b><span class="pill pill--live">운영 중</span></div>'
          + '<p>크루별로 어떤 교육을 마쳤는지 한눈에 봐요.</p></a>'
      + '</div>'
      + '<div class="sec-h"><h3>최근 교육 자료</h3><a href="#/support/library">전체 보기 →</a></div>'
      + '<div id="uMats"></div></div>';
    var opts = { admin: Auth.can("material:support"), part: "support", by: Admin.current(), limit: 6, noTopics: true };
    if (!opts.admin) document.getElementById("uNewMat").hidden = document.getElementById("uDraftBox").hidden = true;
    document.getElementById("uDraftBox").onclick = function () { EduLib.showDrafts(); location.hash = "#/support/library"; };
    document.getElementById("uNewMat").onclick = function () { EduLib.openCreate(opts); };
    EduLib.mountList(document.getElementById("uMats"), opts).then(function (ms) {
      var sm = document.getElementById("uSummary"); if (!sm || !ms) return;
      var drafts = ms.filter(EduLib.isDraft).length; ms = ms.filter(function (x) { return !EduLib.isDraft(x); });
      var photos = 0; ms.forEach(function (x) { photos += (x.steps || []).filter(function (s) { return s.u; }).length; });
      sm.innerHTML = '<div><dt>교육 자료</dt><dd>' + ms.length + '<small>건</small></dd></div>'
        + '<div><dt>서명 받는 자료</dt><dd>' + ms.filter(function (x) { return x.needsSign; }).length + '<small>건</small></dd></div>'
        + '<div><dt>임시보관함</dt><dd>' + drafts + '<small>건</small></dd></div>'
        + '<div><dt>사진</dt><dd>' + photos + '<small>장</small></dd></div>';
    });
  }
  function renderSupportLibrary() {
    setCrumb("EDU · 총무지원 교육 · 교육 자료실");
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · SUPPORT</p><h2>교육 자료실</h2>'
      + '<p class="sub">총무지원 업무 · 사무 지원처럼 현장에서 보는 교육 자료를 단계별 사진과 설명으로 올려요.</p></div>'
      + '<div class="head-acts"><button class="btn btn--draftbox" id="uDraftBox2">임시보관함 <span class="draft-n" data-draft-n>–</span></button><button class="btn btn--primary" id="uNewMat2">+ 교육 자료 만들기</button></div></div>'
      + supportSubnav("support/library")
      + '<div id="uLibList"></div></div>';
    var opts = { admin: Auth.can("material:support"), part: "support", by: Admin.current() };
    if (!opts.admin) document.getElementById("uNewMat2").hidden = document.getElementById("uDraftBox2").hidden = true;
    document.getElementById("uDraftBox2").onclick = function () { EduLib.showDrafts(); var l = document.getElementById("uLibList"); if (l) l.scrollIntoView({ behavior: "smooth", block: "start" }); };
    document.getElementById("uNewMat2").onclick = function () { EduLib.openCreate(opts); };
    EduLib.mountList(document.getElementById("uLibList"), opts);
  }
  function renderSupportProgress() {
    setCrumb("EDU · 총무지원 교육 · 이수 현황");
    EduProgress.render(view, { part: "support", crewList: fetchCrewList,
      head: '<div class="page-head"><div><p class="eyebrow">EDU · SUPPORT</p><h2>이수 현황</h2>'
        + '<p class="sub">서명 받는 교육은 서명으로, 그 밖의 교육은 크루가 끝까지 보고 누른 &lsquo;다 봤어요&rsquo;로 이수를 확인해요.</p></div></div>'
        + supportSubnav("support/progress") });
  }

  /* ---------------- 법정의무교육 (js/legal.js) ---------------- */
  function renderLegal() {
    setCrumb("EDU · 법정의무교육");
    EduLegal.render(view, { admin: Auth.can("sign"), by: Admin.current(),
      shareUrl: location.origin + location.pathname.replace(/index\.html$/, "").replace(/\/$/, "") + "/legal",
      head: '<div class="page-head"><div><p class="eyebrow">EDU · 법정의무교육</p><h2>법정의무교육</h2>'
        + '<p class="sub">모든 크루가 반드시 들어야 하는 필수 교육이에요. 해마다 일정과 안내를 여기서 관리해요.</p></div></div>' });
  }

  /* ---------------- 이수 현황 (js/progress.js) ---------------- */
  function renderProgress() {
    setCrumb("EDU · 가든 교육 · 이수 현황");
    syncCrewsFromOps().then(function (changed) { if (changed && location.hash === "#/garden/progress") renderProgress(); });
    EduProgress.render(view, { part: "garden", crewList: fetchCrewList,
      onRefresh: function (btn) {
        btn.disabled = true; btn.textContent = "OPS 명단 확인 중…";
        syncCrewsFromOps(true).then(function (changed) {
          toast(changed ? "크루 명단을 새로 맞췄어요" : crewSync ? "크루 명단이 이미 최신이에요" : "OPS 명단이 응답하지 않아요. 잠시 후 다시 눌러 주세요.");
          if (location.hash === "#/garden/progress") renderProgress();
        });
      },
      head: '<div class="page-head"><div><p class="eyebrow">EDU · GARDEN</p><h2>이수 현황</h2>'
        + '<p class="sub">서명 받는 교육은 서명으로, 그 밖의 교육은 크루가 끝까지 보고 누른 ‘다 봤어요’로 이수를 확인해요.</p></div></div>'
        + gardenSubnav("garden/progress") });
  }

  /* ---------------- 가든 교육 자료실 (js/library.js) ---------------- */
  function libraryUrl() { return location.origin + location.pathname.replace(/index\.html$/, "").replace(/\/$/, "") + "/library.html"; }
  function renderLibrary() {
    setCrumb("EDU · 가든 교육 · 교육 자료실");
    var url = libraryUrl();
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">EDU · GARDEN</p><h2>교육 자료실</h2>'
      + '<p class="sub">장비 관리 방법처럼 현장에서 보는 교육 자료를 단계별 사진과 설명으로 올려요.</p></div>'
      + '<div class="head-acts"><button class="btn btn--draftbox" id="draftBoxBtn">임시보관함 <span class="draft-n" data-draft-n>–</span></button><button class="btn btn--primary" id="newMaterialBtn">+ 교육 자료 만들기</button></div></div>'
      + gardenSubnav("garden/library")
      + '<div class="share-box"><div style="flex:1;min-width:200px"><p class="hint" style="margin:0 0 6px">크루용 자료 보기 페이지 (로그인 없이 보기만 · 한 번 공유하면 계속 사용)</p>'
      + '<input type="text" readonly value="' + esc(url) + '" id="libUrlInput" /></div>'
      + '<button class="btn btn--sm" id="copyLibBtn">링크 복사</button>'
      + '<img class="qr-box" width="72" height="72" alt="QR" src="https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=' + encodeURIComponent(url) + '" /></div>'
      + '<div id="libList"></div></div>';
    var opts = { admin: Auth.can("material:garden"), part: "garden", by: Admin.current() };
    if (!opts.admin) document.getElementById("newMaterialBtn").hidden = document.getElementById("draftBoxBtn").hidden = true;
    document.getElementById("draftBoxBtn").onclick = function () { EduLib.showDrafts(); var l = document.getElementById("libList"); if (l) l.scrollIntoView({ behavior: "smooth", block: "start" }); };
    document.getElementById("newMaterialBtn").onclick = function () { EduLib.openCreate(opts); };
    document.getElementById("copyLibBtn").onclick = function () {
      var input = document.getElementById("libUrlInput");
      (navigator.clipboard ? navigator.clipboard.writeText(input.value) : Promise.reject()).then(function () { toast("링크를 복사했습니다"); })
        .catch(function () { input.select(); document.execCommand("copy"); toast("링크를 복사했습니다"); });
    };
    EduLib.mountList(document.getElementById("libList"), opts);
  }

  var PREP = {
    library_unused: { crumb: "EDU · 가든 교육 · 자료실", eyebrow: "EDU · GARDEN", title: "교육 자료실", sub: "가든 교육 자료를 주제별로 모아 볼 수 있어요.", ic: IC.book, sn: "garden/library",
      msg: "장비 관리 방법처럼 현장에서 바로 보는 단계별 교육 자료를 이곳에 올릴 예정이에요.", chips: GARDEN_TOPICS },
    progress: { crumb: "EDU · 가든 교육 · 이수 현황", eyebrow: "EDU · GARDEN", title: "이수 현황", sub: "크루별 교육 이수 상태를 한눈에 봐요.", ic: IC.chk, sn: "garden/progress",
      msg: "교육 자료실과 교육 서명이 연결되면 크루 × 교육 표로 이수 여부를 보여 드려요.", chips: [] },
    snack: { crumb: "EDU · 스낵큐레이션 교육", eyebrow: "EDU · SNACK", title: "스낵큐레이션 교육", sub: "스낵바 운영 · 진열 · 위생 교육", ic: IC.cup,
      msg: "가든 교육 구성을 먼저 완성한 뒤 같은 방식으로 열어요.", chips: [] },
    support: { crumb: "EDU · 총무지원 교육", eyebrow: "EDU · SUPPORT", title: "총무지원 교육", sub: "총무지원 업무 · 사무 지원 교육", ic: IC.box,
      msg: "가든 교육 구성을 먼저 완성한 뒤 같은 방식으로 열어요.", chips: [] }
  };
  function renderPrep(key) {
    var p = PREP[key]; setCrumb(p.crumb);
    view.innerHTML = '<div class="wrap"><div class="page-head"><div><p class="eyebrow">' + p.eyebrow + '</p><h2>' + p.title + '</h2><p class="sub">' + p.sub + '</p></div></div>'
      + (p.sn ? gardenSubnav(p.sn) : "")
      + '<div class="prep">' + p.ic + '<b>준비 중이에요</b><p>' + p.msg + '</p>'
      + (p.chips.length ? '<div class="chips">' + p.chips.map(function (t) { return '<span>' + t + '</span>'; }).join("") + '</div>' : "")
      + '</div></div>';
  }
  window.addEventListener("hashchange", route);

  /* ---------------- 목록 화면 ---------------- */
  function listTab() { try { return localStorage.getItem("edusign-list-tab") || "active"; } catch (e) { return "active"; } }
  function setListTab(t) { try { localStorage.setItem("edusign-list-tab", t); } catch (e) {} }

  /* 파트 색(형광): 명단 부서로 판단. 세 파트가 모두 있으면 '공통' 하나로 */
  var PART_DOTS = [
    { key: "snack", label: "스낵큐레이션", test: /스낵/ },
    { key: "garden", label: "가든", test: /가든/ },
    { key: "support", label: "총무지원", test: /총무/ }
  ];
  function partsOf(depts) {
    var on = PART_DOTS.filter(function (p) { return (depts || []).some(function (d) { return p.test.test(d); }); });
    return on.length === PART_DOTS.length ? [{ key: "common", label: "공통 (스낵큐레이션 · 가든 · 총무지원)" }] : on;
  }
  function partDotsHtml(s) {
    if (!s.parts || !s.parts.length) return "";
    return '<span class="pdots" role="img" aria-label="참석 파트: ' + esc(s.parts.map(function (p) { return p.label; }).join(", ")) + '">'
      + s.parts.map(function (p) { return '<i class="pdot pdot--' + p.key + '" title="' + esc(p.label) + '"></i>'; }).join("") + '</span>';
  }
  function partLegendHtml() {
    return '<div class="plegend">' + PART_DOTS.concat([{ key: "common", label: "공통" }]).map(function (p) {
      return '<span><i class="pdot pdot--' + p.key + '"></i>' + p.label + '</span>'; }).join("") + '</div>';
  }
  // 세션 목록 + 참석 파트. 부서를 못 읽어도 목록은 그대로 보인다
  function sessionsWithParts() {
    return Promise.all([Store.listSessions(), Store.listSessionDepts().catch(function () { return {}; })])
      .then(function (a) { a[0].forEach(function (s) { s.parts = partsOf(a[1][s.id]); }); return a[0]; });
  }

  function sessionCardHtml(s) {
    var pct = s.total ? Math.round((s.signed / s.total) * 100) : 0;
    var badge = s.locked ? '<span class="badge badge--done">마감</span>' : '<span class="badge badge--live">진행중</span>';
    return '<a class="session-card' + (s.locked ? " session-card--archived" : "") + '" href="' + SIGN + '/' + encodeURIComponent(s.id) + '">'
      + '<div class="session-card__top"><span class="session-card__date mono">' + esc(s.date || "") + '</span><span class="session-card__tags">' + partDotsHtml(s) + badge + '</span></div>'
      + '<div><div class="session-card__title">' + esc(s.title || s.category || "제목 없음") + '</div>'
      + '<div class="session-card__cat">' + esc(s.category || "") + '</div></div>'
      + '<div class="session-card__progress"><div class="progress-bar"><div class="progress-bar__fill" style="width:' + pct + '%"></div></div>'
      + '<span class="session-card__count mono">' + s.signed + '/' + s.total + '명</span></div>'
      + (s.driveFolderUrl ? '<span class="session-card__drive" data-drive="' + esc(s.driveFolderUrl) + '">드라이브 링크</span>' : "")
      + '</a>';
  }

  function renderList() {
    setCrumb("EDU · 교육 서명 관리");
    view.innerHTML = '<div class="wrap"><div class="page-head">'
      + '<div><p class="eyebrow">EDU · SIGN</p><h2>교육 서명 관리</h2><p class="sub">스낵큐레이션 · 가든 · 총무지원 교육 회차를 만들고 서명 링크를 공유하세요.</p></div>'
      + '<div class="row-actions" style="gap:8px"><button class="btn" id="pdfExportBtn">PDF 출력</button>'
      + '<button class="btn btn--primary" id="newSessionBtn">+ 새 교육 세션</button></div>'
      + '</div>'
      + EduIntern.tabsHtml("sign")
      + '<div class="seg" id="sessionTabs" role="tablist" hidden>'
        + '<button class="seg__btn is-on" type="button" role="tab" data-tab="active">진행중 <span class="seg__n" id="cntActive">0</span></button>'
        + '<button class="seg__btn" type="button" role="tab" data-tab="archive">아카이브 <span class="seg__n" id="cntArchive">0</span></button>'
      + '</div>' + partLegendHtml()
      + '<div id="sessionGrid" class="session-grid"><div class="empty">불러오는 중…</div></div></div>';

    document.getElementById("newSessionBtn").addEventListener("click", function () { openSessionModal(); });
    document.getElementById("pdfExportBtn").addEventListener("click", openPdfExportModal);

    sessionsWithParts().then(function (sessions) {
      var grid = document.getElementById("sessionGrid");
      var tabs = document.getElementById("sessionTabs");
      var active = sessions.filter(function (s) { return !s.locked; });
      var archived = sessions.filter(function (s) { return !!s.locked; });
      paintNavCount(signStats(sessions));
      document.getElementById("cntActive").textContent = active.length;
      document.getElementById("cntArchive").textContent = archived.length;
      tabs.hidden = false;

      function paint(which) {
        setListTab(which);
        tabs.querySelectorAll(".seg__btn").forEach(function (b) { b.classList.toggle("is-on", b.dataset.tab === which); });
        var list = which === "archive" ? archived : active;
        if (!list.length) {
          var msg = which === "archive"
            ? '마감된 교육이 없습니다.<br>세션 상세에서 <b>서명 마감</b>을 누르면 여기(아카이브)로 이동합니다.'
            : (sessions.length
                ? '진행 중인 교육이 없습니다.<br><b>아카이브</b> 탭에서 마감된 교육을 확인할 수 있어요.'
                : '아직 등록된 교육 세션이 없습니다.<br><b>+ 새 교육 세션</b>으로 첫 세션을 만들어보세요.');
          grid.innerHTML = '<div class="empty" style="grid-column:1/-1">' + msg + '</div>';
          if (which !== "archive") EduIntern.pinCards(grid);
          return;
        }
        grid.innerHTML = list.map(sessionCardHtml).join("");
        if (which !== "archive") EduIntern.pinCards(grid);   // 중증장애인턴제 출석 카드는 진행중 맨 앞에
        grid.querySelectorAll(".session-card__drive").forEach(function (el) {
          el.addEventListener("click", function (e) {
            e.preventDefault(); e.stopPropagation();
            window.open(el.dataset.drive, "_blank", "noopener");
          });
        });
      }

      tabs.querySelectorAll(".seg__btn").forEach(function (b) {
        b.addEventListener("click", function () { paint(b.dataset.tab); });
      });
      paint(listTab());
    });
  }

  /* ---------------- 상세 화면 ---------------- */
  /* sign.html은 이제 이름 로그인 → 교육 선택 → 서명 흐름의 공용 페이지라
     세션마다 다른 링크가 필요 없음 — 크루는 이 링크 하나만 북마크해두면 됨 */
  function signUrl() {
    if (window.CONFIG && CONFIG.signUrl) return CONFIG.signUrl; // 공유용 고정 주소(Cloudflare)
    return location.origin + location.pathname.replace(/index\.html$/, "").replace(/\/$/, "") + "/sign.html";
  }

  function renderDetail(id) {
    setCrumb("EDU · 교육 서명 관리");
    view.innerHTML = '<div class="wrap"><div class="empty">불러오는 중…</div></div>';
    // 실명(영문) 표시용 — 저장된 목록이 있으면 바로, 처음이면 최대 4초 기다림
    var realP = window.RealName ? Promise.race([RealName.load(), new Promise(function (r) { setTimeout(r, 4000); })]) : Promise.resolve();
    Promise.all([Store.getSession(id), realP]).then(function (arr) { return arr[0]; }).then(function (d) {
      if (!d || !d.session) { view.innerHTML = '<div class="wrap"><div class="empty">세션을 찾을 수 없습니다. <a href="' + SIGN + '">목록으로</a></div></div>'; return; }
      var s = d.session, roster = d.roster || [];
      var signed = roster.filter(function (r) { return !!r.signature; }).length;
      var url = signUrl();
      var consent = Consent.isConsent(s), cCols = consent ? Consent.cols(s)
        : ((s.meta && Array.isArray(s.meta.checks)) ? s.meta.checks.map(function (c) { return { key: c.key, label: c.short || c.label, sub: c.label }; }) : []);
      var refused = consent ? roster.filter(Consent.isRefused).length : 0;
      // 동의서는 전용 링크 — 이 명단 이름만 보이고 공용 서명 링크에는 안 나옴
      if (consent) url += (url.indexOf("?") < 0 ? "?" : "&") + "s=" + encodeURIComponent(s.id);

      view.innerHTML = '<div class="wrap">'
        + '<div class="detail-head"><a class="back-link" href="' + SIGN + '">← 교육 서명 관리</a></div>'
        + '<div class="page-head">'
        + '<div><p class="eyebrow">' + esc(s.date || "") + ' · ' + (s.locked ? "마감" : "진행중") + '</p>'
        + '<h2>' + esc(consent ? Consent.doc.docTitle : (s.title || s.category || "제목 없음")) + '</h2>'
        + '<p class="sub">' + esc(consent ? Consent.event(s) : (s.category || "")) + '</p></div>'
        + '<div class="row-actions" style="gap:8px">'
        + '<button class="btn btn--sm" id="editSessionBtn">세션 수정</button>'
        + '<button class="btn btn--sm" id="toggleLockBtn">' + (s.locked ? "마감 해제" : "서명 마감") + '</button>'
        + '<button class="btn btn--sm" id="excelBtn">⬇ 엑셀</button>'
        + '<button class="btn btn--sm btn--primary" id="printBtn">' + (consent ? "동의서 PDF" : "출력(PDF)") + '</button>'
        + (Admin.isAuthed() ? '<button class="btn btn--sm btn--danger" id="deleteSessionBtn">세션 삭제</button>' : "")
        + '</div></div>'

        + '<div class="stat-row">'
        + '<div class="stat"><div class="stat__label">전체 인원</div><div class="stat__value">' + roster.length + '</div></div>'
        + '<div class="stat"><div class="stat__label">서명 완료</div><div class="stat__value accent">' + signed + '</div></div>'
        + (consent ? '<div class="stat"><div class="stat__label">미동의</div><div class="stat__value">' + refused + '</div></div>' : "")
        + '<button type="button" class="stat stat--btn" id="unsignedStat" title="누르면 미서명자 목록이 보여요"><div class="stat__label">미서명 ▾</div><div class="stat__value">' + (roster.length - signed - refused) + '</div></button>'
        + '</div>'
        + '<div id="unsignedPanel" class="unsigned-panel" hidden></div>'

        + '<div class="share-box">'
          + '<div style="flex:1;min-width:200px"><p class="hint" style="margin:0 0 6px">' + (consent ? "이 동의서 전용 서명 링크 — 대상자 이름만 보여요 (공용 서명 링크에는 안 나와요)" : "크루용 서명 페이지 (모든 세션 공용 — 한 번만 공유하면 계속 사용)") + '</p>'
          + '<input type="text" readonly value="' + esc(url) + '" id="shareUrlInput" /></div>'
          + '<button class="btn btn--sm" id="copyLinkBtn">링크 복사</button>'
          + '<img class="qr-box" width="72" height="72" alt="QR" src="https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=' + encodeURIComponent(url) + '" />'
          + '</div>'

        + '<div id="autoRosterCheck"></div>'
        + '<div class="board"><div class="board__head">'
        + '<h3 class="board__title">' + (consent ? "서명 대상자" : "참석자 명단") + ' <span class="chip-mono">' + roster.length + '명</span></h3>'
        + (s.locked ? "" : '<button class="btn btn--sm btn--primary" id="addRosterBtn">+ 명단 등록</button>')
        + '</div>'
        + '<div class="board__scroll"><table class="board__table"><thead><tr>'
        + '<th>연번</th><th>부서</th><th>성명</th><th>서명</th>'
        + cCols.map(function (c) { return '<th title="' + esc(c.sub || "") + '">' + esc(c.label) + '</th>'; }).join("")
        + '<th>서명시각</th>' + (s.locked ? "" : '<th></th>')
        + '</tr></thead><tbody>'
        + (roster.length ? roster.map(function (r, i) { return rosterRow(s.locked, r, i + 1, cCols); }).join("")
            : '<tr><td colspan="' + (6 + cCols.length) + '" class="board__empty">등록된 명단이 없습니다. <b>+ 명단 등록</b>으로 참석 예정자를 추가하세요.</td></tr>')
        + '</tbody></table></div></div>'

        + '<div class="board" style="margin-top:16px">'
        + '<div class="board__head"><h3 class="board__title">교육 사진</h3>'
        + '<div style="display:flex;gap:8px">'
        + (s.driveFolderUrl ? '<a class="btn btn--sm" href="' + esc(s.driveFolderUrl) + '" target="_blank" rel="noopener">Drive에서 열기</a>' : "")
        + '<label class="btn btn--sm btn--primary" style="cursor:pointer">+ 사진 업로드<input type="file" accept="image/*" id="photoInput" multiple hidden></label>'
        + '</div></div>'
        + '<div style="padding:14px 18px 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap"><label for="educatorInput" style="font-weight:700">교육자</label>'
        + '<input type="text" id="educatorInput" maxlength="40" autocomplete="off" placeholder="교육하신 분 이름 (예: 제이미)" value="' + esc((s.meta && s.meta.educator) || "") + '"' + (s.locked ? " disabled" : "") + ' style="min-width:220px;padding:8px 10px;border:1px solid var(--line,#ccc);border-radius:8px;font:inherit">'
        + '<span class="hint" id="educatorHint" style="margin:0">PDF 리포트의 교육 사진 아래에 함께 나와요</span></div>'
        + '<div id="photoGrid" style="padding:18px;display:flex;flex-wrap:wrap;gap:12px">불러오는 중…</div>'
        + '</div>'
        + '</div>';

      var unsignedBtn = document.getElementById("unsignedStat"), unsignedPanel = document.getElementById("unsignedPanel");
      if (unsignedBtn) unsignedBtn.addEventListener("click", function () {
        if (!unsignedPanel.hidden) { unsignedPanel.hidden = true; return; }
        var list = roster.filter(function (r) { return !(r.signature && String(r.signature).trim()) && !(consent && Consent.isRefused(r)); });
        unsignedPanel.innerHTML = list.length
          ? '<p class="unsigned-panel__t">미서명 ' + list.length + '명</p><div class="unsigned-panel__list">' + list.map(function (r) {
              var nm = consent ? Consent.printName(r) : (window.RealName ? RealName.display(r.name) : (r.name || ""));
              return '<span class="unsigned-chip">' + (r.dept ? '<small>' + esc(r.dept) + '</small> ' : "") + esc(nm) + '</span>';
            }).join("") + '</div>'
          : '<p class="unsigned-panel__t">모두 서명했어요 🎉</p>';
        unsignedPanel.hidden = false;
      });
      document.getElementById("editSessionBtn").addEventListener("click", function () { openSessionModal(s); });
      document.getElementById("printBtn").addEventListener("click", function () { window.open("print.html?id=" + encodeURIComponent(s.id), "_blank"); });
      document.getElementById("excelBtn").addEventListener("click", function () {
        var rows = roster.map(function (r, i) {
          var o = { 연번: i + 1, 부서: r.dept || "", 성명: consent ? Consent.printName(r) : (window.RealName ? RealName.display(r.name) : (r.name || "")), 서명여부: consent && Consent.isRefused(r) ? "미동의" : sigStatus_(r), 서명시각: fmtDateTime(r.signedAt) };
          cCols.forEach(function (c) { o[c.label] = (r.extra || {})[c.key] || ""; });
          return o;
        });
        var cols = [{ wch: 6 }, { wch: 10 }, { wch: consent ? 20 : 12 }, { wch: 9 }, { wch: 18 }].concat(cCols.map(function () { return { wch: 14 }; }));
        var fname = safeFileName_((s.date || "") + "_" + (s.title || s.category || "교육") + "_출석부") + ".xlsx";
        exportXlsx_(fname, "출석부", rows, cols);
      });
      var delSessionBtn = document.getElementById("deleteSessionBtn");
      if (delSessionBtn) delSessionBtn.addEventListener("click", function () {
        // 세션 삭제는 로그인한 관리자만 — 명단·서명 기록까지 함께 사라지므로 2단계로 확인한다.
        if (!Admin.isAuthed()) { toast("관리자만 삭제할 수 있습니다"); return; }
        var title = s.title || s.category || "이 세션";
        if (!confirm("[" + title + "] 세션을 삭제할까요?\n참석자 명단과 서명 기록이 모두 삭제되며 되돌릴 수 없습니다.")) return;
        if (!confirm("정말 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.")) return;
        delSessionBtn.disabled = true;
        Store.deleteSession(s.id).then(function () {
          toast("세션을 삭제했습니다");
          location.hash = SIGN;
        }).catch(function () {
          delSessionBtn.disabled = false;
          toast("삭제에 실패했습니다. 다시 시도해주세요.");
        });
      });
      document.getElementById("toggleLockBtn").addEventListener("click", function () {
        Store.setLocked(s.id, !s.locked).then(function () { toast(s.locked ? "서명을 다시 열었습니다" : "서명을 마감했습니다"); renderDetail(id); });
      });
      var copyBtn = document.getElementById("copyLinkBtn");
      if (copyBtn) copyBtn.addEventListener("click", function () {
        var input = document.getElementById("shareUrlInput");
        input.select();
        navigator.clipboard && navigator.clipboard.writeText(input.value).then(function () { toast("링크를 복사했습니다"); }).catch(function () { document.execCommand("copy"); toast("링크를 복사했습니다"); });
      });
      // 동의서: O/X 확인 칸 (roster.extra — supabase/consent.sql 실행 필요)
      function saveExtra(r, patch, done) {
        var next = Object.assign({}, r.extra || {}, patch);
        Store.updateRosterExtra(r.id, next).then(function () { r.extra = next; done && done(true); })
          .catch(function (e) { console.warn(e); toast("저장하지 못했어요 — supabase/consent.sql 을 먼저 실행해 주세요"); done && done(false); });
      }
      view.querySelectorAll("[data-mark]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var r = roster.find(function (x) { return x.id === btn.dataset.row; });
          var v = Consent.nextMark((r.extra || {})[btn.dataset.mark]), patch = {};
          patch[btn.dataset.mark] = v;
          btn.disabled = true;
          saveExtra(r, patch, function (ok) { btn.disabled = false; if (ok) { btn.textContent = v || "·"; btn.classList.toggle("is-empty", !v); } });
        });
      });

      var addBtn = document.getElementById("addRosterBtn");
      if (addBtn) addBtn.addEventListener("click", function () { openRosterModal(s.id, roster, s); });
      if (!consent) renderAutoRosterCheck(s, roster);

      view.querySelectorAll("[data-edit-roster]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var r = roster.find(function (x) { return x.id === btn.dataset.editRoster; });
          openRosterEditModal(r);
        });
      });
      view.querySelectorAll("[data-del-roster]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!confirm("이 명단을 삭제할까요? 서명 기록도 함께 삭제됩니다.")) return;
          Store.deleteRoster(btn.dataset.delRoster).then(function () { renderDetail(id); });
        });
      });

      var eduIn = document.getElementById("educatorInput");
      if (eduIn) eduIn.addEventListener("change", function () {
        var v = eduIn.value.trim(), hint = document.getElementById("educatorHint");
        Store.patchSessionMeta(s.id, { educator: v }).then(function (r) {
          if (r && r.ok) { s.meta = r.meta; if (hint) hint.textContent = "저장했어요"; toast(v ? "교육자 " + v + " 저장" : "교육자 이름을 지웠어요"); }
          else toast("이 모드에서는 저장할 수 없어요");
        }).catch(function () { toast("저장하지 못했어요. 인터넷 연결을 확인해 주세요."); });
      });

      document.getElementById("photoInput").addEventListener("change", function (e) {
        var files = Array.prototype.slice.call(e.target.files || []);
        if (!files.length) return;
        // 한 장씩 줄여서 올린다(폰 메모리 · 저장 용량 아끼기)
        var grid = document.getElementById("photoGrid"), done = 0, saved = 0;
        e.target.value = "";
        files.reduce(function (p, file) {
          return p.then(function () {
            if (grid) grid.textContent = "사진 올리는 중… " + (done + 1) + "/" + files.length;
            return shrinkPhoto(file).then(function (ph) {
              saved += Math.max(0, file.size - ph.size);
              return Store.uploadPhoto(s.id, ph.dataUrl, ph.name);
            }).then(function () { done++; });
          });
        }, Promise.resolve()).then(function () {
          toast("사진 " + done + "장을 올렸습니다" + (saved > 1048576 ? " · 용량 " + Math.round(saved / 1048576) + "MB 절약" : ""));
          renderPhotoGrid(s.id);
        }).catch(function (err) {
          console.warn(err); toast("사진을 올리지 못했습니다 (" + done + "/" + files.length + "장 완료). 인터넷 연결을 확인해 주세요.");
          renderPhotoGrid(s.id);
        });
      });
      renderPhotoGrid(s.id);
    });
  }

  /* 교육 사진 크게 보기: 좌우로 넘기기(버튼 · 화살표 키 · 밀기) · Esc/바깥 눌러 닫기 */
  function photoLightbox(photos, start) {
    var i = start || 0, n = photos.length;
    var el = document.createElement("div"); el.className = "plb"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "교육 사진 크게 보기");
    var draw = function () {
      el.innerHTML = '<img src="' + esc(photos[i].url) + '" alt="교육 사진 ' + (i + 1) + '">'
        + '<div class="plb-cap"><span>' + (i + 1) + ' / ' + n + '</span><a href="' + esc(photos[i].url) + '" target="_blank" rel="noopener">원본 열기</a></div>'
        + (n > 1 ? '<button type="button" class="plb-nav plb-prev" aria-label="이전 사진">‹</button><button type="button" class="plb-nav plb-next" aria-label="다음 사진">›</button>' : "")
        + '<button type="button" class="plb-x" aria-label="닫기">×</button>';
      el.querySelector(".plb-x").onclick = close;
      var pv = el.querySelector(".plb-prev"), nx = el.querySelector(".plb-next");
      if (pv) pv.onclick = function (e) { e.stopPropagation(); go(-1); };
      if (nx) nx.onclick = function (e) { e.stopPropagation(); go(1); };
      el.querySelector("img").onclick = function (e) { e.stopPropagation(); };
      el.querySelector(".plb-cap").onclick = function (e) { e.stopPropagation(); };
    };
    var go = function (d) { i = (i + d + n) % n; draw(); };
    var key = function (e) { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); };
    function close() { document.removeEventListener("keydown", key); el.remove(); document.body.style.overflow = ""; }
    var sx = null;
    el.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; }, { passive: true });
    el.addEventListener("touchend", function (e) { if (sx == null) return; var dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 50 && n > 1) go(dx < 0 ? 1 : -1); });
    el.onclick = close;
    document.addEventListener("keydown", key);
    document.body.appendChild(el); document.body.style.overflow = "hidden"; draw();
    el.querySelector(".plb-x").focus();
  }

  function renderPhotoGrid(sessionId) {
    var grid = document.getElementById("photoGrid");
    if (!grid) return;
    Store.listPhotos(sessionId).then(function (photos) {
      if (!photos.length) { grid.innerHTML = '<span class="hint">아직 업로드된 사진이 없습니다.</span>'; return; }
      grid.innerHTML = photos.map(function (p, i) {
        return '<div class="ph-th">'
          + '<button type="button" class="ph-th__img" data-zoom="' + i + '" aria-label="교육 사진 ' + (i + 1) + ' 크게 보기"><img src="' + esc(p.url) + '" alt="교육 사진 ' + (i + 1) + '" loading="lazy" decoding="async" /></button>'
          + '<button class="icon-btn" data-del-photo="' + esc(p.id) + '" aria-label="사진 삭제" style="position:absolute;top:4px;right:4px;background:var(--panel)">×</button>'
          + '</div>';
      }).join("");
      grid.querySelectorAll("[data-zoom]").forEach(function (b) { b.addEventListener("click", function () { photoLightbox(photos, +b.dataset.zoom); }); });
      grid.querySelectorAll("[data-del-photo]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!confirm("이 사진을 삭제할까요?")) return;
          Store.deletePhoto(btn.dataset.delPhoto).then(function () { renderPhotoGrid(sessionId); });
        });
      });
    });
  }

  /* 상세 화면: 명단이 크루 목록 기준(교육일)과 다르면 알려 주고 한 번에 맞추기 */
  function renderAutoRosterCheck(s, roster) {
    var box = document.getElementById("autoRosterCheck");
    var auto = s.meta && s.meta.autoRoster;
    if (!box || !AUTO_PARTS[auto]) return;
    fetchCrewFor(s.date).then(function (list) {
      if (!list || !document.body.contains(box)) return;     // 날짜 기준을 못 받으면 조용히 넘어감
      var parts = AUTO_PARTS[auto];
      var diff = rosterDiff(roster, list.filter(function (c) { return parts.indexOf(c.group) > -1; }));
      var short = function (n) { return esc(String(n).split("(")[0]); };
      if (!diff.missing.length && !diff.extra.length) {
        box.innerHTML = '<p class="auto-check auto-check--ok">✓ 크루 목록 기준(' + esc(s.date) + ' · ' + AUTO_LABEL[auto] + ')과 명단이 같아요</p>';
        return;
      }
      box.innerHTML = '<div class="auto-check auto-check--warn">'
        + '<div class="auto-check__body"><b>크루 목록 기준(' + esc(s.date) + ' · ' + AUTO_LABEL[auto] + ')과 명단이 달라요</b>'
        + (diff.missing.length ? '<div>빠진 크루 ' + diff.missing.length + '명: ' + diff.missing.map(function (c) { return short(c.name); }).join(", ") + '</div>' : "")
        + (diff.extra.length ? '<div>대상 아닌 크루 ' + diff.extra.length + '명: ' + diff.extra.map(function (r) { return short(r.name) + (r.signature ? "(서명 있음)" : ""); }).join(", ") + '</div>' : "")
        + '</div>'
        + (s.locked ? '<span class="hint">마감된 세션이에요</span>' : '<button class="btn btn--sm btn--primary" id="autoFixBtn">기준대로 맞추기</button>')
        + '</div>';
      var fix = document.getElementById("autoFixBtn");
      if (fix) fix.addEventListener("click", function () {
        var signedExtra = diff.extra.filter(function (r) { return !!r.signature; });
        var msg = "크루 목록 기준대로 명단을 맞출까요?"
          + (diff.missing.length ? "\n· 추가 " + diff.missing.length + "명" : "")
          + (diff.extra.length ? "\n· 삭제 " + diff.extra.length + "명" : "");
        if (!confirm(msg)) return;
        if (signedExtra.length && !confirm("삭제할 크루 중 " + signedExtra.map(function (r) { return String(r.name).split("(")[0]; }).join(", ") + " 은(는) 서명이 있어요.\n서명 기록도 함께 지워지고 되돌릴 수 없어요. 계속할까요?")) return;
        fix.disabled = true; fix.textContent = "맞추는 중…";
        applyRosterTarget(s.id, list.filter(function (c) { return parts.indexOf(c.group) > -1; }), true).then(function (r) {
          toast("명단을 맞췄어요 · 추가 " + r.added + "명 · 삭제 " + r.removed + "명");
          renderDetail(s.id);
        }).catch(function (e) { console.warn(e); fix.disabled = false; fix.textContent = "기준대로 맞추기"; toast("맞추지 못했어요. 다시 시도해 주세요"); });
      });
    });
  }

  function rosterRow(locked, r, displayNo, cCols) {
    var sig = r.signature
      ? '<img class="sig-thumb" src="' + r.signature + '" alt="서명" />'
      : (Consent.isRefused(r) ? '<span class="sig-refused">미동의</span>' : '<span class="sig-empty">미서명</span>');
    var x = r.extra || {};
    return '<tr>'
      + '<td class="seq-cell mono">' + esc(displayNo) + '</td>'
      + '<td>' + esc(r.dept) + '</td>'
      + '<td><b>' + esc(window.RealName ? RealName.display(r.name) : r.name) + '</b></td>'
      + '<td>' + sig + '</td>'
      + (cCols || []).map(function (c) {
          var v = x[c.key] || "";
          return '<td><button type="button" class="cs-mark' + (v ? "" : " is-empty") + '" data-mark="' + esc(c.key) + '" data-row="' + esc(r.id) + '" title="눌러서 O → X → - → 비움"' + (locked ? " disabled" : "") + '>' + esc(v || "·") + '</button></td>';
        }).join("")
      + '<td class="mono" style="color:var(--ink-3);font-size:12px">' + fmtDateTime(r.signedAt) + '</td>'
      + (locked ? "" : '<td><div class="row-actions">'
          + '<button class="icon-btn" data-edit-roster="' + esc(r.id) + '" title="수정">✎</button>'
          + '<button class="icon-btn" data-del-roster="' + esc(r.id) + '" title="삭제">×</button>'
          + '</div></td>')
      + '</tr>';
  }

  /* ---------------- 세션 생성/수정 모달 ---------------- */
  function openSessionModal(existing) {
    var editing = !!(existing && existing.id);
    var curAuto = editing ? ((existing.meta && existing.meta.autoRoster) || "none") : "all";
    var wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = '<div class="modal__backdrop" data-close></div>'
      + '<div class="modal__card" role="dialog" aria-modal="true">'
      + '<div class="modal__head"><h3>' + (editing ? "교육 세션 수정" : "새 교육 세션") + '</h3><button class="modal__x" data-close>×</button></div>'
      + '<form>'
      + '<label class="fld"><span>교육일자 <em>*</em></span><input type="date" name="date" required value="' + (existing ? esc(existing.date) : "") + '"></label>'
      + '<label class="fld"><span>교육구분 <em>*</em></span><input type="text" name="category" list="categoryOptions" required autocomplete="off" placeholder="목록에서 선택하거나 새로 입력하세요" value="' + (existing ? esc(existing.category) : "정기 교육") + '">'
      + '<datalist id="categoryOptions">' + CATEGORIES.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + '</datalist>'
      + '</label>'
      + '<label class="fld"><span>세션 제목 <em>(선택)</em></span><input type="text" name="title" maxlength="60" placeholder="예) 7월 정기 안전교육" value="' + (existing ? esc(existing.title) : "") + '"></label>'
      + '<label class="fld"><span>교육자 <em>' + (editing ? "(선택)" : "*") + '</em></span><input type="text" name="educator" maxlength="40" autocomplete="off"' + (editing ? "" : " required") + ' placeholder="교육하신 분 이름 (예: 제이미)" value="' + esc((existing && existing.meta && existing.meta.educator) || "") + '"></label>'
      + '<label class="fld"><span>명단 자동 세팅</span><select name="autoRoster">'
        + ["all", "garden", "snack", "support", "none"].map(function (k) { return '<option value="' + k + '"' + (k === curAuto ? " selected" : "") + '>' + AUTO_LABEL[k] + (k === "none" ? " (자동으로 채우지 않음)" : "") + '</option>'; }).join("")
      + '</select></label>'
      + '<p class="hint" style="margin:-4px 0 0">크루 목록 기준으로 교육일에 맞는 크루만 채워요 — 그 달 말일까지 입사한 크루 · 교육일 전에 퇴사했거나 교육일에 휴직 중인 크루는 빠져요.</p>'
      + '<div class="modal__foot"><div class="modal__spacer"></div><button type="button" class="btn" data-close>취소</button><button type="submit" class="btn btn--primary">저장</button></div>'
      + '</form></div>';
    document.body.appendChild(wrap);
    wrap.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", function () { wrap.remove(); }); });

    Store.listSessions().then(function (sessions) {
      var datalist = wrap.querySelector("#categoryOptions");
      var known = {};
      CATEGORIES.forEach(function (c) { known[c] = true; });
      sessions.forEach(function (s) {
        if (s.category && !known[s.category]) { known[s.category] = true; datalist.insertAdjacentHTML("beforeend", '<option value="' + esc(s.category) + '">'); }
      });
    });

    wrap.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      var obj = { date: f.date.value, category: f.category.value.trim(), title: f.title.value.trim() };
      var auto = f.autoRoster.value;
      if (editing) obj.id = existing.id;
      var submitBtn = f.querySelector('[type="submit"]'); submitBtn.disabled = true; submitBtn.textContent = "저장 중…";
      Store.saveSession(obj).then(function (res) {
        var sid = editing ? existing.id : res.id;
        var educator = f.educator.value.trim();
        var curEdu = (editing && existing.meta && existing.meta.educator) || "";
        var metaP = (editing && auto === curAuto && educator === curEdu) ? Promise.resolve() : Store.patchSessionMeta(sid, { autoRoster: auto, educator: educator }).catch(function (e) { console.warn(e); });
        // 새 세션: 교육일 기준 대상 크루로 명단을 바로 채운다 (수정은 상세 화면의 점검 안내에서 맞춤)
        var fillP = (!editing && AUTO_PARTS[auto]) ? (submitBtn.textContent = "명단 채우는 중…", targetCrews(obj.date, auto).then(function (t) {
          if (!t || !t.list.length) return "";
          return applyRosterTarget(sid, t.list, false).then(function (r) {
            return " · 명단 " + r.added + "명 자동 등록" + (t.exact ? "" : " (OPS 날짜 기준 확인이 안 돼 현재 재직 크루로 채웠어요)");
          });
        }).catch(function (e) { console.warn(e); return " · 명단 자동 등록 실패 — + 명단 등록으로 넣어 주세요"; })) : Promise.resolve("");
        return Promise.all([metaP, fillP]).then(function (arr) {
          wrap.remove();
          toast((editing ? "세션을 수정했습니다" : "새 세션을 만들었습니다") + (arr[1] || ""));
          location.hash = SIGN + "/" + encodeURIComponent(sid);
          if (editing) route();
        });
      }).catch(function (e) { console.warn(e); submitBtn.disabled = false; submitBtn.textContent = "저장"; toast("저장하지 못했어요. 다시 시도해 주세요"); });
    });
  }

  /* ---------------- 명단 일괄 등록 모달 ---------------- */
  function openRosterModal(sessionId, existingRoster, session) {
    var existingNames = {};
    (existingRoster || []).forEach(function (r) { existingNames[r.name] = true; });

    var wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = '<div class="modal__backdrop" data-close></div>'
      + '<div class="modal__card modal__card--wide" role="dialog" aria-modal="true">'
      + '<div class="modal__head"><h3>명단 등록</h3><button class="modal__x" data-close>×</button></div>'
      + '<div class="roster-src-tabs">'
        + '<button type="button" class="roster-src-tab is-on" data-src="org">크루 목록에서 선택</button>'
        + '<button type="button" class="roster-src-tab" data-src="paste">직접 붙여넣기</button>'
      + '</div>'
      + '<div id="rosterSrcOrg"></div>'
      + '<form id="rosterPasteForm" hidden style="padding:16px 20px 0">'
        + '<label class="fld"><span>부서, 성명을 한 줄에 한 명씩 붙여넣으세요</span>'
        + '<textarea name="paste" class="roster-paste" placeholder="스낵, 정배라&#10;가든, 한카렌&#10;스낵, 오미라" required></textarea></label>'
        + '<p class="hint">쉼표(,) 또는 탭(엑셀에서 복사)으로 부서와 이름을 구분합니다. 부서 없이 이름만 입력해도 됩니다.</p>'
        + '<div class="modal__foot"><div class="modal__spacer"></div><button type="button" class="btn" data-close>취소</button><button type="submit" class="btn btn--primary">등록</button></div>'
      + '</form>'
      + '</div>';
    document.body.appendChild(wrap);
    wrap.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", function () { wrap.remove(); }); });

    var orgBox = wrap.querySelector("#rosterSrcOrg");
    var pasteForm = wrap.querySelector("#rosterPasteForm");

    wrap.querySelectorAll(".roster-src-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        wrap.querySelectorAll(".roster-src-tab").forEach(function (t) { t.classList.toggle("is-on", t === tab); });
        var isOrg = tab.dataset.src === "org";
        orgBox.hidden = !isOrg;
        pasteForm.hidden = isOrg;
      });
    });

    pasteForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var lines = e.target.paste.value.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      var rows = lines.map(function (line) {
        var parts = line.indexOf("\t") > -1 ? line.split("\t") : line.split(",");
        parts = parts.map(function (p) { return p.trim(); });
        if (parts.length >= 2) return { dept: parts[0], name: parts[1] };
        return { dept: "", name: parts[0] };
      }).filter(function (r) { return r.name; });
      if (!rows.length) return;
      Store.bulkAddRoster(sessionId, rows).then(function (res) {
        wrap.remove();
        toast(rosterAddMsg_(res, rows.length));
        renderDetail(sessionId);
      });
    });

    orgBox.innerHTML = '<div class="org-empty">크루 목록을 불러오는 중…</div>';
    var auto = session && session.meta && session.meta.autoRoster;
    var dateP = session && session.date ? fetchCrewFor(session.date) : Promise.resolve(null);
    dateP.then(function (byDate) {
      if (byDate) {
        var parts = AUTO_PARTS[auto];
        return { crew: parts ? byDate.filter(function (c) { return parts.indexOf(c.group) > -1; }) : byDate,
          note: '교육일 ' + session.date + ' 기준 대상 크루' + (parts ? ' (' + AUTO_LABEL[auto] + ')' : '') + '만 보여요 — 입사 전 · 퇴사 · 휴직 중인 크루는 빠져 있어요.' };
      }
      return fetchCrewList().then(function (crew) { return { crew: crew, note: "" }; });
    }).then(function (res) {
      var crew = res.crew;
      if (res.note) orgBox.dataset.note = res.note;
      if (!crew.length) {
        orgBox.innerHTML = '<div class="org-empty">SNACK&amp;GARDEN OPS에서 크루 목록을 불러오지 못했습니다.<br>네트워크 상태를 확인하거나 "직접 붙여넣기"를 이용해주세요.</div>';
        return;
      }
      renderOrgPicker(orgBox, crew, existingNames, sessionId, wrap);
    });
  }

  function renderOrgPicker(orgBox, crew, existingNames, sessionId, wrap) {
    var query = "";

    function groups(list) {
      var order = [], map = {};
      list.forEach(function (c) {
        var g = c.group || "미지정";
        if (!map[g]) { map[g] = []; order.push(g); }
        map[g].push(c);
      });
      return order.map(function (g) { return { name: g, members: map[g] }; });
    }

    function render() {
      var q = query.trim().toLowerCase();
      var filtered = q ? crew.filter(function (c) { return c.name.toLowerCase().indexOf(q) > -1; }) : crew;
      var gs = groups(filtered);

      orgBox.innerHTML = (orgBox.dataset.note ? '<p class="hint" style="margin:12px 20px 0">' + esc(orgBox.dataset.note) + '</p>' : "")
        + '<div class="org-search"><input type="search" id="orgSearch" placeholder="이름 검색" value="' + esc(query) + '"></div>'
        + '<div class="org-toolbar"><span id="orgSelCount">0명 선택</span><button type="button" id="orgSelectAll">보이는 전체 선택</button></div>'
        + '<div class="org-list">'
        + (gs.length ? gs.map(function (g) {
            return '<div class="org-group"><div class="org-group__head"><span class="dot"></span>' + esc(g.name) + ' · ' + g.members.length + '명</div>'
              + g.members.map(function (c) {
                  var added = !!existingNames[c.name];
                  return '<label class="org-row' + (added ? " is-added" : "") + '">'
                    + '<input type="checkbox" value="' + esc(c.name) + '" data-group="' + esc(c.group) + '"' + (added ? " disabled" : "") + '>'
                    + '<span class="org-row__name">' + esc(c.name) + '</span>'
                    + '<span class="org-row__role">' + (added ? "이미 등록됨" : esc(c.role || "")) + '</span>'
                    + '</label>';
                }).join("")
              + '</div>';
          }).join("") : '<div class="org-empty">검색 결과가 없습니다.</div>')
        + '</div>'
        + '<div class="modal__foot"><div class="modal__spacer"></div><button type="button" class="btn" data-close>취소</button><button type="button" class="btn btn--primary" id="orgSubmit" disabled>선택 등록</button></div>';

      var searchInput = orgBox.querySelector("#orgSearch");
      searchInput.addEventListener("input", function () { query = searchInput.value; render(); searchInput.focus(); if (searchInput.value) searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length); });

      var boxes = Array.prototype.slice.call(orgBox.querySelectorAll('input[type="checkbox"]:not([disabled])'));
      var submitBtn = orgBox.querySelector("#orgSubmit");
      var countEl = orgBox.querySelector("#orgSelCount");
      function syncCount() {
        var n = boxes.filter(function (b) { return b.checked; }).length;
        countEl.textContent = n + "명 선택";
        submitBtn.disabled = !n;
      }
      boxes.forEach(function (b) { b.addEventListener("change", syncCount); });
      orgBox.querySelector("#orgSelectAll").addEventListener("click", function () {
        var allOn = boxes.length && boxes.every(function (b) { return b.checked; });
        boxes.forEach(function (b) { b.checked = !allOn; });
        syncCount();
      });
      orgBox.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", function () { wrap.remove(); }); });
      submitBtn.addEventListener("click", function () {
        var rows = boxes.filter(function (b) { return b.checked; }).map(function (b) { return { dept: b.dataset.group, name: b.value }; });
        if (!rows.length) return;
        Store.bulkAddRoster(sessionId, rows).then(function (res) {
          wrap.remove();
          toast(rosterAddMsg_(res, rows.length));
          renderDetail(sessionId);
        });
      });
    }

    render();
  }

  /* ---------------- PDF 출력: 서명(교육) 고르기 + 교육 사진 포함 → print.html 리포트 ---------------- */
  function openPdfExportModal() {
    var wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = '<div class="modal__backdrop" data-close></div>'
      + '<div class="modal__card modal__card--wide" role="dialog" aria-modal="true">'
      + '<div class="modal__head"><h3>PDF 출력</h3><button class="modal__x" data-close>×</button></div>'
      + '<div class="pdfx">'
        + '<div class="pdfx__bar"><div class="pdfx__chips" id="pdfxChips"></div><span class="pdfx__count" id="pdfxCount">0개 선택</span></div>'
        + '<div class="pdfx__tools"><button type="button" class="link-btn" id="pdfxAll">보이는 것 모두 선택</button><button type="button" class="link-btn" id="pdfxNone">선택 해제</button></div>'
        + '<div class="pdfx__list" id="pdfxList"><div class="org-empty">불러오는 중…</div></div>'
        + '<label class="pdfx__opt"><input type="checkbox" id="pdfxPhotos" checked><span><b>교육 사진 포함</b><small>교육마다 등록된 사진을 리포트에 함께 넣어요</small></span></label>'
      + '</div>'
      + '<div class="modal__foot"><div class="modal__spacer"></div><button type="button" class="btn" data-close>취소</button><button type="button" class="btn btn--primary" id="pdfxGo" disabled>PDF 만들기</button></div>'
      + '</div>';
    document.body.appendChild(wrap);
    wrap.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", function () { wrap.remove(); }); });

    var FILTERS = [
      { k: "safety", label: "월간 안전교육", fn: function (s) { return /월간\s*안전/.test(s.title || ""); } },
      { k: "all", label: "전체", fn: function () { return true; } }
    ];
    var years = [], cur = { f: "safety", y: "" }, sessions = [], picked = {}, photoN = {};
    var listEl = wrap.querySelector("#pdfxList"), chipsEl = wrap.querySelector("#pdfxChips");
    var countEl = wrap.querySelector("#pdfxCount"), goBtn = wrap.querySelector("#pdfxGo");

    function visible() {
      var f = FILTERS.filter(function (x) { return x.k === cur.f; })[0];
      return sessions.filter(function (s) { return f.fn(s) && (!cur.y || String(s.date || "").slice(0, 4) === cur.y); });
    }
    function sync() {
      var n = Object.keys(picked).filter(function (k) { return picked[k]; }).length;
      countEl.textContent = n + "개 선택";
      goBtn.disabled = !n;
      goBtn.textContent = n ? "PDF 만들기 · " + n + "개" : "PDF 만들기";
    }
    function paint() {
      chipsEl.innerHTML = years.map(function (y) { return '<button type="button" class="pdfx__chip' + (cur.y === y ? " is-on" : "") + '" data-y="' + y + '">' + y + '년</button>'; }).join("")
        + FILTERS.map(function (f) { return '<button type="button" class="pdfx__chip' + (cur.f === f.k ? " is-on" : "") + '" data-f="' + f.k + '">' + f.label + '</button>'; }).join("");
      var list = visible();
      listEl.innerHTML = list.length ? list.map(function (s) {
        var full = s.total && s.signed === s.total;
        return '<label class="pdfx__row"><input type="checkbox" value="' + esc(s.id) + '"' + (picked[s.id] ? " checked" : "") + '>'
          + '<span class="pdfx__t"><b>' + esc(s.title || s.category || "제목 없음") + '</b><small>' + esc(s.date || "") + ' · ' + esc(s.category || "") + (photoN[s.id] != null ? ' · 사진 ' + photoN[s.id] + '장' : "") + '</small></span>'
          + '<span class="pdfx__pill' + (full ? " is-full" : "") + '">서명 ' + (s.signed || 0) + '/' + (s.total || 0) + '</span></label>';
      }).join("") : '<div class="org-empty">해당하는 교육이 없어요.</div>';
      sync();
    }
    chipsEl.addEventListener("click", function (e) {
      var b = e.target.closest(".pdfx__chip"); if (!b) return;
      if (b.dataset.y) cur.y = cur.y === b.dataset.y ? "" : b.dataset.y;
      if (b.dataset.f) cur.f = b.dataset.f;
      paint();
    });
    listEl.addEventListener("change", function (e) { if (e.target.type === "checkbox") { picked[e.target.value] = e.target.checked; sync(); } });
    wrap.querySelector("#pdfxAll").addEventListener("click", function () { visible().forEach(function (s) { picked[s.id] = true; }); paint(); });
    wrap.querySelector("#pdfxNone").addEventListener("click", function () { picked = {}; paint(); });
    goBtn.addEventListener("click", function () {
      var ids = sessions.filter(function (s) { return picked[s.id]; }).map(function (s) { return s.id; });
      if (!ids.length) return;
      var url = "print.html?ids=" + ids.map(encodeURIComponent).join(",") + "&photos=" + (wrap.querySelector("#pdfxPhotos").checked ? "1" : "0");
      window.open(url, "_blank");
      wrap.remove();
    });

    Promise.all([Store.listSessions(), Store.photoCounts ? Store.photoCounts().catch(function () { return {}; }) : Promise.resolve({})]).then(function (arr) {
      sessions = (arr[0] || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
      photoN = arr[1] || {};
      sessions.forEach(function (s) { var y = String(s.date || "").slice(0, 4); if (y && years.indexOf(y) < 0) years.push(y); });
      cur.y = years[0] || "";
      if (!visible().length) cur.f = "all";
      paint();
    }).catch(function () { listEl.innerHTML = '<div class="org-empty">교육 목록을 불러오지 못했어요.</div>'; });
  }

  function openRosterEditModal(r) {
    var wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = '<div class="modal__backdrop" data-close></div>'
      + '<div class="modal__card" role="dialog" aria-modal="true">'
      + '<div class="modal__head"><h3>명단 수정</h3><button class="modal__x" data-close>×</button></div>'
      + '<form>'
      + '<div class="fld-row">'
      + '<label class="fld"><span>부서</span><input type="text" name="dept" value="' + esc(r.dept) + '"></label>'
      + '<label class="fld"><span>성명 <em>*</em></span><input type="text" name="name" required value="' + esc(r.name) + '"></label>'
      + '</div>'
      + (r.signature ? '<p class="hint">이미 서명이 등록되어 있습니다. 정보만 수정되고 서명은 유지됩니다.</p>' : "")
      + '<div class="modal__foot"><div class="modal__spacer"></div><button type="button" class="btn" data-close>취소</button><button type="submit" class="btn btn--primary">저장</button></div>'
      + '</form></div>';
    document.body.appendChild(wrap);
    wrap.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", function () { wrap.remove(); }); });
    wrap.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      Store.updateRoster({ id: r.id, dept: f.dept.value.trim(), name: f.name.value.trim() }).then(function () {
        wrap.remove();
        toast("수정했습니다");
        route();
      });
    });
  }

  EduAuth.init();

  /* ---------------- 외부(SNACK&GARDEN OPS)에서 넘어온 교육 정보 자동 채움 ----------------
     ?date=&category=&title= 쿼리로 들어오면 "새 교육 세션" 모달을 그 값으로 미리 채워서 연다.
     PIN 잠금이 아직 안 풀렸을 수 있어 잠금 해제될 때까지 잠깐 기다린다. */
  (function () {
    var qs = new URLSearchParams(location.search);
    var prefill = { date: qs.get("date") || "", category: qs.get("category") || "", title: qs.get("title") || "" };
    if (!prefill.date && !prefill.category && !prefill.title) return;

    history.replaceState(null, "", location.pathname + location.hash);

    var tries = 0;
    (function waitAuth() {
      if (document.documentElement.getAttribute("data-authed") !== "1") {
        if (tries++ > 200) return; // 60초 넘게 잠금 화면에 머물면 포기
        setTimeout(waitAuth, 300);
        return;
      }
      openSessionModal(prefill);
    })();
  })();
})();
