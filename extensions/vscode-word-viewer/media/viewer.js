"use strict";
(() => {
  // src/webview/main.ts
  (function() {
    const vscode = acquireVsCodeApi();
    const USE_WORD_PAGE_BREAKS = false;
    const ENABLE_TITLE_PAGE_HEURISTIC = true;
    const HIDE_PAGE_NUMBER_ON_FIRST_PAGE = true;
    const FALLBACK_PAGE_HEIGHT_PX = 1122;
    const PAGE_SAFETY_PX = 12;
    const MIN_ZOOM = 0.3;
    const MAX_ZOOM = 3;
    const TITLE_PAGE_END_RE = /^(?:Москва|Санкт-Петербург|Пенза|Самара|Казань|Саратов|Новосибирск|Томск|Екатеринбург|Уфа|Ростов|Краснодар|Волгоград|Воронеж|Пермь)[,\s]+\d{4}(?:\s*г\.?)?$/i;
    const HEADING_RE = /^(?:Листинг|Код программы|Текст программы|Введение|Заключение|Выводы?|Приложение|Содержание|Список|Глава|Listing|Introduction|Conclusion|Appendix|Chapter)(?:\s|$|:)/i;
    const fileBadge = document.getElementById("file-badge");
    const fileName = document.getElementById("file-name");
    const btnPrevPage = document.getElementById("btn-prev-page");
    const btnNextPage = document.getElementById("btn-next-page");
    const currentPageInput = document.getElementById("current-page-input");
    const totalPagesSpan = document.getElementById("total-pages-span");
    const btnZoomIn = document.getElementById("btn-zoom-in");
    const btnZoomOut = document.getElementById("btn-zoom-out");
    const btnFitWidth = document.getElementById("btn-fit-width");
    const zoomText = document.getElementById("zoom-text");
    const btnThemeToggle = document.getElementById("btn-theme-toggle");
    const btnOpenSystem = document.getElementById("btn-open-system");
    const btnSearch = document.getElementById("btn-search");
    const searchOverlay = document.getElementById("search-overlay");
    const searchInput = document.getElementById("search-input");
    const searchResultsCount = document.getElementById("search-results-count");
    const searchPrev = document.getElementById("search-prev");
    const searchNext = document.getElementById("search-next");
    const searchClose = document.getElementById("search-close");
    const viewport = document.getElementById("document-viewport");
    const scaler = document.getElementById("document-scaler");
    const content = document.getElementById("document-content");
    const savedState = vscode.getState() || {};
    let currentZoom = 1;
    let totalPages = 1;
    let currentPage = 1;
    let pageElements = [];
    let pageObserver = null;
    let searchMatches = [];
    let currentMatchIndex = -1;
    let searchTimer;
    let renderQueue = Promise.resolve();
    function saveState() {
      vscode.setState({
        zoom: currentZoom,
        dark: document.body.classList.contains("theme-dark-doc")
      });
    }
    const px = (value, fallback) => {
      const n = parseFloat(value);
      return Number.isFinite(n) ? n : fallback;
    };
    const toBytes = (data) => {
      if (data instanceof Uint8Array) {
        return data;
      }
      if (typeof data === "string") {
        const bin = atob(data);
        const len = bin.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
      }
      if (data && data.type === "Buffer" && Array.isArray(data.data)) {
        return new Uint8Array(data.data);
      }
      if (Array.isArray(data)) {
        return new Uint8Array(data);
      }
      if (data && typeof data === "object") {
        const values = Object.values(data);
        if (values.length > 0) {
          return new Uint8Array(values);
        }
      }
      return new Uint8Array(0);
    };
    window.addEventListener("message", (event) => {
      const message = event.data;
      switch (message.type) {
        case "loadDocxData":
          enqueueRender(() => renderDocx(message.filename, toBytes(message.data)));
          break;
        case "loadDocData":
          enqueueRender(async () => renderLegacyDoc(message.filename, message.parsedResult));
          break;
        case "error":
          showError(message.message);
          break;
      }
    });
    function enqueueRender(render) {
      renderQueue = renderQueue.then(async () => {
        const top = viewport.scrollTop;
        clearSearchHighlights();
        await render();
        viewport.scrollTop = top;
      }).catch((err) => console.error("Render failed:", err));
      return renderQueue;
    }
    async function renderDocx(name, data) {
      try {
        fileName.textContent = name;
        fileName.title = name;
        fileBadge.textContent = "DOCX";
        fileBadge.classList.remove("doc-legacy");
        content.innerHTML = "";
        await docx.renderAsync(data, content, null, {
          className: "docx",
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          breakPages: true,
          // false => docx-preview breaks pages where Word itself did
          ignoreLastRenderedPageBreak: !USE_WORD_PAGE_BREAKS,
          experimental: true,
          // Word tab stops (<w:tabs>)
          useBase64URL: true,
          trimXmlDeclaration: true
        });
        await waitForImages();
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        splitDocxIntoPages();
        applyDocumentPostFixes();
        setupPageObserver();
      } catch (err) {
        console.error("Render DOCX error:", err);
        showError("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043E\u0431\u0440\u0430\u0437\u0438\u0442\u044C DOCX \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442: " + (err?.message || err));
      }
    }
    function waitForImages() {
      const imgs = Array.from(content.querySelectorAll("img"));
      return Promise.all(
        imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise((resolve) => {
            const done = () => resolve();
            img.onload = done;
            img.onerror = done;
            window.setTimeout(done, 5e3);
          });
        })
      );
    }
    function splitDocxIntoPages() {
      const wrapper = content.querySelector(".docx-wrapper");
      if (!wrapper) return;
      const sections = Array.from(wrapper.querySelectorAll(":scope > section.docx"));
      const singleSection = sections.length === 1;
      sections.forEach((section) => {
        const computed = window.getComputedStyle(section);
        const declaredHeight = px(computed.minHeight, 0);
        const pageHeight = declaredHeight > 300 ? declaredHeight : FALLBACK_PAGE_HEIGHT_PX;
        const padTop = px(computed.paddingTop, 75);
        const padBottom = px(computed.paddingBottom, 75);
        const usable = Math.max(500, pageHeight - padTop - padBottom - PAGE_SAFETY_PX);
        const sectionHeight = section.scrollHeight || section.offsetHeight;
        if (sectionHeight <= pageHeight + 40) {
          section.classList.add("docx-page-sheet");
          return;
        }
        const article = section.querySelector(":scope > article");
        const container = article || section;
        const children = Array.from(container.children).filter(
          (c) => !(c.tagName === "HEADER" || c.tagName === "FOOTER")
        );
        if (children.length === 0) return;
        const measurements = children.map((c) => ({
          el: c,
          top: c.offsetTop,
          height: Math.max(c.offsetHeight, 1),
          text: (c.textContent || "").trim()
        }));
        const parent = section.parentElement || wrapper;
        const sheets = [];
        const origHeader = section.querySelector(":scope > header");
        const origFooter = section.querySelector(":scope > footer");
        const makeSheet = (pageNum) => {
          const sheet = document.createElement("section");
          sheet.className = "docx docx-page-sheet";
          sheet.style.cssText = section.style.cssText;
          sheet.style.height = "auto";
          sheet.dataset.pageNumber = String(pageNum);
          if (origHeader) sheet.appendChild(origHeader.cloneNode(true));
          let sheetContainer = sheet;
          if (article) {
            const articleClone = article.cloneNode(false);
            sheet.appendChild(articleClone);
            sheetContainer = articleClone;
          }
          return { sheet, container: sheetContainer };
        };
        let current = makeSheet(1);
        sheets.push(current.sheet);
        const startNewSheet = () => {
          current = makeSheet(sheets.length + 1);
          sheets.push(current.sheet);
        };
        let sheetStart = measurements[0].top;
        measurements.forEach((m, idx) => {
          const child = m.el;
          const childTop = m.top;
          const childHeight = m.height;
          const text = m.text;
          const relativeBottom = childTop + childHeight - sheetStart;
          const hasContent = current.container.children.length > 0;
          const isExplicitBreak = child.classList.contains("docx-page-break") || child.style.pageBreakBefore === "always" || child.style.breakBefore === "page" || child.querySelector('[style*="page-break-before"]') !== null || child.querySelector(".docx-page-break") !== null;
          if (child.tagName === "TABLE" && childHeight > usable) {
            const rows = Array.from(
              child.querySelectorAll(":scope > tbody > tr, :scope > thead > tr, :scope > tr")
            );
            if (rows.length > 1) {
              const rowHeights = rows.map((r) => r.offsetHeight || 30);
              const colgroup = child.querySelector(":scope > colgroup");
              const startTable = () => {
                const table = child.cloneNode(false);
                if (colgroup) table.appendChild(colgroup.cloneNode(true));
                const tbody = document.createElement("tbody");
                table.appendChild(tbody);
                current.container.appendChild(table);
                return tbody;
              };
              if (isExplicitBreak && hasContent) startNewSheet();
              let activeTbody = startTable();
              let used = Math.max(0, childTop - sheetStart);
              if (isExplicitBreak && hasContent) used = 0;
              rows.forEach((row, i) => {
                const h = rowHeights[i];
                const otherContent = current.container.children.length > 1;
                if (used + h > usable && (activeTbody.children.length > 0 || otherContent)) {
                  if (activeTbody.children.length === 0) {
                    activeTbody.parentElement?.remove();
                  }
                  startNewSheet();
                  activeTbody = startTable();
                  used = 0;
                }
                activeTbody.appendChild(row);
                used += h;
              });
              sheetStart = childTop + childHeight - used;
              return;
            }
          }
          const isHeading = /^H[1-6]$/.test(child.tagName) || child.tagName === "P" && text.length < 100 && (HEADING_RE.test(text) || text.length < 80 && /:$/.test(text) && child.querySelector('b, strong, [style*="font-weight: 700"], [style*="font-weight: bold"], [style*="font-weight:bold"]') !== null || text.length < 50 && /^(?:\d+\.|\d+\s+[А-ЯA-Z])/i.test(text) && child.querySelector("b, strong") !== null);
          let headingMoves = false;
          if (isHeading && hasContent) {
            const next = measurements[idx + 1];
            const need = childHeight + (next ? Math.min(next.height, 90) : 0);
            headingMoves = childTop - sheetStart + need > usable;
          }
          const breakBefore = hasContent && (isExplicitBreak || headingMoves || relativeBottom > usable);
          if (breakBefore) {
            startNewSheet();
            sheetStart = childTop;
          }
          current.container.appendChild(child);
          if (ENABLE_TITLE_PAGE_HEURISTIC && singleSection && sheets.length === 1 && TITLE_PAGE_END_RE.test(text) && idx < measurements.length - 1) {
            startNewSheet();
            sheetStart = measurements[idx + 1].top;
          }
        });
        if (origFooter) {
          sheets.forEach((s) => s.appendChild(origFooter.cloneNode(true)));
        }
        sheets.forEach((sheet) => parent.insertBefore(sheet, section));
        section.remove();
      });
    }
    function cssLengthToPx(style, prop) {
      const m = style.match(new RegExp("(?:^|;)\\s*" + prop + ":\\s*(-?[\\d.]+)(pt|px|mm|cm|in)?", "i"));
      if (!m) return 0;
      const val = parseFloat(m[1]);
      switch ((m[2] || "pt").toLowerCase()) {
        case "pt":
          return val * (96 / 72);
        case "mm":
          return val * (96 / 25.4);
        case "cm":
          return val * (96 / 2.54);
        case "in":
          return val * 96;
        default:
          return val;
      }
    }
    function setFooterNumber(footer, pageNum) {
      const walker = document.createTreeWalker(footer, NodeFilter.SHOW_TEXT);
      let node;
      while (node = walker.nextNode()) {
        if (node.nodeValue && /\d+/.test(node.nodeValue)) {
          node.nodeValue = node.nodeValue.replace(/\d+/, String(pageNum));
          return;
        }
      }
    }
    function applyDocumentPostFixes() {
      const wrapper = content.querySelector(".docx-wrapper") || content;
      const sheets = Array.from(wrapper.querySelectorAll("section.docx"));
      sheets.forEach((sheet, idx) => {
        const pageNum = idx + 1;
        sheet.dataset.pageNumber = String(pageNum);
        sheet.querySelectorAll("footer").forEach((footer) => {
          if (!/^\d+$/.test((footer.textContent || "").trim())) return;
          if (pageNum === 1 && HIDE_PAGE_NUMBER_ON_FIRST_PAGE) {
            footer.style.display = "none";
          } else {
            setFooterNumber(footer, pageNum);
          }
        });
      });
      wrapper.querySelectorAll('[style*="mso-position-horizontal-relative"]').forEach((el) => {
        const htmlEl = el;
        if (htmlEl.dataset.msoFixed) return;
        const styleAttr = htmlEl.getAttribute("style") || "";
        if (/mso-position-horizontal:\s*center/i.test(styleAttr)) return;
        if (!/mso-position-horizontal-relative:\s*(text|margin|column)/i.test(styleAttr)) return;
        const section = htmlEl.closest("section.docx");
        const padLeft = section ? px(window.getComputedStyle(section).paddingLeft, 113.4) : 113.4;
        const total = padLeft + cssLengthToPx(styleAttr, "left") + cssLengthToPx(styleAttr, "margin-left");
        htmlEl.style.setProperty("left", `${total}px`, "important");
        htmlEl.style.setProperty("margin-left", "0px", "important");
        htmlEl.style.setProperty("transform", "none", "important");
        htmlEl.dataset.msoFixed = "1";
      });
      wrapper.querySelectorAll("img").forEach((img) => {
        const htmlImg = img;
        const p = htmlImg.closest("p");
        if (p && !htmlImg.closest("header, footer") && (p.textContent || "").trim() === "") {
          p.style.textIndent = "0px";
          p.querySelectorAll("span").forEach((sp) => sp.style.textIndent = "0px");
          const align = window.getComputedStyle(p).textAlign;
          if (align !== "right" && align !== "center") p.style.textAlign = "center";
        }
        const clipPath = htmlImg.style.clipPath || htmlImg.style.getPropertyValue("clip-path") || "";
        const m = clipPath.match(/(rect|inset)\(\s*([\d.]+)%?\s+([\d.]+)%?\s+([\d.]+)%?\s+([\d.]+)%?\s*\)/i);
        if (!m) return;
        const kind = m[1].toLowerCase();
        const [a, b, c, d] = [m[2], m[3], m[4], m[5]].map(parseFloat);
        const visibleW = kind === "inset" ? 100 - b - d : b - d;
        const visibleH = kind === "inset" ? 100 - a - c : c - a;
        const transform = htmlImg.style.transform || htmlImg.style.getPropertyValue("transform") || "";
        const scaleMatch = transform.match(/scale\(\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        const scaleX = scaleMatch ? parseFloat(scaleMatch[1]) : 100 / Math.max(1, visibleW);
        const scaleY = scaleMatch ? scaleMatch[2] ? parseFloat(scaleMatch[2]) : scaleX : 100 / Math.max(1, visibleH);
        htmlImg.style.setProperty("transform-origin", "0 0", "important");
        htmlImg.style.setProperty("left", d > 0 ? `-${d * scaleX}%` : "0px", "important");
        htmlImg.style.setProperty("top", a > 0 ? `-${a * scaleY}%` : "0px", "important");
      });
    }
    function renderLegacyDoc(name, result) {
      fileName.textContent = name;
      fileName.title = name;
      fileBadge.textContent = "DOC";
      fileBadge.classList.add("doc-legacy");
      content.innerHTML = "";
      const banner = document.createElement("div");
      banner.className = "doc-compat-banner";
      banner.innerHTML = `<strong>\u0420\u0435\u0436\u0438\u043C \u0441\u043E\u0432\u043C\u0435\u0441\u0442\u0438\u043C\u043E\u0441\u0442\u0438 DOC (Word 97\u20132003)</strong><br>\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u043E\u0442\u043E\u0431\u0440\u0430\u0436\u0430\u0435\u0442\u0441\u044F \u0447\u0435\u0440\u0435\u0437 \u0432\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439 \u0430\u0432\u0442\u043E\u043D\u043E\u043C\u043D\u044B\u0439 \u043F\u0430\u0440\u0441\u0435\u0440. \u0414\u043B\u044F \u043F\u043E\u043B\u043D\u043E\u0433\u043E \u043E\u0440\u0438\u0433\u0438\u043D\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u0444\u043E\u0440\u043C\u0430\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F \u0432\u043E\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439\u0442\u0435\u0441\u044C \u043A\u043D\u043E\u043F\u043A\u043E\u0439 \xAB\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u043C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438\xBB.`;
      content.appendChild(banner);
      const pages = result.pages || [];
      const total = Math.max(1, pages.length);
      pages.forEach((page, pIdx) => {
        const pageDiv = document.createElement("div");
        pageDiv.className = "doc-page";
        pageDiv.dataset.page = String(pIdx + 1);
        const isTitlePage = pIdx === 0 && (page.paragraphs || []).some((p) => /(?:Пенза|Москва|Санкт-Петербург|20\d\d)/i.test(p.text || ""));
        if (isTitlePage) {
          pageDiv.classList.add("doc-title-page");
        }
        (page.paragraphs || []).forEach((p) => {
          if (p.type === "heading1") {
            const h1 = document.createElement("h1");
            h1.textContent = p.text || "";
            if (p.style?.align) h1.style.textAlign = p.style.align;
            pageDiv.appendChild(h1);
          } else if (p.type === "heading2") {
            const h2 = document.createElement("h2");
            h2.textContent = p.text || "";
            if (p.style?.align) h2.style.textAlign = p.style.align;
            pageDiv.appendChild(h2);
          } else if (p.type === "table" && p.tableData) {
            const table = document.createElement("table");
            table.className = "doc-table";
            p.tableData.forEach((row) => {
              const tr = document.createElement("tr");
              row.forEach((cell) => {
                const td = document.createElement("td");
                td.textContent = cell;
                tr.appendChild(td);
              });
              table.appendChild(tr);
            });
            pageDiv.appendChild(table);
          } else {
            const pElem = document.createElement("p");
            pElem.textContent = p.text || "";
            if (p.style?.align) pElem.style.textAlign = p.style.align;
            if (p.style?.bold) pElem.style.fontWeight = "bold";
            pageDiv.appendChild(pElem);
          }
        });
        if (!isTitlePage) {
          const footer = document.createElement("div");
          footer.className = "doc-page-footer";
          footer.textContent = `\u0421\u0442\u0440\u0430\u043D\u0438\u0446\u0430 ${pIdx + 1} \u0438\u0437 ${total}`;
          pageDiv.appendChild(footer);
        }
        content.appendChild(pageDiv);
      });
      setupPageObserver();
    }
    function setupPageObserver() {
      pageObserver?.disconnect();
      const docxSheets = content.querySelectorAll("section.docx");
      const docPages = content.querySelectorAll(".doc-page");
      if (docxSheets.length > 0) {
        pageElements = Array.from(docxSheets);
      } else if (docPages.length > 0) {
        pageElements = Array.from(docPages);
      } else {
        pageElements = [content];
      }
      totalPages = Math.max(1, pageElements.length);
      totalPagesSpan.textContent = String(totalPages);
      currentPageInput.max = String(totalPages);
      currentPage = 1;
      currentPageInput.value = "1";
      pageObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const idx = pageElements.indexOf(entry.target);
            if (idx !== -1) {
              currentPage = idx + 1;
              currentPageInput.value = String(currentPage);
            }
          });
        },
        { root: viewport, rootMargin: "-50% 0px -50% 0px", threshold: 0 }
      );
      pageElements.forEach((el) => pageObserver.observe(el));
    }
    function scrollToPage(pageNum) {
      if (pageNum < 1) pageNum = 1;
      if (pageNum > totalPages) pageNum = totalPages;
      currentPage = pageNum;
      currentPageInput.value = String(currentPage);
      const target = pageElements[currentPage - 1];
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    btnPrevPage.addEventListener("click", () => scrollToPage(currentPage - 1));
    btnNextPage.addEventListener("click", () => scrollToPage(currentPage + 1));
    currentPageInput.addEventListener("change", () => {
      const val = parseInt(currentPageInput.value, 10);
      if (isNaN(val)) {
        currentPageInput.value = String(currentPage);
      } else {
        scrollToPage(val);
      }
    });
    function applyZoom(scale) {
      currentZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(scale * 100) / 100));
      const style = scaler.style;
      if ("zoom" in style) {
        style.zoom = String(currentZoom);
      } else {
        style.transform = `scale(${currentZoom})`;
      }
      zoomText.textContent = `${Math.round(currentZoom * 100)}%`;
    }
    function setZoom(scale) {
      const oldZoom = currentZoom;
      const centerY = viewport.scrollTop + viewport.clientHeight / 2;
      applyZoom(scale);
      viewport.scrollTop = centerY * (currentZoom / oldZoom) - viewport.clientHeight / 2;
      saveState();
    }
    btnZoomIn.addEventListener("click", () => setZoom(currentZoom + 0.15));
    btnZoomOut.addEventListener("click", () => setZoom(currentZoom - 0.15));
    zoomText.addEventListener("click", () => setZoom(1));
    zoomText.title = "\u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C \u043C\u0430\u0441\u0448\u0442\u0430\u0431 \u0434\u043E 100%";
    zoomText.style.cursor = "pointer";
    btnFitWidth.addEventListener("click", () => {
      const firstPage = pageElements[0];
      if (firstPage) {
        const pageWidth = firstPage.offsetWidth || 794;
        const availableWidth = viewport.clientWidth - 48;
        if (availableWidth > 100) {
          setZoom(availableWidth / pageWidth);
        }
      }
    });
    window.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          setZoom(currentZoom + (e.deltaY < 0 ? 0.1 : -0.1));
        }
      },
      { passive: false }
    );
    function updateThemeButton() {
      const isDark = document.body.classList.contains("theme-dark-doc");
      btnThemeToggle.title = isDark ? "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0431\u0443\u043C\u0430\u0436\u043D\u044B\u0439 \u0432\u0438\u0434 \u043B\u0438\u0441\u0442\u0430" : "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0442\u0435\u043C\u043D\u044B\u0439 \u0440\u0435\u0436\u0438\u043C \u043B\u0438\u0441\u0442\u0430";
    }
    btnThemeToggle.addEventListener("click", () => {
      document.body.classList.toggle("theme-dark-doc");
      updateThemeButton();
      saveState();
    });
    btnOpenSystem.addEventListener("click", () => {
      vscode.postMessage({ type: "openInSystem" });
    });
    function openSearch() {
      searchOverlay.classList.remove("hidden");
      searchInput.focus();
      searchInput.select();
    }
    function closeSearch() {
      searchOverlay.classList.add("hidden");
      clearSearchHighlights();
    }
    btnSearch.addEventListener("click", () => {
      if (searchOverlay.classList.contains("hidden")) openSearch();
      else closeSearch();
    });
    searchClose.addEventListener("click", closeSearch);
    function clearSearchHighlights() {
      content.querySelectorAll("mark.search-highlight").forEach((mark) => {
        const parent = mark.parentNode;
        if (parent) {
          parent.replaceChild(document.createTextNode(mark.textContent || ""), mark);
          parent.normalize();
        }
      });
      searchMatches = [];
      currentMatchIndex = -1;
      searchResultsCount.textContent = "0 / 0";
    }
    function isSearchableTextNode(node) {
      const parent = node.parentElement;
      if (!parent) return false;
      if (parent.closest("style, script, .doc-page-footer, .doc-compat-banner")) return false;
      const hf = parent.closest("header, footer");
      if (hf) {
        if (hf.style.display === "none") return false;
        const sheet = hf.closest("section.docx");
        if (sheet && sheet.dataset.pageNumber && sheet.dataset.pageNumber !== "1") return false;
      }
      return true;
    }
    function performSearch(query) {
      clearSearchHighlights();
      if (!query || query.trim().length === 0) return;
      const source = escapeRegExp(query);
      const testRe = new RegExp(source, "i");
      const replaceRe = new RegExp(source, "gi");
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => isSearchableTextNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
      });
      const textNodes = [];
      let node;
      while (node = walker.nextNode()) {
        if (node.nodeValue && testRe.test(node.nodeValue)) {
          textNodes.push(node);
        }
      }
      textNodes.forEach((textNode) => {
        const text = textNode.nodeValue || "";
        const frag = document.createDocumentFragment();
        let lastIdx = 0;
        text.replace(replaceRe, (match, offset) => {
          frag.appendChild(document.createTextNode(text.slice(lastIdx, offset)));
          const mark = document.createElement("mark");
          mark.className = "search-highlight";
          mark.textContent = match;
          frag.appendChild(mark);
          searchMatches.push(mark);
          lastIdx = offset + match.length;
          return match;
        });
        frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        textNode.parentNode?.replaceChild(frag, textNode);
      });
      if (searchMatches.length > 0) {
        focusMatch(0);
      } else {
        searchResultsCount.textContent = "0 / 0";
      }
    }
    function focusMatch(index) {
      if (searchMatches.length === 0) return;
      searchMatches.forEach((m) => m.classList.remove("active"));
      currentMatchIndex = (index + searchMatches.length) % searchMatches.length;
      const current = searchMatches[currentMatchIndex];
      current.classList.add("active");
      current.scrollIntoView({ behavior: "smooth", block: "center" });
      searchResultsCount.textContent = `${currentMatchIndex + 1} / ${searchMatches.length}`;
    }
    searchNext.addEventListener("click", () => focusMatch(currentMatchIndex + 1));
    searchPrev.addEventListener("click", () => focusMatch(currentMatchIndex - 1));
    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        searchTimer = void 0;
        performSearch(searchInput.value);
      }, 150);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        if (searchTimer !== void 0) {
          window.clearTimeout(searchTimer);
          searchTimer = void 0;
          performSearch(searchInput.value);
          return;
        }
        focusMatch(e.shiftKey ? currentMatchIndex - 1 : currentMatchIndex + 1);
      } else if (e.key === "Escape") {
        closeSearch();
      }
    });
    window.addEventListener("keydown", (e) => {
      const target = e.target;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        openSearch();
      } else if (mod && (e.key === "+" || e.key === "=")) {
        e.preventDefault();
        setZoom(currentZoom + 0.1);
      } else if (mod && (e.key === "-" || e.key === "_")) {
        e.preventDefault();
        setZoom(currentZoom - 0.1);
      } else if (mod && e.key === "0") {
        e.preventDefault();
        setZoom(1);
      } else if (!typing && e.key === "PageDown") {
        e.preventDefault();
        scrollToPage(currentPage + 1);
      } else if (!typing && e.key === "PageUp") {
        e.preventDefault();
        scrollToPage(currentPage - 1);
      }
    });
    function escapeRegExp(s) {
      return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    function showError(message) {
      pageObserver?.disconnect();
      pageElements = [];
      totalPages = 1;
      totalPagesSpan.textContent = "1";
      content.replaceChildren();
      const box = document.createElement("div");
      box.className = "loading-state";
      box.style.color = "#ef4444";
      box.innerHTML = '<svg viewBox="0 0 16 16" width="40" height="40" fill="currentColor"><path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/><path d="M7.002 11a1 1 0 1 1 2 0 1 1 0 0 1-2 0zM7.1 4.995a.905.905 0 1 1 1.8 0l-.35 3.507a.55.55 0 0 1-1.1 0L7.1 4.995z"/></svg>';
      const text = document.createElement("p");
      text.style.fontWeight = "600";
      text.style.fontSize = "14px";
      text.textContent = message;
      box.appendChild(text);
      const btn = document.createElement("button");
      btn.textContent = "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u043C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438";
      btn.style.cssText = "padding:6px 14px;background:#007acc;color:white;border:none;border-radius:4px;cursor:pointer;";
      btn.addEventListener("click", () => vscode.postMessage({ type: "openInSystem" }));
      box.appendChild(btn);
      content.appendChild(box);
    }
    if (savedState.dark) document.body.classList.add("theme-dark-doc");
    updateThemeButton();
    if (savedState.zoom) applyZoom(savedState.zoom);
    vscode.postMessage({ type: "webviewReady" });
  })();
})();
//# sourceMappingURL=viewer.js.map
