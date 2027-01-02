/* Shared "Report a data issue" widget. Any page that loads this script gets a
 * footer link + a modal form that POSTs to Formspree. Self-contained (injects
 * its own styles with literal colors) so it works on any page regardless of its
 * CSS. A page may set window.reportContext() -> string to attach extra context
 * (the lookup page attaches the resolved districts). Single source for the
 * Formspree endpoint — fill it in once here. */
(function () {
  // TODO: paste your Formspree endpoint (https://formspree.io/f/xxxxxxx).
  var FORMSPREE_ENDPOINT = "https://formspree.io/f/REPLACE_WITH_YOUR_FORM_ID";

  var STYLE = [
    ".report-link{color:#5c5f66;text-decoration:underline;cursor:pointer}",
    ".report-modal{position:fixed;inset:0;z-index:3000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.4);padding:20px}",
    ".report-modal[hidden]{display:none}",
    ".report-box{background:#fff;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.25);width:100%;max-width:480px;padding:20px 22px;position:relative;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b1b1f}",
    ".report-box h2{font-size:1.1rem;margin:0 0 4px}",
    ".report-intro{color:#5c5f66;font-size:.86rem;margin:0 0 14px}",
    ".report-close{position:absolute;top:10px;right:12px;background:none;border:0;font-size:1.5rem;line-height:1;color:#5c5f66;cursor:pointer}",
    ".report-box label{display:block;font-size:.82rem;font-weight:600;color:#1b1b1f;margin:0 0 12px}",
    ".report-box select,.report-box textarea{display:block;width:100%;margin-top:4px;font:inherit;font-size:.92rem;padding:8px 10px;border:1px solid #e3e3e8;border-radius:8px;background:#fff;color:#1b1b1f}",
    ".report-box textarea{resize:vertical}",
    ".report-actions{display:flex;justify-content:flex-end}",
    ".report-actions button{font:inherit;font-size:.95rem;font-weight:650;color:#fff;background:#2e7d32;border:1px solid #1f5d24;border-radius:9px;padding:9px 18px;cursor:pointer}",
    ".report-actions button:hover{background:#1f5d24}",
    ".report-status{font-size:.86rem;margin:10px 0 0}",
    ".report-status.is-ok{color:#2e7d32}",
    ".report-status.is-error{color:#d32f2f}",
  ].join("");

  var MODAL =
    '<div class="report-modal" id="report-modal" hidden>' +
      '<div class="report-box" role="dialog" aria-modal="true" aria-labelledby="report-title">' +
        '<button type="button" class="report-close" id="report-close" aria-label="Close">&times;</button>' +
        '<h2 id="report-title">Report a data issue</h2>' +
        '<p class="report-intro">Spotted something wrong? Tell us and we’ll fix it.</p>' +
        '<form id="report-form">' +
          '<label>What’s wrong?' +
            '<select name="issue_type" required>' +
              '<option value="">Choose one…</option>' +
              '<option>Wrong legislators for my address</option>' +
              '<option>A legislator is out of date (left office, or newly elected and missing)</option>' +
              '<option>Contact info is wrong (phone, office, email, or website)</option>' +
              '<option>A social media link is wrong or broken</option>' +
              '<option>Committee assignment is wrong or missing</option>' +
              '<option>A committee’s roster is wrong</option>' +
              '<option>The map or a district boundary looks wrong</option>' +
              '<option>A photo is wrong or missing</option>' +
              '<option>Something else</option>' +
            '</select>' +
          '</label>' +
          '<label>Details' +
            '<textarea name="details" rows="4" placeholder="What’s wrong, and what should it be? Include a name if you can."></textarea>' +
          '</label>' +
          '<input type="hidden" name="page" />' +
          '<input type="hidden" name="lookup_context" />' +
          '<input type="hidden" name="_subject" value="committeemaps data issue report" />' +
          '<div class="report-actions"><button type="submit">Send report</button></div>' +
          '<p class="report-status" id="report-status"></p>' +
        '</form>' +
      '</div>' +
    '</div>';

  function inject() {
    if (!document.getElementById("cm-report-style")) {
      var st = document.createElement("style");
      st.id = "cm-report-style"; st.textContent = STYLE;
      document.head.appendChild(st);
    }
    if (!document.getElementById("report-modal")) {
      var wrap = document.createElement("div");
      wrap.innerHTML = MODAL;
      document.body.appendChild(wrap.firstChild);
    }
    var link = document.getElementById("report-open");
    if (!link) {
      var host = document.querySelector("footer p") || document.querySelector("footer") || document.body;
      link = document.createElement("a");
      link.id = "report-open"; link.href = "#"; link.className = "report-link";
      link.textContent = "Report a data issue";
      host.insertBefore(document.createTextNode(" · "), host.firstChild);
      host.insertBefore(link, host.firstChild);
    }
    wire();
  }

  function wire() {
    var modal = document.getElementById("report-modal");
    var form = document.getElementById("report-form");
    var status = document.getElementById("report-status");
    var link = document.getElementById("report-open");
    if (!modal || !form || modal.dataset.wired) return;
    modal.dataset.wired = "1";
    var open = function () {
      form.querySelector('[name="page"]').value = location.href;
      form.querySelector('[name="lookup_context"]').value =
        (typeof window.reportContext === "function" ? window.reportContext() : "") || "";
      status.textContent = ""; status.className = "report-status";
      modal.hidden = false;
    };
    var close = function () { modal.hidden = true; };
    link.addEventListener("click", function (e) { e.preventDefault(); open(); });
    document.getElementById("report-close").addEventListener("click", close);
    modal.addEventListener("click", function (e) { if (e.target === modal) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) close(); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (FORMSPREE_ENDPOINT.indexOf("REPLACE_WITH") >= 0) {
        status.textContent = "Reporting isn’t set up yet — please email mroswell@gmail.com.";
        status.className = "report-status is-error"; return;
      }
      status.textContent = "Sending…"; status.className = "report-status";
      fetch(FORMSPREE_ENDPOINT, { method: "POST", headers: { Accept: "application/json" }, body: new FormData(form) })
        .then(function (r) { if (!r.ok) throw new Error("http " + r.status); form.reset();
          status.textContent = "Thanks — your report was sent."; status.className = "report-status is-ok"; })
        .catch(function () { status.textContent = "Couldn’t send. Please try again, or email mroswell@gmail.com.";
          status.className = "report-status is-error"; });
    });
  }

  if (document.readyState !== "loading") inject();
  else document.addEventListener("DOMContentLoaded", inject);
})();
