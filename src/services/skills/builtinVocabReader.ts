// 英语文章精读 HTML 的 KY 词库标注模板（由 html-design-craft 懒加载参考文件引入）。

export const VOCAB_READER_REFERENCE = `# 英语文章精读 HTML 词库标注手册（references/vocab-reader.md）

## 1. 使用边界与数据来源
用户要求把英文文章做成**带 KY 词库标注的精读 HTML / 考研重点词高亮页**时使用本手册。

1. 生成前必须调用 \`match_ky_vocab({ text, mode: 'smart', maxWords: 0, includeRelations: true })\`（0 表示不截断；如仅需前 120 词可用默认 120），只使用返回结果里的 \`stats\`、\`matches\`、\`dictSyncedAt\`、\`dictVersion\`、\`isV2Dict\` 与 \`warning\`。
2. 若 \`available: false\`，按 \`reason\` 提示用户先在 KY 点击同步词库（或让 KY 与 VC 同时在线一次），不要自行编造命中词或标注。
3. 原文必须逐字保留，不得改写、删句或在正文里手写 \`<mark>\` / \`data-tier\`；标注全部交给页面内置的高亮器完成。

## 2. 页面骨架约定
- 正文容器：\`<article class="ky-article" data-filter="smart">\`，内容用干净的 \`<p>\` 段落。
- 顶部筛选胶囊（零 DOM 重排，只切 \`article.dataset.filter\`）：
  - \`全部重点\` → \`smart\`（隐藏 mastered）
  - \`错词与待复习\` → \`weak\`（wrong + fav + due）
  - \`收藏\` → \`fav\`
  - \`纯阅读\` → \`off\`
- 词典数据注入：把 \`match_ky_vocab\` 返回的 \`matches\` 数组（或完整结果 JSON）序列化进 \`<script type="application/json" id="ky-vocab-data">\`。写入前把 JSON 里的 < 替换为 \\u003c（可用 \`.replace(/</g, String.fromCharCode(92) + 'u003c')\`），避免提前闭合 script。
- 文末放 \`<section id="ky-vocab-summary" aria-label="本文 KY 考研词汇总览"></section>\`，脚本会自动按 wrong → fav → due → learning → new → mastered 生成汇总表。
- 所有词典内容与用户数据只用 \`textContent\` / \`createElement\` 写入，禁止用 \`innerHTML\` 拼接。

## 3. 视觉分层（克制、拒绝荧光笔）
- wrong：暖珊瑚红下划线 + 极浅红底 \`rgba(220, 76, 62, 0.08)\`
- fav：琥珀金下划线 + 极浅暖金底 \`rgba(217, 155, 38, 0.10)\`
- due / learning：低饱和靛蓝/鼠尾草绿细下划线
- new：柔和虚线下划线
- mastered：极淡显示，仅在 \`all\` 数据里出现
- \`[data-first="false"]\`（后文复现）：自动弱化为极浅虚线，悬停恢复；所有控件支持 \`:focus-visible\`，热区 >= 44px，窄屏零横向溢出。

## 4. 可直接套用的单文件模板
把下面模板复制进完整 HTML，替换文章标题、正文段落与 \`#ky-vocab-data\` 的 JSON 即可；脚本无任何外部依赖。

    <!doctype html>
    <html lang="zh-CN">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>英语精读 · KY 词库标注</title>
      <style>
        :root {
          --bg: #f4f0e7; --surface: #fffdf8; --surface-2: #ebe4d6;
          --ink: #26221c; --ink-soft: #4d463b; --muted: #6b6254;
          --line: rgba(110, 88, 62, 0.16); --accent: #a8503f; --on-accent: #fffdf8;
          --danger: #c2483b; --warn: #a87412;
        }
        * { box-sizing: border-box; }
        body { margin: 0; background: var(--bg); color: var(--ink); font-family: "Noto Serif", Georgia, "Songti SC", serif; line-height: 1.8; }
        .wrap { max-width: 840px; margin: 0 auto; padding: 28px 16px 64px; }
        .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 16px 0 22px; }
        .pill { min-height: 44px; padding: 8px 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-soft); font: inherit; font-size: 13px; cursor: pointer; }
        .pill.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
        .pill:focus-visible, .ky-w:focus-visible, .card-close:focus-visible, .card-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .ky-article { padding: 28px 26px; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); }
        .ky-article h1 { margin: 0 0 8px; font-size: clamp(26px, 4vw, 38px); line-height: 1.25; }
        .ky-article p { margin: 0 0 18px; font-size: 17px; line-height: 1.95; }
        .ky-w { background: transparent; color: inherit; border-radius: 3px; padding: 0 1px; cursor: pointer; text-decoration-line: underline; text-decoration-skip-ink: auto; text-underline-offset: 3px; transition: background-color .16s ease, text-decoration-color .16s ease; }
        .ky-w[data-tier="wrong"] { text-decoration-color: var(--danger); text-decoration-thickness: 1.8px; background: rgba(220, 76, 62, 0.08); }
        .ky-w[data-tier="fav"] { text-decoration-color: var(--warn); text-decoration-thickness: 1.6px; background: rgba(217, 155, 38, 0.10); }
        .ky-w[data-tier="due"], .ky-w[data-tier="learning"] { text-decoration-color: color-mix(in srgb, #3f6b8a 72%, transparent); text-decoration-thickness: 1.5px; }
        .ky-w[data-tier="new"] { text-decoration-style: dotted; text-decoration-color: color-mix(in srgb, var(--ink) 42%, transparent); text-decoration-thickness: 1.3px; }
        .ky-w[data-tier="mastered"] { opacity: .58; text-decoration-style: dotted; }
        .ky-w[data-related="true"]:not([data-tier="wrong"]):not([data-tier="fav"]):not([data-tier="due"]) { text-decoration-style: dotted; text-decoration-color: var(--warn); text-decoration-thickness: 1.2px; }
        .card-banner { margin: 8px 0; padding: 7px 10px; border-radius: 8px; font-size: 12.5px; background: color-mix(in srgb, var(--warn) 12%, transparent); }
        .card-alts { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; font-size: 12px; }
        .card-alt { padding: 3px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface-2); color: var(--ink-soft); cursor: pointer; }
        .ky-w[data-first="false"]:not(:hover) { background: transparent; text-decoration-style: dotted; text-decoration-color: color-mix(in srgb, currentColor 24%, transparent); }
        .ky-article[data-filter="off"] .ky-w,
        .ky-article[data-filter="smart"] .ky-w[data-tier="mastered"],
        .ky-article[data-filter="weak"] .ky-w:not([data-tier="wrong"]):not([data-tier="fav"]):not([data-tier="due"]):not([data-related="true"]),
        .ky-article[data-filter="fav"] .ky-w:not([data-tier="fav"]) { background: transparent; text-decoration: none; cursor: inherit; pointer-events: none; }
        #ky-vocab-summary { margin-top: 24px; }
        .summary-table { width: 100%; border-collapse: collapse; font-family: system-ui, sans-serif; font-size: 13px; }
        .summary-table th, .summary-table td { padding: 8px 10px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
        .summary-table th { color: var(--muted); font-weight: 600; }
        .summary-table tr[data-tier="wrong"] td:first-child { color: var(--danger); }
        .summary-table tr[data-tier="fav"] td:first-child { color: var(--warn); }
        .vocab-card { position: fixed; z-index: 20; width: 340px; max-width: calc(100vw - 24px); max-height: 70vh; overflow: auto; padding: 14px; border: 1px solid var(--line); border-radius: 16px; background: var(--surface); color: var(--ink); box-shadow: 0 18px 44px rgba(40, 30, 18, .18); font-family: system-ui, sans-serif; }
        .vocab-card[hidden] { display: none; }
        .card-head { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
        .card-word { font-size: 20px; font-weight: 700; }
        .card-close { min-width: 36px; min-height: 36px; border: 0; background: transparent; color: var(--muted); font-size: 20px; cursor: pointer; }
        .card-badges { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
        .badge { padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px; font-size: 11px; color: var(--muted); }
        .card-cn { margin: 6px 0 10px; font-size: 14px; }
        .card-section { border-top: 1px solid var(--line); padding-top: 8px; margin-top: 8px; }
        .card-section h4 { margin: 0 0 6px; font-size: 12px; color: var(--muted); }
        .card-list { margin: 0; padding-left: 18px; font-size: 12.5px; line-height: 1.65; }
        .card-tip { margin: 6px 0 0; font-size: 12.5px; color: var(--muted); }
        .card-btn { min-height: 40px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-2); color: var(--ink); font: inherit; font-size: 12.5px; cursor: pointer; }
        .card-backdrop { position: fixed; inset: 0; z-index: 19; background: rgba(20, 16, 12, .35); }
        .card-backdrop[hidden] { display: none; }
        @media (max-width: 720px) {
          .ky-article { padding: 20px 16px; border-radius: 14px; }
          .vocab-card { left: 0; right: 0; bottom: 0; top: auto; width: auto; max-width: none; max-height: 74vh; border-radius: 18px 18px 0 0; padding-bottom: calc(16px + env(safe-area-inset-bottom)); }
        }
        @media (prefers-reduced-motion: reduce) { .ky-w { transition: none; } }
      </style>
    </head>
    <body>
      <main class="wrap">
        <div class="toolbar" role="group" aria-label="词库标注筛选">
          <button class="pill on" type="button" data-vocab-filter="smart" aria-pressed="true">全部重点</button>
          <button class="pill" type="button" data-vocab-filter="weak" aria-pressed="false">错词与待复习</button>
          <button class="pill" type="button" data-vocab-filter="fav" aria-pressed="false">收藏</button>
          <button class="pill" type="button" data-vocab-filter="off" aria-pressed="false">纯阅读</button>
        </div>
        <article class="ky-article" data-filter="smart">
          <h1>文章标题</h1>
          <p>在这里放入原文段落；不要手写任何 mark 标签。</p>
        </article>
        <section id="ky-vocab-summary" aria-label="本文 KY 考研词汇总览"></section>
      </main>
      <!-- 注入 match_ky_vocab 返回的 matches 数组（或完整结果 JSON） -->
      <script type="application/json" id="ky-vocab-data">[]</script>
      <div class="card-backdrop" id="vocab-backdrop" hidden></div>
      <aside class="vocab-card" id="vocab-card" role="dialog" aria-label="词库详情" hidden></aside>
      <script>
        (function () {
          var article = document.querySelector('.ky-article');
          var dataEl = document.getElementById('ky-vocab-data');
          if (!article || !dataEl) return;
          var raw = [];
          try { raw = JSON.parse(dataEl.textContent || '[]'); } catch (e) { return; }
          var matches = Array.isArray(raw) ? raw : (Array.isArray(raw.matches) ? raw.matches : []);
          if (!matches.length) return;
          var surfaceMap = {};
          var words = [];
          matches.forEach(function (m) {
            (m.surfaces || [m.lemma]).forEach(function (s) {
              var key = String(s).toLowerCase();
              if (!surfaceMap[key]) { surfaceMap[key] = m; words.push(String(s)); }
            });
          });
          words.sort(function (a, b) { return b.length - a.length; });
          var tierLabel = { wrong: '错词', fav: '收藏', due: '今日待复习', learning: '学习中', new: '未学考研词', mastered: '已掌握' };
          var escape = function (s) {
            var out = '';
            for (var i = 0; i < s.length; i++) {
              var ch = s.charAt(i);
              out += '\\\\^$.*+?()[]{}|'.indexOf(ch) >= 0 ? '\\\\' + ch : ch;
            }
            return out;
          };
          var regex = new RegExp('(' + words.map(escape).join('|') + ')', 'gi');
          var seen = {};
          var isLetter = function (ch) { return /[A-Za-z]/.test(ch); };
          var makeMark = function (surface, info) {
            var key = info.lemma.toLowerCase();
            var first = !seen[key];
            seen[key] = true;
            var mark = document.createElement('mark');
            mark.className = 'ky-w';
            mark.tabIndex = 0;
            mark.dataset.lemma = info.lemma;
            mark.dataset.tier = info.tier || 'new';
            mark.dataset.first = String(first);
            if (info.matchKind) mark.dataset.kind = info.matchKind;
            if (info.relatedTracked && info.relatedTracked.length) mark.dataset.related = 'true';
            if (info.altLemmas && info.altLemmas.length) mark.dataset.alt = info.altLemmas.join('|');
            mark.textContent = surface;
            return mark;
          };
          var markTextNode = function (node) {
            var parent = node.parentElement;
            if (!parent || parent.closest('script,style,code,pre,mark,a,button')) return;
            var text = node.nodeValue || '';
            regex.lastIndex = 0;
            var frag = document.createDocumentFragment();
            var last = 0;
            var m;
            while ((m = regex.exec(text))) {
              var surface = m[0];
              if (!surface) { regex.lastIndex++; continue; }
              var start = m.index;
              var end = start + surface.length;
              var before = start > 0 ? text.charAt(start - 1) : '';
              var after = end < text.length ? text.charAt(end) : '';
              if (isLetter(before) || isLetter(after)) continue;
              var lowerKey = surface.toLowerCase();
              var lowerOnly = !Object.prototype.hasOwnProperty.call(surfaceMap, surface) && surfaceMap[lowerKey];
              if (lowerOnly && /^[A-Z][a-z]+$/.test(surface)) {
                var beforeText = text.slice(0, start);
                var atSentenceStart = start === 0 || /[.!?。！？\\n]\\s*$/.test(beforeText);
                if (!atSentenceStart) continue;
              }
              var info = surfaceMap[surface] || surfaceMap[lowerKey];
              if (!info) continue;
              if (start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
              frag.appendChild(makeMark(surface, info));
              last = end;
            }
            if (last > 0) {
              if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
              node.parentNode.replaceChild(frag, node);
            }
          };
          var walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, null);
          var textNodes = [];
          while (walker.nextNode()) textNodes.push(walker.currentNode);
          textNodes.forEach(markTextNode);

          var card = document.getElementById('vocab-card');
          var backdrop = document.getElementById('vocab-backdrop');
          var make = function (tag, cls, text) {
            var n = document.createElement(tag);
            if (cls) n.className = cls;
            if (text != null) n.textContent = text;
            return n;
          };
          var closeCard = function () {
            if (card) card.hidden = true;
            if (backdrop) backdrop.hidden = true;
          };
          var openCard = function (mark) {
            var info = surfaceMap[(mark.textContent || '').toLowerCase()];
            if (info) openCardWithInfo(mark, info);
          };
          var openCardWithInfo = function (mark, info) {
            if (!info || !card) return;
            card.replaceChildren();
            var head = make('div', 'card-head');
            var word = make('div', 'card-word', mark.textContent + (mark.textContent.toLowerCase() === info.lemma.toLowerCase() ? '' : ' → ' + info.lemma) + (info.ipa ? ' ' + info.ipa : ''));
            var close = make('button', 'card-close', '×');
            close.type = 'button'; close.setAttribute('aria-label', '关闭词库详情');
            close.addEventListener('click', closeCard);
            head.appendChild(word); head.appendChild(close); card.appendChild(head);
            var badges = make('div', 'card-badges');
            var kindLabel = { exact: '词库原词', inflection: '词形变化', variant: '英美变体', derived: '派生词', phrase: '考研短语', relation: '辨析词', article: '本文精读词' };
            if (info.matchKind) badges.appendChild(make('span', 'badge', kindLabel[info.matchKind] || info.matchKind));
            if (info.isCore) badges.appendChild(make('span', 'badge', '核心'));
            if (info.isAcademic) badges.appendChild(make('span', 'badge', '学术'));
            if (info.cefr) badges.appendChild(make('span', 'badge', info.cefr));
            badges.appendChild(make('span', 'badge', '考频 ' + (info.freq || 0)));
            badges.appendChild(make('span', 'badge', tierLabel[info.tier] || info.tier || '未学考研词'));
            card.appendChild(badges);
            card.appendChild(make('p', 'card-cn', info.cn || ''));
            if (info.relatedTracked && info.relatedTracked.length) {
              var relatedText = info.relatedTracked.slice(0, 4).map(function (r) {
                return r.lemma + '（' + (r.kind === 'syn' ? '近义' : '形近') + '·' + (tierLabel[r.tier] || r.tier) + '）';
              }).join('、');
              card.appendChild(make('div', 'card-banner', '🔗 关联你的错词/收藏：' + relatedText));
            }
            if (info.altLemmas && info.altLemmas.length) {
              var alts = make('div', 'card-alts');
              alts.appendChild(make('span', null, '也可指：'));
              info.altLemmas.forEach(function (alt) {
                var altInfo = surfaceMap[String(alt).toLowerCase()] || {};
                var altBtn = make('button', 'card-alt', alt + (altInfo.cn ? '（' + altInfo.cn.slice(0, 16) + '）' : ''));
                altBtn.type = 'button';
                altBtn.addEventListener('click', function () {
                  var merged = Object.assign({}, info, altInfo, { lemma: alt, tier: altInfo.tier || info.tier, cn: altInfo.cn || info.cn });
                  openCardWithInfo(mark, merged);
                });
                alts.appendChild(altBtn);
              });
              card.appendChild(alts);
            }
            if (info.sim && info.sim.words && info.sim.words.length) {
              var sim = make('section', 'card-section');
              sim.appendChild(make('h4', null, '形近词对比'));
              var ul = make('ul', 'card-list');
              info.sim.words.forEach(function (w) {
                ul.appendChild(make('li', null, w.w + ' ' + (w.ipa || '') + ' ' + (w.pos || '') + ' ' + (w.cn || '')));
              });
              sim.appendChild(ul); sim.appendChild(make('p', 'card-tip', info.sim.tip || ''));
              card.appendChild(sim);
            }
            if (info.syn && info.syn.words && info.syn.words.length) {
              var syn = make('section', 'card-section');
              syn.appendChild(make('h4', null, '近义辨析'));
              var ul2 = make('ul', 'card-list');
              info.syn.words.forEach(function (w) {
                ul2.appendChild(make('li', null, w.w + ' ' + (w.pos || '') + ' ' + (w.cn || '')));
              });
              syn.appendChild(ul2); syn.appendChild(make('p', 'card-tip', info.syn.diff || ''));
              if (info.syn.ex) syn.appendChild(make('p', 'card-tip', info.syn.ex));
              card.appendChild(syn);
            }
            var copy = make('button', 'card-btn', '复制生词');
            copy.type = 'button';
            copy.addEventListener('click', function () {
              var text = info.lemma + (info.cn ? ' ' + info.cn : '');
              if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(function () { copy.textContent = '已复制 ✓'; }).catch(function () {});
              }
            });
            card.appendChild(copy);
            card.hidden = false;
            if (backdrop) backdrop.hidden = window.innerWidth > 720;
            var rect = mark.getBoundingClientRect();
            if (window.innerWidth > 720) {
              var left = Math.max(12, Math.min(window.innerWidth - 364, rect.left + rect.width / 2 - 170));
              var top = rect.bottom + 10 + 320 > window.innerHeight ? Math.max(12, rect.top - 330) : rect.bottom + 10;
              card.style.left = left + 'px'; card.style.top = top + 'px';
            } else {
              card.style.left = ''; card.style.top = '';
            }
          };
          article.addEventListener('click', function (event) {
            var mark = event.target && event.target.closest ? event.target.closest('mark.ky-w') : null;
            if (!mark) return;
            openCard(mark);
          });
          article.addEventListener('keydown', function (event) {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            var mark = event.target && event.target.closest ? event.target.closest('mark.ky-w') : null;
            if (!mark) return;
            event.preventDefault(); openCard(mark);
          });
          if (backdrop) backdrop.addEventListener('click', closeCard);
          document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeCard(); });

          var pills = Array.prototype.slice.call(document.querySelectorAll('[data-vocab-filter]'));
          var counts = { smart: 0, weak: 0, fav: 0, off: 0 };
          matches.forEach(function (m) {
            if (m.tier !== 'mastered') counts.smart++;
            if (m.tier === 'wrong' || m.tier === 'fav' || m.tier === 'due' || (m.relatedTracked && m.relatedTracked.length)) counts.weak++;
            if (m.tier === 'fav') counts.fav++;
          });
          var labels = { smart: '全部重点', weak: '错词与待复习', fav: '收藏', off: '纯阅读' };
          var applyFilter = function (mode) {
            article.dataset.filter = mode;
            pills.forEach(function (btn) {
              var on = btn.dataset.vocabFilter === mode;
              btn.classList.toggle('on', on);
              btn.setAttribute('aria-pressed', String(on));
            });
            closeCard();
          };
          pills.forEach(function (btn) {
            var mode = btn.dataset.vocabFilter;
            if (mode !== 'off') btn.textContent = labels[mode] + ' (' + counts[mode] + ')';
            btn.addEventListener('click', function () { applyFilter(mode); });
          });
          applyFilter(article.dataset.filter || 'smart');

          var summary = document.getElementById('ky-vocab-summary');
          if (summary) {
            var order = ['wrong', 'fav', 'due', 'learning', 'new', 'mastered'];
            summary.appendChild(make('h2', null, '本文 KY 考研词汇总览'));
            var table = make('table', 'summary-table');
            var thead = document.createElement('thead');
            var hr = document.createElement('tr');
            ['词汇', '原文词形', '考频', '状态', '释义'].forEach(function (h) { hr.appendChild(make('th', null, h)); });
            thead.appendChild(hr); table.appendChild(thead);
            var tbody = document.createElement('tbody');
            matches.slice().sort(function (a, b) { return order.indexOf(a.tier) - order.indexOf(b.tier) || (b.freq || 0) - (a.freq || 0); }).forEach(function (m) {
              var tr = document.createElement('tr');
              tr.dataset.tier = m.tier || 'new';
              [m.lemma, (m.surfaces || []).join(' / '), String(m.freq || 0), tierLabel[m.tier] || m.tier || '', m.cn || ''].forEach(function (v) {
                tr.appendChild(make('td', null, v));
              });
              tbody.appendChild(tr);
            });
            table.appendChild(tbody); summary.appendChild(table);
          }
        })();
      </script>
    </body>
    </html>

## 5. 交付前自检
1. 确认正文里没有手写 mark 标签，且 \`#ky-vocab-data\` 注入的是 \`match_ky_vocab\` 的真实返回数据。
2. 用 \`preview_workspace_html\` 打开页面，检查控制台无报错、筛选胶囊能切换显隐、点击标词能弹出释义与形近/近义辨析。
3. 窄屏检查无横向溢出，浮卡变为底部抽屉；纯阅读模式下正文干净可读。
`
