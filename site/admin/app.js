(function () {
  "use strict";

  const state = {
    me: null,
    view: "posts",
    posts: [],
    media: [],
    editing: null,
    slugTouched: false,
    dirty: false,
    sourceMode: false,
    saving: false,
    uploading: false,
  };

  const viewEl = document.getElementById("adm-view");
  const tabsEl = document.getElementById("adm-tabs");
  const userEl = document.getElementById("adm-user");
  const modalRoot = document.getElementById("adm-modal-root");
  const toastEl = document.getElementById("adm-toast");
  let toastTimer = null;

  const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
  const MAX_UPLOAD = 1024 * 1024;
  const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  function esc(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slugify(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120)
      .replace(/-+$/g, "");
  }

  function fmtDate(iso, withTime) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const opts = { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" };
    if (withTime) { opts.hour = "2-digit"; opts.minute = "2-digit"; opts.hour12 = false; }
    return new Intl.DateTimeFormat("en-US", opts).format(d) + (withTime ? " UTC" : "");
  }

  function toLocalInput(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 16);
  }

  function formatBytes(n) {
    n = Number(n || 0);
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }

  function toast(msg, isError) {
    toastEl.textContent = msg;
    toastEl.classList.toggle("error", Boolean(isError));
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, isError ? 6000 : 3200);
  }

  async function api(path, opts) {
    opts = opts || {};
    const headers = { "X-WPFY-Admin": "1" };
    const init = { method: opts.method || "GET", headers: headers, credentials: "same-origin" };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    let res;
    try {
      res = await fetch("/api/admin" + path, init);
    } catch (e) {
      const err = new Error("Network error. Check your connection and try again.");
      err.network = true;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (res.status === 404) {
      const err = new Error("Admin is not available on this address.");
      err.unavailable = true;
      throw err;
    }
    if (!res.ok) {
      const err = new Error((data && data.error) || ("Request failed (" + res.status + ")"));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ---------- modal ----------
  let modalOnClose = null;
  function openModal(title, bodyHtml, onClose) {
    modalOnClose = onClose || null;
    modalRoot.innerHTML =
      '<div class="adm-modal-backdrop" data-modal-backdrop>' +
      '<div class="adm-modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="adm-modal-head"><h2>' + esc(title) + '</h2><button type="button" class="adm-btn adm-btn-sm" data-modal-close>Close</button></div>' +
      '<div class="adm-modal-body" id="adm-modal-body">' + bodyHtml + "</div>" +
      "</div></div>";
    const closeBtn = modalRoot.querySelector("[data-modal-close]");
    if (closeBtn) closeBtn.focus();
  }
  function closeModal() {
    modalRoot.innerHTML = "";
    const cb = modalOnClose;
    modalOnClose = null;
    if (cb) cb();
  }
  modalRoot.addEventListener("click", function (e) {
    if (e.target && e.target.matches("[data-modal-backdrop]")) closeModal();
    if (e.target && e.target.closest("[data-modal-close]")) closeModal();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modalRoot.innerHTML) closeModal();
  });

  // ---------- upload helper ----------
  function readFileBase64(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const s = String(reader.result || "");
        resolve(s.slice(s.indexOf(",") + 1));
      };
      reader.onerror = function () { reject(new Error("Could not read that file.")); };
      reader.readAsDataURL(file);
    });
  }

  function validateFile(file) {
    if (!file) return "Choose an image file first.";
    if (IMAGE_TYPES.indexOf(file.type) === -1) return "Unsupported image type. Use JPEG, PNG, WebP, GIF or AVIF.";
    if (file.size > MAX_UPLOAD) return "Image is " + formatBytes(file.size) + "; the limit is 1 MB. Resize or compress it and try again.";
    return "";
  }

  async function uploadFile(file, altText) {
    const bad = validateFile(file);
    if (bad) throw new Error(bad);
    const b64 = await readFileBase64(file);
    const res = await api("/media", {
      method: "POST",
      body: { filename: file.name, content_type: file.type, data_base64: b64, alt_text: altText || "" },
    });
    return res.media;
  }

  // ---------- boot / shell ----------
  async function boot() {
    try {
      const me = await api("/me");
      state.me = me;
      userEl.textContent = me.email ? "Signed in as " + me.email : "Protected by Cloudflare Access";
      tabsEl.hidden = false;
      await refreshPosts();
      setView("posts", true);
    } catch (err) {
      renderFatal(err);
    }
  }

  function renderFatal(err) {
    tabsEl.hidden = true;
    userEl.textContent = "";
    let title = "Admin unavailable";
    let msg = "The CMS is disabled on this address. Admin only works on the production domain with Cloudflare Access configured.";
    if (err && (err.status === 401 || err.status === 403)) {
      title = "Access denied";
      msg = "You are signed in, but this account is not allowed to use the CMS. Ask the site owner to add your email to the Access policy.";
    } else if (err && err.network) {
      title = "Connection problem";
      msg = err.message;
    } else if (err && !err.unavailable) {
      title = "Could not load the CMS";
      msg = err.message || "Please try again.";
    }
    viewEl.innerHTML =
      '<div class="adm-card adm-fatal"><h1>' + esc(title) + "</h1><p>" + esc(msg) + "</p>" +
      '<p><a href="/">← Back to the website</a></p></div>';
  }

  tabsEl.addEventListener("click", function (e) {
    const btn = e.target.closest("[data-view]");
    if (!btn) return;
    const target = btn.getAttribute("data-view");
    if (target === state.view) return;
    if (state.dirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    state.dirty = false;
    setView(target);
  });

  function setView(view, skipConfirm) {
    if (!skipConfirm && state.dirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    state.dirty = false;
    state.view = view;
    tabsEl.querySelectorAll("[data-view]").forEach(function (b) {
      if (b.getAttribute("data-view") === view) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    if (view === "posts") renderPosts();
    else if (view === "media") renderMedia();
    else if (view === "editor") renderEditor();
  }

  async function refreshPosts() {
    const res = await api("/posts");
    state.posts = res.posts || [];
  }

  async function refreshMedia() {
    const res = await api("/media");
    state.media = res.media || [];
  }

  // ---------- posts list ----------
  function renderPosts() {
    const rows = state.posts.map(function (p) {
      const statusLabel = p.status === "published" ? "Published" : "Draft";
      return (
        "<tr>" +
        '<td><span class="adm-pill adm-pill-' + (p.status === "published" ? "published" : "draft") + '">' + statusLabel + "</span></td>" +
        '<td><a class="adm-post-title" href="/admin/" data-action="edit" data-id="' + p.id + '">' + esc(p.title) + "</a>" +
        '<div class="adm-slug">/' + esc(p.slug) + "/</div></td>" +
        '<td class="adm-muted">' + esc(fmtDate(p.date)) + "</td>" +
        '<td class="adm-muted">' + esc(fmtDate(p.modified)) + "</td>" +
        '<td><div class="adm-actions">' +
        '<button type="button" class="adm-btn adm-btn-sm" data-action="edit" data-id="' + p.id + '">Edit</button>' +
        (p.status === "published" ? '<a class="adm-btn adm-btn-sm" href="/' + esc(p.slug) + '/" target="_blank" rel="noopener">View</a>' : "") +
        '<button type="button" class="adm-btn adm-btn-sm adm-btn-danger" data-action="delete" data-id="' + p.id + '">Delete</button>' +
        "</div></td></tr>"
      );
    }).join("");
    viewEl.innerHTML =
      '<div class="adm-page-head"><div><h1>Posts</h1><p class="adm-sub">' + state.posts.length + " post" + (state.posts.length === 1 ? "" : "s") + " · drafts are only visible here</p></div>" +
      '<button type="button" class="adm-btn adm-btn-primary" data-action="new">+ New post</button></div>' +
      (state.posts.length
        ? '<div class="adm-card adm-table-wrap"><table class="adm-table"><thead><tr><th>Status</th><th>Title</th><th>Published</th><th>Updated</th><th></th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<div class="adm-card adm-empty"><h2>No posts yet</h2><p>Create your first post and it will appear on the blog, RSS feed and sitemap as soon as it is published.</p><button type="button" class="adm-btn adm-btn-primary" data-action="new">+ New post</button></div>');
  }

  viewEl.addEventListener("click", function (e) {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.getAttribute("data-action");
    const id = Number(el.getAttribute("data-id"));
    if (el.tagName === "A") e.preventDefault();
    if (action === "new") openEditor(null);
    else if (action === "edit") openEditor(id);
    else if (action === "delete") deletePost(id);
  });

  async function deletePost(id) {
    const post = state.posts.find(function (p) { return p.id === id; });
    if (!post) return;
    if (!window.confirm('Delete "' + post.title + '" permanently?\n\nThis cannot be undone. If the post is published its URL will stop working (you can add a redirect separately).')) return;
    try {
      await api("/posts/" + id, { method: "DELETE" });
      await refreshPosts();
      toast("Post deleted");
      renderPosts();
    } catch (err) {
      toast(err.message, true);
    }
  }

  // ---------- editor ----------
  function blankEditing() {
    return {
      id: null,
      title: "",
      slug: "",
      excerpt: "",
      content_html: "",
      status: "draft",
      date: toLocalInput(new Date().toISOString()),
      author_name: "WPFY",
      categories: [],
      tags: [],
      featured_image: null,
      seo: { title: "", description: "", og_image: "" },
    };
  }

  function editingFromPost(p) {
    return {
      id: p.id,
      title: p.title || "",
      slug: p.slug || "",
      excerpt: p.excerpt || "",
      content_html: p.content_html || "",
      status: p.status === "published" ? "published" : "draft",
      date: toLocalInput(p.date || new Date().toISOString()),
      author_name: (p.author && p.author.name) || p.author_name || "WPFY",
      categories: (p.categories || []).map(function (c) { return typeof c === "string" ? c : c.name; }),
      tags: p.tags || [],
      featured_image: p.featured_image || null,
      seo: { title: (p.seo && p.seo.title) || "", description: (p.seo && p.seo.description) || "", og_image: (p.seo && p.seo.og_image) || "" },
    };
  }

  async function openEditor(id) {
    if (state.dirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    state.dirty = false;
    state.sourceMode = false;
    state.slugTouched = false;
    try {
      if (id) {
        const res = await api("/posts/" + id);
        state.editing = editingFromPost(res.post);
        state.slugTouched = true;
      } else {
        state.editing = blankEditing();
        state.slugTouched = false;
      }
      setView("editor", true);
      window.scrollTo(0, 0);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderEditor() {
    const ed = state.editing;
    if (!ed) { setView("posts", true); return; }
    const isPublished = ed.status === "published";
    const fi = ed.featured_image && ed.featured_image.local ? ed.featured_image : null;
    viewEl.innerHTML =
      '<div class="adm-page-head"><div><h1>' + (ed.id ? "Edit post" : "New post") + '</h1><p class="adm-sub">' +
      (isPublished ? "Published · changes go live when you click Update" : "Draft · only visible in this CMS until published") +
      "</p></div>" +
      '<div class="adm-row"><button type="button" class="adm-btn" data-act="back">← All posts</button></div></div>' +
      '<div class="adm-editor-grid">' +
      '<div class="adm-editor-main">' +
      '<div class="adm-card adm-panel">' +
      '<div class="adm-field"><label for="f-title">Title</label><input id="f-title" class="adm-input adm-title-input" type="text" maxlength="200" value="' + esc(ed.title) + '" placeholder="Post title" autocomplete="off"></div>' +
      '<div class="adm-field"><label for="f-slug">Slug (URL)</label>' +
      '<div class="adm-row"><span class="adm-muted">https://wpfy.org/</span><input id="f-slug" class="adm-input" type="text" maxlength="120" value="' + esc(ed.slug) + '" placeholder="my-post-title" spellcheck="false" autocomplete="off"><span class="adm-muted">/</span></div>' +
      '<span class="adm-hint">Lowercase letters, numbers and hyphens only. <span id="slug-warning" class="adm-notice adm-notice-warn" hidden>Changing the slug of a published post creates a 301 redirect from the old URL.</span></span></div>' +
      '<div class="adm-field"><label for="f-excerpt">Excerpt / summary</label><textarea id="f-excerpt" class="adm-textarea" maxlength="500" rows="3" placeholder="Short summary shown on the blog list, RSS feed and search results.">' + esc(ed.excerpt) + '</textarea><div class="adm-counter" id="excerpt-count"></div></div>' +
      "</div>" +
      '<div class="adm-card adm-panel">' +
      '<div class="adm-field"><label>Content</label>' +
      '<div class="adm-toolbar" role="toolbar" aria-label="Formatting">' +
      '<button type="button" data-cmd="h2" title="Heading 2">H2</button>' +
      '<button type="button" data-cmd="h3" title="Heading 3">H3</button>' +
      '<button type="button" data-cmd="p" title="Paragraph">¶</button>' +
      '<span class="sep"></span>' +
      '<button type="button" data-cmd="bold" title="Bold"><strong>B</strong></button>' +
      '<button type="button" data-cmd="italic" title="Italic"><em>I</em></button>' +
      '<span class="sep"></span>' +
      '<button type="button" data-cmd="ul" title="Bulleted list">• List</button>' +
      '<button type="button" data-cmd="ol" title="Numbered list">1. List</button>' +
      '<button type="button" data-cmd="quote" title="Quote">❝ Quote</button>' +
      '<button type="button" data-cmd="code" title="Code block">Code</button>' +
      '<span class="sep"></span>' +
      '<button type="button" data-cmd="link" title="Insert link">Link</button>' +
      '<button type="button" data-cmd="image" title="Insert image">Image</button>' +
      '<button type="button" data-cmd="hr" title="Divider">―</button>' +
      '<span class="sep"></span>' +
      '<button type="button" data-cmd="source" id="btn-source" title="Toggle HTML source">View HTML</button>' +
      "</div>" +
      '<div id="f-editor" class="adm-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Post content"></div>' +
      '<textarea id="f-source" class="adm-code" spellcheck="false" hidden aria-label="HTML source"></textarea>' +
      '<div class="adm-editor-foot"><span>Paste text as plain text. Images are inserted from the Media library.</span><span id="word-count"></span></div>' +
      "</div></div>" +
      "</div>" +

      '<div class="adm-editor-side">' +
      '<div class="adm-card adm-panel">' +
      '<h2>Publish</h2>' +
      '<div class="adm-side-actions">' +
      (isPublished
        ? '<button type="button" class="adm-btn adm-btn-primary" data-act="save-published">Update published post</button>' +
          '<button type="button" class="adm-btn" data-act="preview">Preview</button>' +
          '<a class="adm-btn" href="/' + esc(ed.slug) + '/" target="_blank" rel="noopener">View live ↗</a>' +
          '<button type="button" class="adm-btn adm-btn-danger" data-act="unpublish">Unpublish (move to drafts)</button>'
        : '<button type="button" class="adm-btn adm-btn-primary" data-act="save-published">Publish</button>' +
          '<button type="button" class="adm-btn" data-act="save-draft">Save draft</button>' +
          '<button type="button" class="adm-btn" data-act="preview">Preview</button>' +
          (ed.id ? '<a class="adm-btn" href="/' + esc(ed.slug) + '/" target="_blank" rel="noopener">View live ↗</a>' : "")) +
      "</div>" +
      (isPublished ? '<p class="adm-hint" style="margin:10px 0 0">Need to take it offline? Unpublish, then Update.</p>' : "") +
      "</div>" +

      '<div class="adm-card adm-panel">' +
      '<h2>Details</h2>' +
      '<div class="adm-field"><label for="f-date">Publish date (UTC)</label><input id="f-date" class="adm-input" type="datetime-local" value="' + esc(ed.date) + '"><span class="adm-hint">Original date is kept for imported posts.</span></div>' +
      '<div class="adm-field"><label for="f-author">Author</label><input id="f-author" class="adm-input" type="text" maxlength="120" value="' + esc(ed.author_name) + '"></div>' +
      '<div class="adm-field"><label for="f-cats">Categories</label><input id="f-cats" class="adm-input" type="text" value="' + esc(ed.categories.join(", ")) + '" placeholder="Guides, Docker"><span class="adm-hint">Separate with commas.</span></div>' +
      '<div class="adm-field"><label for="f-tags">Tags</label><input id="f-tags" class="adm-input" type="text" value="' + esc(ed.tags.join(", ")) + '" placeholder="wordpress, security"><span class="adm-hint">Separate with commas.</span></div>' +
      "</div>" +

      '<div class="adm-card adm-panel">' +
      "<h2>Featured image</h2>" +
      '<div class="adm-field">' +
      (fi ? '<img class="adm-thumb" src="' + esc(fi.local) + '" alt="' + esc(fi.alt || "") + '">' : '<div class="adm-thumb adm-thumb-empty">No featured image</div>') +
      '<div class="adm-row" style="margin-top:8px"><button type="button" class="adm-btn adm-btn-sm" data-act="pick-featured">Choose / upload</button>' +
      (fi ? '<button type="button" class="adm-btn adm-btn-sm adm-btn-danger" data-act="clear-featured">Remove</button>' : "") +
      "</div></div>" +
      '<div class="adm-field"><label for="f-feat-url">Or image URL</label><div class="adm-row"><input id="f-feat-url" class="adm-input" type="text" value="' + esc(fi ? fi.local : "") + '" placeholder="/media/photo.jpg"><button type="button" class="adm-btn adm-btn-sm" data-act="apply-featured-url">Apply</button></div></div>' +
      '<div class="adm-field"><label for="f-feat-alt">Image description (alt text)</label><input id="f-feat-alt" class="adm-input" type="text" maxlength="200" value="' + esc(fi ? fi.alt || "" : "") + '" placeholder="Describe the image for accessibility"></div>' +
      "</div>" +

      '<div class="adm-card adm-panel">' +
      "<h2>Search &amp; social (SEO)</h2>" +
      '<div class="adm-field"><label for="f-seo-title">SEO title</label><input id="f-seo-title" class="adm-input" type="text" maxlength="200" value="' + esc(ed.seo.title) + '" placeholder="Defaults to the post title"><div class="adm-counter" id="seo-title-count"></div></div>' +
      '<div class="adm-field"><label for="f-seo-desc">Meta description</label><textarea id="f-seo-desc" class="adm-textarea" maxlength="320" rows="3" placeholder="Defaults to the excerpt">' + esc(ed.seo.description) + '</textarea><div class="adm-counter" id="seo-desc-count"></div></div>' +
      '<div class="adm-field"><label for="f-og">Social share image</label><div class="adm-row"><input id="f-og" class="adm-input" type="text" value="' + esc(ed.seo.og_image) + '" placeholder="Uses featured image if empty"><button type="button" class="adm-btn adm-btn-sm" data-act="pick-og">Choose</button></div></div>' +
      "</div>" +
      "</div></div>";

    // Populate rich content via DOM (never interpolate post HTML into the page template).
    const editor = document.getElementById("f-editor");
    editor.innerHTML = ed.content_html || "";

    const titleEl = document.getElementById("f-title");
    const slugEl = document.getElementById("f-slug");
    const excerptEl = document.getElementById("f-excerpt");
    const dateEl = document.getElementById("f-date");
    const authorEl = document.getElementById("f-author");
    const catsEl = document.getElementById("f-cats");
    const tagsEl = document.getElementById("f-tags");
    const featAltEl = document.getElementById("f-feat-alt");
    const seoTitleEl = document.getElementById("f-seo-title");
    const seoDescEl = document.getElementById("f-seo-desc");
    const sourceEl = document.getElementById("f-source");

    function updateCounts() {
      const ex = excerptEl.value.length;
      const exc = document.getElementById("excerpt-count");
      exc.textContent = ex + " / 500";
      exc.classList.toggle("over", ex > 500);
      const st = seoTitleEl.value.length;
      const stc = document.getElementById("seo-title-count");
      stc.textContent = st + " / 200" + (st > 60 ? " · aim for 60 or fewer" : "");
      stc.classList.toggle("over", st > 200);
      const sd = seoDescEl.value.length;
      const sdc = document.getElementById("seo-desc-count");
      sdc.textContent = sd + " / 320" + (sd > 160 ? " · aim for 160 or fewer" : "");
      sdc.classList.toggle("over", sd > 320);
      const words = (editor.innerText || "").trim().split(/\s+/).filter(Boolean).length;
      document.getElementById("word-count").textContent = words + " words";
    }
    updateCounts();

    function markDirty() { state.dirty = true; }

    titleEl.addEventListener("input", function () {
      ed.title = titleEl.value;
      markDirty();
      if (!state.slugTouched && !ed.id) {
        const s = slugify(titleEl.value);
        slugEl.value = s;
        ed.slug = s;
      }
    });
    slugEl.addEventListener("input", function () {
      state.slugTouched = true;
      const s = slugEl.value.toLowerCase().replace(/\s+/g, "-");
      if (s !== slugEl.value) slugEl.value = s;
      ed.slug = s;
      markDirty();
      const warn = document.getElementById("slug-warning");
      if (warn) warn.hidden = !(ed.id && isPublished && s !== ed.originalSlug);
    });
    ed.originalSlug = ed.slug;
    excerptEl.addEventListener("input", function () { ed.excerpt = excerptEl.value; markDirty(); updateCounts(); });
    dateEl.addEventListener("input", function () { ed.date = dateEl.value; markDirty(); });
    authorEl.addEventListener("input", function () { ed.author_name = authorEl.value; markDirty(); });
    catsEl.addEventListener("input", function () { markDirty(); });
    tagsEl.addEventListener("input", function () { markDirty(); });
    featAltEl.addEventListener("input", function () {
      if (ed.featured_image) { ed.featured_image.alt = featAltEl.value; markDirty(); }
    });
    seoTitleEl.addEventListener("input", function () { ed.seo.title = seoTitleEl.value; markDirty(); updateCounts(); });
    seoDescEl.addEventListener("input", function () { ed.seo.description = seoDescEl.value; markDirty(); updateCounts(); });
    editor.addEventListener("input", function () { markDirty(); updateCounts(); });
    editor.addEventListener("paste", function (e) {
      // Force plain-text paste so Word/web markup does not sneak into the post.
      if (!e.clipboardData) return;
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      document.execCommand("insertText", false, text);
    });
    sourceEl.addEventListener("input", function () { markDirty(); });

    // Toolbar
    const toolbar = viewEl.querySelector(".adm-toolbar");
    toolbar.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });
    toolbar.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-cmd]");
      if (!btn) return;
      const cmd = btn.getAttribute("data-cmd");
      if (cmd === "source") {
        toggleSource();
        return;
      }
      if (state.sourceMode) {
        toast("Switch back from HTML view to use the toolbar.", true);
        return;
      }
      editor.focus();
      if (cmd === "h2") document.execCommand("formatBlock", false, "h2");
      else if (cmd === "h3") document.execCommand("formatBlock", false, "h3");
      else if (cmd === "p") document.execCommand("formatBlock", false, "p");
      else if (cmd === "bold") document.execCommand("bold", false, null);
      else if (cmd === "italic") document.execCommand("italic", false, null);
      else if (cmd === "ul") document.execCommand("insertUnorderedList", false, null);
      else if (cmd === "ol") document.execCommand("insertOrderedList", false, null);
      else if (cmd === "quote") document.execCommand("formatBlock", false, "blockquote");
      else if (cmd === "code") document.execCommand("formatBlock", false, "pre");
      else if (cmd === "hr") document.execCommand("insertHorizontalRule", false, null);
      else if (cmd === "link") {
        const url = window.prompt("Link URL (https://…, mailto:… or /page/)");
        if (!url) return;
        const clean = url.trim();
        if (!/^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(clean)) { toast("Use a full https:// link, mailto: or a path starting with /.", true); return; }
        document.execCommand("createLink", false, clean);
      } else if (cmd === "image") {
        openPicker("Insert an image", function (item) {
          const alt = item.alt_text || "";
          const html = '<img src="' + esc(item.url) + '" alt="' + esc(alt) + '" loading="lazy">';
          editor.focus();
          document.execCommand("insertHTML", false, html);
          markDirty();
          updateCounts();
        });
      }
      markDirty();
      updateCounts();
    });

    function toggleSource() {
      const btn = document.getElementById("btn-source");
      if (!state.sourceMode) {
        sourceEl.value = editor.innerHTML;
        sourceEl.hidden = false;
        editor.hidden = true;
        state.sourceMode = true;
        btn.textContent = "Visual editor";
      } else {
        editor.innerHTML = sourceEl.value;
        sourceEl.hidden = true;
        editor.hidden = false;
        state.sourceMode = false;
        btn.textContent = "View HTML";
        updateCounts();
      }
    }

    // Side actions
    viewEl.querySelectorAll("[data-act]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        const act = btn.getAttribute("data-act");
        if (act === "back") {
          if (state.dirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
          state.dirty = false;
          refreshPosts().then(function () { setView("posts", true); }).catch(function (err) { toast(err.message, true); });
        } else if (act === "save-draft") {
          savePost("draft");
        } else if (act === "save-published") {
          if (isPublished && !window.confirm("Update the live post now?")) return;
          savePost("published");
        } else if (act === "unpublish") {
          if (!window.confirm("Move this post back to drafts? It will disappear from the public blog, RSS and sitemap.")) return;
          savePost("draft");
        } else if (act === "preview") {
          previewPost();
        } else if (act === "pick-featured") {
          openPicker("Choose a featured image", function (item) {
            readForm();
            ed.featured_image = { local: item.url, alt: (ed.featured_image && ed.featured_image.alt) || item.alt_text || "", width: null, height: null };
            markDirty();
            renderEditor();
          });
        } else if (act === "clear-featured") {
          readForm();
          ed.featured_image = null;
          markDirty();
          renderEditor();
        } else if (act === "apply-featured-url") {
          const v = document.getElementById("f-feat-url").value.trim();
          if (!/^\/media\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v)) { toast("Use an image URL from the media library, e.g. /media/photo.jpg", true); return; }
          readForm();
          ed.featured_image = { local: v, alt: (ed.featured_image && ed.featured_image.alt) || "", width: null, height: null };
          markDirty();
          renderEditor();
        } else if (act === "pick-og") {
          openPicker("Choose a social share image", function (item) {
            readForm();
            ed.seo.og_image = item.url;
            markDirty();
            renderEditor();
          });
        }
      });
    });

    function readForm() {
      // Sync plain inputs in case a browser did not fire input events.
      ed.title = titleEl.value;
      ed.slug = slugEl.value.trim().toLowerCase();
      ed.excerpt = excerptEl.value;
      ed.date = dateEl.value;
      ed.author_name = authorEl.value;
      ed.categories = catsEl.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      ed.tags = tagsEl.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      ed.seo.title = seoTitleEl.value;
      ed.seo.description = seoDescEl.value;
      if (ed.featured_image) ed.featured_image.alt = featAltEl.value;
      ed.content_html = state.sourceMode ? sourceEl.value : editor.innerHTML;
    }

    function buildPayload(status) {
      readForm();
      return {
        title: ed.title,
        slug: ed.slug,
        excerpt: ed.excerpt,
        content_html: ed.content_html,
        status: status,
        date: ed.date,
        author_name: ed.author_name || "WPFY",
        categories: ed.categories,
        tags: ed.tags,
        featured_image: ed.featured_image,
        seo: { title: ed.seo.title, description: ed.seo.description, og_image: ed.seo.og_image },
      };
    }

    function clientValidate(payload) {
      if (!payload.title.trim()) return "Add a title first.";
      if (payload.title.length > 200) return "Title is too long (200 characters max).";
      if (!SLUG_RE.test(payload.slug)) return "Slug must use lowercase letters, numbers and single hyphens only (no spaces or slashes).";
      if (!payload.date) return "Choose a publish date.";
      if (payload.excerpt.length > 500) return "Excerpt is too long (500 characters max).";
      if (payload.seo.description.length > 320) return "Meta description is too long (320 characters max).";
      return "";
    }

    async function previewPost() {
      const payload = buildPayload(ed.status);
      try {
        const res = await api("/preview", { method: "POST", body: payload });
        openModal("Preview (draft — not public)", '<iframe title="Post preview" sandbox="" srcdoc="' + esc(res.html) + '"></iframe>');
      } catch (err) {
        toast(err.message, true);
      }
    }

    async function savePost(targetStatus) {
      if (state.saving) return;
      const payload = buildPayload(targetStatus);
      const bad = clientValidate(payload);
      if (bad) { toast(bad, true); return; }
      state.saving = true;
      viewEl.querySelectorAll("[data-act='save-draft'],[data-act='save-published'],[data-act='unpublish']").forEach(function (b) { b.disabled = true; });
      try {
        const res = ed.id
          ? await api("/posts/" + ed.id, { method: "PUT", body: payload })
          : await api("/posts", { method: "POST", body: payload });
        state.dirty = false;
        state.saving = false;
        state.editing = editingFromPost(res.post);
        state.editing.originalSlug = res.post.slug;
        state.slugTouched = true;
        state.sourceMode = false;
        await refreshPosts();
        setView("editor", true);
        let msg = targetStatus === "published" ? (res.redirectCreated ? "Published. Redirect created from the old URL." : "Published — live on the site now.") : "Saved as draft.";
        toast(msg);
        if (!ed.id) {
          try { history.replaceState(null, "", "/admin/"); } catch (e) { /* ignore */ }
        }
      } catch (err) {
        state.saving = false;
        state.dirty = true;
        viewEl.querySelectorAll("[data-act='save-draft'],[data-act='save-published'],[data-act='unpublish']").forEach(function (b) { b.disabled = false; });
        toast(err.message, true);
      }
    }
  }

  // ---------- media library ----------
  function renderMedia() {
    const cards = state.media.map(function (m) {
      const isStatic = m.storage === "static";
      return (
        '<div class="adm-card adm-media-card">' +
        '<img src="' + esc(m.url) + '" alt="' + esc(m.alt_text || "") + '" loading="lazy">' +
        '<div class="adm-media-info">' +
        '<span class="adm-pill ' + (isStatic ? "adm-pill-static" : "adm-pill-published") + '">' + (isStatic ? "Bundled" : "Uploaded") + "</span>" +
        '<span class="adm-media-name">' + esc(m.filename) + "</span>" +
        '<span class="adm-media-meta">' + esc(formatBytes(m.size_bytes)) + " · " + esc(String(m.content_type || "").replace("image/", "").toUpperCase()) + "</span>" +
        '<div class="adm-row"><button type="button" class="adm-btn adm-btn-sm" data-med-copy="' + esc(m.url) + '">Copy URL</button>' +
        (isStatic ? "" : '<button type="button" class="adm-btn adm-btn-sm adm-btn-danger" data-med-delete="' + m.id + '" data-med-name="' + esc(m.filename) + '">Delete</button>') +
        "</div></div></div>"
      );
    }).join("");
    viewEl.innerHTML =
      '<div class="adm-page-head"><div><h1>Media</h1><p class="adm-sub">' + state.media.length + " image" + (state.media.length === 1 ? "" : "s") + " · uploads up to 1 MB each</p></div></div>" +
      '<div class="adm-card adm-upload">' +
      '<div class="adm-field"><label for="m-file">Upload an image</label><input id="m-file" class="adm-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"></div>' +
      '<div class="adm-field"><label for="m-alt">Description / alt text (optional)</label><input id="m-alt" class="adm-input" type="text" maxlength="200" placeholder="What is in the image?"></div>' +
      '<button type="button" class="adm-btn adm-btn-primary" id="m-upload">Upload</button>' +
      '<p class="adm-upload-note">JPEG, PNG, WebP, GIF or AVIF, up to 1 MB. Large photos can be resized to about 1600px wide and saved as JPEG or WebP before uploading.</p>' +
      "</div>" +
      (state.media.length ? '<div class="adm-media-grid">' + cards + "</div>" : '<div class="adm-card adm-empty"><h2>No media yet</h2><p>Upload an image to use it in posts.</p></div>');

    const fileEl = document.getElementById("m-file");
    const altEl = document.getElementById("m-alt");
    const uploadBtn = document.getElementById("m-upload");
    uploadBtn.addEventListener("click", async function () {
      const file = fileEl.files && fileEl.files[0];
      const bad = validateFile(file);
      if (bad) { toast(bad, true); return; }
      if (state.uploading) return;
      state.uploading = true;
      uploadBtn.disabled = true;
      uploadBtn.textContent = "Uploading…";
      try {
        await uploadFile(file, altEl.value.trim());
        await refreshMedia();
        toast("Image uploaded");
        renderMedia();
      } catch (err) {
        toast(err.message, true);
      } finally {
        state.uploading = false;
      }
    });
  }

  viewEl.addEventListener("click", async function (e) {
    const copyBtn = e.target.closest("[data-med-copy]");
    if (copyBtn) {
      const url = location.origin + copyBtn.getAttribute("data-med-copy");
      try {
        await navigator.clipboard.writeText(url);
        toast("URL copied: " + url);
      } catch (err) {
        window.prompt("Copy this URL:", url);
      }
      return;
    }
    const delBtn = e.target.closest("[data-med-delete]");
    if (delBtn) {
      const id = Number(delBtn.getAttribute("data-med-delete"));
      const name = delBtn.getAttribute("data-med-name");
      if (!window.confirm('Delete "' + name + '" from the media library?\n\nPosts already using it will show a broken image.')) return;
      try {
        await api("/media/" + id, { method: "DELETE" });
        await refreshMedia();
        toast("Image deleted");
        renderMedia();
      } catch (err) {
        if (err.status === 409 && err.data && err.data.inUse) {
          if (!window.confirm(err.message + "\n\nDelete it anyway?")) return;
          try {
            await api("/media/" + id + "?force=1", { method: "DELETE" });
            await refreshMedia();
            toast("Image deleted");
            renderMedia();
          } catch (err2) {
            toast(err2.message, true);
          }
        } else {
          toast(err.message, true);
        }
      }
    }
  });

  // ---------- media picker ----------
  async function openPicker(title, onPick) {
    let items = [];
    try {
      const res = await api("/media");
      items = res.media || [];
    } catch (err) {
      toast(err.message, true);
      return;
    }
    const body =
      '<div class="adm-upload" style="padding:0 0 14px;margin-bottom:14px;border-bottom:1px solid var(--adm-border);display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<input type="file" id="pick-file" class="adm-input" style="max-width:280px" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" aria-label="Upload a new image">' +
      '<button type="button" class="adm-btn" id="pick-upload">Upload &amp; use</button>' +
      '<span class="adm-muted">Up to 1 MB</span></div>' +
      (items.length
        ? '<div class="adm-picker-grid">' + items.map(function (m) {
            return '<button type="button" class="adm-picker-item" data-pick-id="' + m.id + '"><img src="' + esc(m.url) + '" alt="' + esc(m.alt_text || "") + '" loading="lazy"><span>' + esc(m.filename) + "</span></button>";
          }).join("") + "</div>"
        : '<p class="adm-muted">No images yet. Upload one above.</p>');
    openModal(title, body);
    const bodyEl = document.getElementById("adm-modal-body");
    const pickFileEl = document.getElementById("pick-file");
    const pickUploadBtn = document.getElementById("pick-upload");
    bodyEl.addEventListener("click", function (e) {
      const itemBtn = e.target.closest("[data-pick-id]");
      if (!itemBtn) return;
      const id = Number(itemBtn.getAttribute("data-pick-id"));
      const item = items.find(function (m) { return m.id === id; });
      if (item) { closeModal(); onPick(item); }
    });
    pickUploadBtn.addEventListener("click", async function () {
      const file = pickFileEl.files && pickFileEl.files[0];
      const bad = validateFile(file);
      if (bad) { toast(bad, true); return; }
      pickUploadBtn.disabled = true;
      pickUploadBtn.textContent = "Uploading…";
      try {
        const item = await uploadFile(file, "");
        await refreshMedia();
        closeModal();
        onPick(item);
        toast("Image uploaded");
      } catch (err) {
        pickUploadBtn.disabled = false;
        pickUploadBtn.textContent = "Upload & use";
        toast(err.message, true);
      }
    });
  }

  window.addEventListener("beforeunload", function (e) {
    if (state.dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  boot();
})();
