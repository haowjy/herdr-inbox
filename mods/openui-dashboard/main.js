import { View, div, image, svg } from "gpui-kit";
import { InputState, ScrollHandle, TextView, Textarea, TextareaState } from "gpui-base";
import { appHome, checking, closeOverlay, focused, layout, openOverlay, panes, props, run, spaces, theme } from "herdr";
import { coordinator } from "./coordinator.js";
import { formatDuration, parentPageId, parseDashboardLink, parsePageId } from "./core.js";
import { windowFrame, windowSize } from "./window-frame.js";
import { RADIUS, TYPE, renderOpenUI } from "./openui-herdr-js/index.js";

function appIcon(program, size, t) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(t.foreground)
    : image(program.icon).size(size).flex_none();
}

function modIcon(name, size, color) {
  const el = svg(`mods/openui-dashboard/icons/${name}.svg`).size(size).flex_none();
  return color ? el.text_color(color) : el;
}

function iconBtn(id, icon, tip, onClick, t, { iconSize = 14, color = t.muted, hoverBg = t.hover } = {}) {
  return div()
    .id(id)
    .w(22)
    .h(22)
    .flex_none()
    .rounded(RADIUS.sm)
    .flex()
    .items_center()
    .justify_center()
    .cursor_pointer()
    .hover((s) => s.bg(hoverBg))
    .tooltip(tip)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => {
      cx.stop_propagation();
      onClick(e, cx);
    })
    .child(modIcon(icon, iconSize, color));
}

function noticeBanner(text, { bg, border, color }) {
  return div()
    .px(10)
    .py(6)
    .rounded(RADIUS.md)
    .bg(bg)
    .border_1()
    .border_color(border)
    .text_size(TYPE.xs)
    .text_color(color)
    .child(text);
}

function statusMark(status, ended, t) {
  if (ended) {
    return div().w(14).flex_none().flex().items_center().justify_center().child(
      div().size(6).rounded_full().bg(t.dim)
    );
  }
  if (status === "blocked") {
    return div()
      .h(18)
      .px(5)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(RADIUS.sm)
      .bg(t.blocked + "26")
      .text_color(t.blocked)
      .text_size(TYPE.xs)
      .font_semibold()
      .child("Needs you");
  }
  const slot = div().w(14).flex_none().flex().items_center().justify_center();
  if (status === "working") {
    return slot.child(
      svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900)
    );
  }
  if (status === "idle") {
    return slot.child(div().size(7).rounded_full().border(1.5).border_color(t.idle ?? t.dim));
  }
  if (status === "done") {
    return slot.child(div().size(7).rounded_full().bg(t.done));
  }
  return slot;
}

function statusColor(status, t) {
  switch (status) {
    case "blocked": return t.blocked;
    case "done": return t.done;
    case "working": return t.working;
    case "idle": return t.idle;
    default: return t.dim;
  }
}

function shortAge(ts) {
  return ts ? formatDuration(Math.max(0, Date.now() - ts), { subMinute: "<1m" }) : "";
}

function statusLabel(page) {
  if (page.ended) return "ended";
  if (!page.status) return "live";
  const age = page.since != null ? shortAge(page.since) : "";
  return age ? `${page.status} ${age}` : page.status;
}

const SIDEBAR_HEADER_PX = 32;
const SIDEBAR_SIZE_KEY = "openui-dashboard.sidebar-size";

function findLayoutNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  if (Array.isArray(node.children)) {
    for (const c of node.children) {
      const hit = findLayoutNode(c, id);
      if (hit) return hit;
    }
  }
  return null;
}

function toggleSidebarCollapse() {
  const node = findLayoutNode(layout(), "dashboards");
  if (!node) return;
  if (node.size?.px === SIDEBAR_HEADER_PX) {
    let saved = { weight: 1 };
    try {
      saved = JSON.parse(localStorage.getItem(SIDEBAR_SIZE_KEY) ?? '{"weight":1}');
    } catch {}
    run("layout.resize", { id: node.id, ...saved });
  } else {
    try {
      localStorage.setItem(SIDEBAR_SIZE_KEY, JSON.stringify(node.size ?? { weight: 1 }));
    } catch {}
    run("layout.resize", { id: node.id, px: SIDEBAR_HEADER_PX });
  }
}

// A rendered image's click: pop it out in a floating window to fit, zoom and pan
// (render's "image" mode). One window: opening another image replaces it in place.
const IMAGE_WINDOW = "openui-dashboard-image";
let lbOpenSeq = 0;
function openImageLightbox(src, alt, gallery = null) {
  openOverlay({
    mod: "openui-dashboard",
    kind: "window",
    key: IMAGE_WINDOW,
    props: { mode: "image", src, alt, gallery, openSeq: `${Date.now()}-${++lbOpenSeq}` },
  });
}

// The note box and each answer's details box swap in the same composer slot,
// so they share a size: switching between them must not move the composer.
const COMPOSER_ROWS = { min: 2, max: 6 };
// The open answers dock shows six rows, then scrolls. Its list gets an exact
// height: overflow_y_scrollbar wraps the list, so a max_h never limits the
// part that scrolls.
const DOCK_ROWS = 6;
const DOCK_ROW_H = 29; // 28 px row + 1 px gap

// Floating windows this mod opens, by render mode: their window key and sizes.
const WINDOWS = {
  window: { key: "openui-dashboard", size: { w: 940, h: 640 }, min: { w: 540, h: 360 } },
  image: { key: IMAGE_WINDOW, size: { w: 1100, h: 760 }, min: { w: 360, h: 260 } },
};

export default class OpenUIDashboard extends View {
  init(_props, cx) {
    this.cx = cx;
    this.alive = true;
    this.copied = false;
    this.copiedSeq = 0;
    this.copiedAnswers = false;
    this.copiedAnswersSeq = 0;
    this.selectedPageId = null;
    this.scope = "this"; // "this" | "all" in floating window
    this.expandedEarlier = new Set();
    // A floating window's frame (see window-frame.js); null for panes and the sidebar.
    const p = props() ?? {};
    const win = WINDOWS[p.mode ?? (p.page ? "page" : "window")];
    if (win && p.overlay) {
      this.key = win.key;
      this.frameMin = win.min;
      this.frame = windowSize(win.key, win.size, win.min);
      this.resize = null;
    }
    if (p.mode === "image") {
      // A window overlay doesn't take the keyboard on open; focus it so Esc closes it.
      this.lbFocus = cx.focus_handle();
      cx.spawn(async (taskCx) => {
        await taskCx.sleep(0);
        this.lbFocus.focus();
      });
    }
    // View-owned GPUI text editors (both composer and Form inputs) so closing
    // another view never releases an entity this view still renders.
    this.textStates = new Map(); // key -> { state, resetSeq? }
    this.focusedTextKeys = new Set();
    this.pendingText = new Set();
    this.pendingFieldSpecs = new Map();
    this.focusHandles = new Map(); // control id -> FocusHandle
    // What the composer writes to, per page: a staged answer's key, or absent for the general note.
    this.composerTarget = new Map();
    this.dockOpen = new Map(); // pageId -> whether the answers dock is open
    this.dockScroll = ScrollHandle.new(); // the open dock's list, to reveal the selected row
    this.pendingFocus = new Set();
    this.focusFlushScheduled = false;
    this.seenFocusIds = null;
    this.focusedModalId = null;
    coordinator.subscribe(cx);

    const initialProps = props() ?? {};
    const initialMode = initialProps.mode ?? (initialProps.page ? "page" : "window");
    const initialPage = coordinator.resolvePageId(initialProps.page, {
      popout: initialMode === "window",
    });
    this.lastPropPage = initialMode === "window" ? initialPage ?? null : null;
    this.ownPaneId = null;
    this.dedupClosing = false;
    this.panesBeforeMount =
      initialMode === "page" && !initialProps.overlay && !checking()
        ? new Set((panes() ?? []).filter((p) => p.mod === "openui-dashboard").map((p) => p.pane))
        : null;
    if (initialMode === "window" && initialPage) {
      this.selectInWindow(initialPage);
    }
    if (initialPage && !checking()) {
      this.createComposerState(initialPage);
    }

    // Each view awaits coordinator changes on its own spawned taskCx so
    // taskCx.notify() reliably redraws THIS copy when another copy merges a patch.
    if (!checking()) {
      cx.spawn(async (taskCx) => {
        let ver = coordinator.version;
        while (this.alive) {
          ver = await coordinator.waitForChange(ver);
          if (!this.alive) break;
          for (const [key, entry] of [...this.textStates.entries()]) {
            const p = coordinator.pages.get(entry.pageId);
            if (!p) {
              this.textStates.delete(key);
              continue;
            }
            if (entry.isDetails) {
              // Evict once unstaged and cleared (e.g. after Send, Clear, or control removal).
              if (!p.staged.has(entry.ctrlKey) && !p.details.has(entry.ctrlKey)) {
                this.textStates.delete(key);
                continue;
              }
              // Send, Clear, or another view changed details; mirror that.
              const want = p.details.get(entry.ctrlKey) ?? "";
              try {
                if (entry.state.value() !== want) entry.state.set_value(want);
              } catch {
                this.textStates.delete(key);
              }
              continue;
            }
            if (!entry.isComposer) continue;
            if ((p.composerResetSeq ?? 0) !== entry.resetSeq) {
              entry.resetSeq = p.composerResetSeq ?? 0;
              try {
                entry.state.set_value(p.composerNote ?? "");
              } catch {
                this.textStates.delete(key);
              }
            }
          }
          taskCx.notify();
        }
      });
    }
  }

  selectInWindow(pageId) {
    this.selectedPageId = pageId;
    this.copiedAnswers = false;
    this.copiedAnswersSeq += 1;
    const target = coordinator.pages.get(pageId);
    const activeSpace = focused()?.space ?? (spaces() ?? []).find((s) => s.active)?.id ?? null;
    if (target && activeSpace && target.space !== activeSpace) {
      this.scope = "all";
    }
  }

  createComposerState(pageId) {
    const key = `composer::${pageId}`;
    if (!pageId || this.textStates.has(key)) return;
    const page = coordinator.pages.get(pageId);
    const state = TextareaState.new({
      placeholder: "Add context, follow-up questions, or a note for this agent…",
      value: page?.composerNote ?? "",
      rows: COMPOSER_ROWS.min,
    });
    state.set_auto_grow(COMPOSER_ROWS.min, COMPOSER_ROWS.max);
    state.set_soft_wrap(true);
    state.on("change", () => {
      coordinator.setComposerNote(pageId, state.value());
    });
    this.textStates.set(key, {
      state,
      isComposer: true,
      pageId,
      resetSeq: page?.composerResetSeq ?? 0,
    });
  }

  getViewComposerState(pageId) {
    if (!pageId || checking()) return null;
    const key = `composer::${pageId}`;
    const existing = this.textStates.get(key);
    if (existing) return existing.state;
    if (!this.pendingText.has(key) && this.cx) {
      this.pendingText.add(key);
      this.cx.spawn(async (taskCx) => {
        await taskCx.sleep(0);
        this.pendingText.delete(key);
        if (!this.alive) return;
        this.createComposerState(pageId);
        taskCx.notify();
      });
    }
    return null;
  }

  getViewFieldState(pageId, formKey, fieldName, spec) {
    if (!pageId || !formKey || !fieldName || checking()) return null;
    const key = `field::${pageId}::${formKey}::${fieldName}`;
    const wantKind = spec?.kind === "textarea" ? "textarea" : "input";
    const wantMasked = wantKind === "input" && spec?.type === "password";
    const wantStep = wantKind === "input" && spec?.type === "number" ? 1 : null;
    const wantRows = wantKind === "textarea" ? spec?.rows ?? 3 : null;
    const existing = this.textStates.get(key);
    if (existing) {
      if (existing.kind !== wantKind) {
        this.textStates.delete(key);
        this.focusedTextKeys.delete(key);
        try {
          existing.state.release?.();
        } catch {}
      } else {
        existing.onChange = spec?.onChange ?? null;
        existing.numeric = Boolean(spec?.numeric);
        if (wantKind === "input") {
          if (existing.masked !== wantMasked) {
            existing.state.set_masked?.(wantMasked);
            existing.masked = wantMasked;
          }
          if (existing.step !== wantStep) {
            existing.state.set_step?.(wantStep);
            existing.step = wantStep;
          }
        } else if (existing.rows !== wantRows) {
          existing.state.set_rows?.(wantRows);
          existing.rows = wantRows;
        }
        return existing.state;
      }
    }
    this.pendingFieldSpecs.set(key, spec ?? {});
    if (!this.pendingText.has(key) && this.cx) {
      this.pendingText.add(key);
      this.cx.spawn(async (taskCx) => {
        await taskCx.sleep(0);
        this.pendingText.delete(key);
        const latestSpec = this.pendingFieldSpecs.get(key) ?? spec ?? {};
        this.pendingFieldSpecs.delete(key);
        if (!this.alive || this.textStates.has(key)) return;
        const kind = latestSpec.kind === "textarea" ? "textarea" : "input";
        const masked = kind === "input" && latestSpec.type === "password";
        const step = kind === "input" && latestSpec.type === "number" ? 1 : null;
        const rows = kind === "textarea" ? latestSpec.rows ?? 3 : null;
        const page = coordinator.pages.get(pageId);
        const rawInitial = coordinator.getFormField(page, formKey, fieldName, latestSpec.value ?? "");
        const initial = typeof rawInitial === "string" ? rawInitial : String(latestSpec.value ?? "");
        const state =
          kind === "textarea"
            ? TextareaState.new({
                placeholder: String(latestSpec.placeholder ?? ""),
                value: initial,
                rows,
              })
            : InputState.new({
                placeholder: String(latestSpec.placeholder ?? ""),
                value: initial,
              });
        if (kind === "input") {
          if (masked) state.set_masked(true);
          if (step != null) state.set_step(step);
        }
        const entry = {
          state,
          kind,
          masked,
          step,
          rows,
          isComposer: false,
          pageId,
          formKey,
          fieldName,
          onChange: latestSpec.onChange ?? null,
          numeric: Boolean(latestSpec.numeric),
        };
        state.on("change", () => {
          let val = state.value();
          if (entry.numeric) {
            let clean = "";
            let hasDot = false;
            for (let i = 0; i < val.length; i++) {
              const ch = val[i];
              if (ch >= "0" && ch <= "9") clean += ch;
              else if (ch === "-" && clean.length === 0) clean += ch;
              else if (ch === "." && !hasDot) {
                clean += ch;
                hasDot = true;
              }
            }
            if (clean !== val) {
              state.set_value(clean);
              val = clean;
            }
          }
          if (entry.onChange) entry.onChange(val);
          else this.setViewFormField(pageId, formKey, fieldName, val, { focusComposer: false });
        });
        state.on("focus", (_e, evCx) => {
          this.focusedTextKeys.add(key);
          evCx?.notify();
        });
        state.on("blur", (_e, evCx) => {
          this.focusedTextKeys.delete(key);
          evCx?.notify();
        });
        this.textStates.set(key, entry);
        taskCx.notify();
      });
    }
    return null;
  }

  // Keyboard focus for an OpenUI control. Keys only reach an element that
  // tracks a FocusHandle, and cx.focus_handle() throws inside render(), so
  // missing handles are batched and created once after render finishes.
  getViewFocusHandle(id) {
    if (!id || checking()) return null;
    this.seenFocusIds?.add(id);
    const existing = this.focusHandles.get(id);
    if (existing) return existing;
    if (this.cx && !this.pendingFocus.has(id)) {
      this.pendingFocus.add(id);
      if (!this.focusFlushScheduled) {
        this.focusFlushScheduled = true;
        this.cx.spawn(async (taskCx) => {
          await taskCx.sleep(0);
          this.focusFlushScheduled = false;
          if (!this.alive) return;
          if (this.pendingFocus.size === 0) return;
          for (const pendingId of this.pendingFocus) {
            if (!this.focusHandles.has(pendingId)) {
              this.focusHandles.set(pendingId, taskCx.focus_handle());
            }
          }
          this.pendingFocus.clear();
          taskCx.notify();
        });
      }
    }
    return null;
  }

  pruneFocusHandles(seenIds) {
    for (const id of [...this.focusHandles.keys()]) {
      if (!seenIds.has(id)) this.focusHandles.delete(id);
    }
    for (const id of [...this.pendingFocus]) {
      if (!seenIds.has(id)) this.pendingFocus.delete(id);
    }
  }

  // Release native text handles for removed standalone fields or patched forms so
  // removed fields cannot reappear with stale text and old handles do not leak.
  prunePageTextStates(page) {
    if (!page?.pageId) return;
    const validControls = new Set((page.analysis?.controls ?? []).map((c) => c.key));
    const standalone = page.analysis?.standaloneTextFields;
    for (const [key, entry] of [...this.textStates.entries()]) {
      if (entry.isComposer || entry.isDetails || entry.pageId !== page.pageId) continue;
      const fk = entry.formKey ?? "";
      let keep = true;
      if (fk.startsWith("stmt:")) {
        keep = Boolean(standalone?.get(fk)?.has(entry.fieldName));
      } else if (fk.includes("#") && fk.includes("@")) {
        keep = validControls.has(fk);
      }
      if (!keep) {
        this.textStates.delete(key);
        this.focusedTextKeys.delete(key);
        try {
          entry.state.release?.();
        } catch {}
      }
    }
  }

  // Single view-owned edit path for both native text fields and renderer
  // callbacks: stages the field/form and points the composer at its details.
  // A question's pick also gives the details box the keyboard; a form field or
  // native text edit keeps keyboard focus where the person is typing.
  setViewFormField(pageId, formKey, fieldName, value, { focusComposer = true } = {}) {
    coordinator.setFormField(pageId, formKey, fieldName, value);
    const cur = coordinator.pages.get(pageId);
    if (cur?.staged.has(formKey)) {
      const question = focusComposer && Boolean(cur.analysis.choiceMeta?.has(formKey));
      this.targetComposer(pageId, formKey, { focus: question });
    }
  }

  // Points the composer at a staged answer's details (or the general note when
  // ctrlKey is null) and, unless `focus` is false, gives it the keyboard. Called from clicks, so the
  // details box can be created on the spot.
  targetComposer(pageId, ctrlKey, { focus = true } = {}) {
    if (ctrlKey) this.composerTarget.set(pageId, ctrlKey);
    else this.composerTarget.delete(pageId);
    this.revealDockRow(pageId);
    if (!focus) {
      this.getViewDetailsState(pageId, ctrlKey, true);
      this.cx?.notify();
      return;
    }
    const state = ctrlKey
      ? this.getViewDetailsState(pageId, ctrlKey, true)
      : this.textStates.get(`composer::${pageId}`)?.state;
    state?.focus();
    this.cx?.notify();
  }

  // Scrolls the open answers dock to the row the composer writes to (the
  // Note row is last). The request runs after the next layout.
  revealDockRow(pageId) {
    const page = coordinator.pages.get(pageId);
    if (!page || !this.dockOpen.get(pageId)) return;
    const keys = coordinator.stagedInPageOrder(page).map(([k]) => k);
    const target = this.composerTarget.get(pageId);
    const idx = target ? keys.indexOf(target) : keys.length;
    this.dockScroll.scroll_to_item(idx < 0 ? keys.length : idx);
  }

  // One details box per staged answer; the composer shows the selected one. Created
  // now when called from a click (so focus lands on the first pick), else after
  // render finishes so TextareaState.new never runs inside render().
  getViewDetailsState(pageId, ctrlKey, createNow = false) {
    if (!pageId || !ctrlKey || checking()) return null;
    const key = `details::${pageId}::${ctrlKey}`;
    const labelOf = (page) =>
      String(page?.staged.get(ctrlKey)?.label ?? "").split("\n")[0].trim();
    const label = labelOf(coordinator.pages.get(pageId));
    const existing = this.textStates.get(key);
    // TextareaState's placeholder is fixed at creation; recreate when the
    // control's staged option changes so the placeholder matches the pick.
    if (existing && existing.label === label) return existing.state;
    const create = () => {
      if (!this.alive) return;
      const page = coordinator.pages.get(pageId);
      const curLabel = labelOf(page);
      const cur = this.textStates.get(key);
      if (cur && cur.label === curLabel) return;
      const state = TextareaState.new({
        placeholder: curLabel ? `Details for “${curLabel}”…` : "Details for this answer…",
        value: page?.details.get(ctrlKey) ?? "",
        rows: COMPOSER_ROWS.min,
      });
      state.set_auto_grow(COMPOSER_ROWS.min, COMPOSER_ROWS.max);
      state.set_soft_wrap(true);
      state.on("change", () => coordinator.setAnswerDetails(pageId, ctrlKey, state.value()));
      this.textStates.set(key, { state, isDetails: true, pageId, ctrlKey, label: curLabel });
    };
    if (createNow) {
      create();
      return this.textStates.get(key)?.state ?? null;
    }
    if (!this.pendingText.has(key) && this.cx) {
      this.pendingText.add(key);
      this.cx.spawn(async (taskCx) => {
        await taskCx.sleep(0);
        this.pendingText.delete(key);
        create();
        taskCx.notify();
      });
    }
    return existing?.state ?? null;
  }

  async close() {
    this.alive = false;
    this.textStates.clear();
    this.focusHandles.clear();
    this.pendingFocus.clear();
    this.dockScroll.release();
    coordinator.releasePagePane(this, this.ownPaneId);
    coordinator.showPage(this, null, { immediate: true });
    coordinator.unsubscribe(this.cx);
  }

  render(cx) {
    this.shownPage = null; // set by renderPageView
    const el = this.renderMode(cx);
    if (!checking()) coordinator.showPage(this, this.shownPage);
    return el;
  }

  renderMode(cx) {
    this.renderCx = cx;
    const p = props() ?? {};
    const mode = p.mode ?? (p.page ? "page" : "window");
    if (mode === "sidebar") return this.renderSidebar();
    if (mode === "menu") return this.renderContextMenu(p.page, p.overlay);
    if (mode === "image") {
      return this.renderImageLightbox(p.src, p.alt, p.overlay, p.gallery ?? null, p.openSeq ?? null);
    }
    if (mode === "page") {
      const resolvedPage = coordinator.resolvePageId(p.page);
      if (!p.overlay && !checking() && resolvedPage && !this.ownPaneId && !this.dedupClosing) {
        const adopted = coordinator.adoptPagePane(this, resolvedPage, {
          panesBeforeMount: this.panesBeforeMount,
          isSplit: Boolean(p.split),
        });
        if (adopted?.duplicate) {
          this.dedupClosing = true;
          this.panesBeforeMount = null;
        } else if (adopted?.paneId) {
          this.ownPaneId = adopted.paneId;
          this.panesBeforeMount = null;
        }
      }
      return this.renderPageView(resolvedPage, {
        split: Boolean(p.split),
        overlay: p.overlay ?? null,
        inWindow: false,
      });
    }
    return this.renderWindow();
  }

  renderImageLightbox(rawSrc, rawAlt, overlayId, gallery = null, openSeq = null) {
    const t = theme();
    const galleryItems = Array.isArray(gallery?.images) && gallery.images.length > 0 ? gallery.images : null;
    const isGallery = Boolean(galleryItems && galleryItems.length > 1);
    if (isGallery) {
      const galKey = `${openSeq ?? ""}|${Number(gallery?.index) || 0}|${galleryItems.map((i) => i?.src || "").join("|")}`;
      if (this.lbGalleryKey !== galKey) {
        this.lbGalleryKey = galKey;
        this.lbIndex = Math.max(0, Math.min(galleryItems.length - 1, Number(gallery?.index) || 0));
        this.lbScale = null;
        this.lbDrag = null;
      }
    } else if (this.lbGalleryKey != null) {
      this.lbGalleryKey = null;
      this.lbIndex = 0;
      this.lbScale = null;
      this.lbDrag = null;
    }
    const activeIdx = isGallery ? Math.max(0, Math.min(galleryItems.length - 1, this.lbIndex ?? 0)) : 0;
    const activeItem = isGallery ? galleryItems[activeIdx] : null;
    const src = activeItem ? activeItem.src : rawSrc;
    const alt = activeItem ? activeItem.alt : rawAlt;
    const title = isGallery
      ? `All Photos${alt ? ` — ${String(alt).trim()}` : ""} (${activeIdx + 1}/${galleryItems.length})`
      : String(alt ?? "").trim() || "Image preview";
    const selectIdx = (nextIdx, cx) => {
      if (!isGallery) return;
      const clamped = (nextIdx + galleryItems.length) % galleryItems.length;
      this.lbIndex = clamped;
      this.lbScale = null;
      this.lbDrag = null;
      cx.notify();
    };
    const dims = coordinator.getImageDimensions(src);
    const size = this.lbSize ?? null;
    const fitScale = () => {
      if (!size || !dims) return 1;
      return Math.min((size.width - 32) / dims.w, (size.height - 32) / dims.h, 2);
    };
    const scale = this.lbScale ?? fitScale();
    if (size && dims && this.lbScale == null) {
      this.lbX = (size.width - dims.w * scale) / 2;
      this.lbY = (size.height - dims.h * scale) / 2;
    }
    const zoomBy = (factor, at, cx) => {
      if (!size || !dims) return;
      const old = this.lbScale ?? fitScale();
      const next = Math.min(8, Math.max(0.15, old * factor));
      const c = at ?? { x: size.width / 2, y: size.height / 2 };
      if (this.lbScale == null) {
        this.lbX = (size.width - dims.w * old) / 2;
        this.lbY = (size.height - dims.h * old) / 2;
      }
      this.lbX = c.x - (c.x - (this.lbX ?? 0)) * (next / old);
      this.lbY = c.y - (c.y - (this.lbY ?? 0)) * (next / old);
      this.lbScale = next;
      cx.notify();
    };
    const btn = (id, label, onClick) =>
      div()
        .id(id)
        .px(7)
        .py(3)
        .rounded(RADIUS.sm)
        .bg(t.raised)
        .hover((s) => s.bg(t.hover))
        .text_size(TYPE.xs)
        .text_color(t.foreground)
        .cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(onClick)
        .child(label);

    const close = () => {
      if (overlayId) closeOverlay(overlayId);
    };
    const view = div()
      .id("lightbox")
      .track_focus(this.lbFocus)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          close();
        } else if (isGallery && e.key === "left") {
          cx.stop_propagation();
          selectIdx(activeIdx - 1, cx);
        } else if (isGallery && e.key === "right") {
          cx.stop_propagation();
          selectIdx(activeIdx + 1, cx);
        }
      })
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .rounded(RADIUS.lg)
      .overflow_hidden()
      .flex()
      .flex_col()
      .child(
        // The title bar is where the window drags from: nothing on it but its
        // buttons stops the press.
        div()
          .h(38)
          .px(12)
          .flex_none()
          .bg(t.chrome)
          .border_b_1()
          .border_color(t.border)
          .flex()
          .flex_row()
          .items_center()
          .gap(6)
          .child(
            div()
              .min_w(0)
              .flex_1()
              .text_size(TYPE.sm)
              .font_semibold()
              .text_color(t.foreground)
              .truncate()
              .child(title)
          )
          .when(Boolean(dims), (el) =>
            el
              .child(btn("lb-out", "−", (_e, cx) => zoomBy(1 / 1.25, null, cx)))
              .child(
                div()
                  .w(42)
                  .text_center()
                  .text_size(TYPE.xs)
                  .text_color(t.muted)
                  .child(`${Math.round(scale * 100)}%`)
              )
              .child(btn("lb-in", "+", (_e, cx) => zoomBy(1.25, null, cx)))
              .child(
                btn("lb-fit", "Fit", (_e, cx) => {
                  this.lbScale = null;
                  cx.notify();
                })
              )
          )
          .child(
            div()
              .id("lightbox-close")
              .px(8)
              .py(3)
              .rounded(RADIUS.md)
              .text_size(TYPE.sm)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Close (Esc)")
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(close)
              .child("✕")
          )
      )
      .child(
        div()
          .id("lb-canvas")
          .flex_1()
          .min_h(0)
          .relative()
          .overflow_hidden()
          .bg(t.canvas || t.background)
          .on_size_change((s, cx) => {
            this.lbSize = s;
            cx.notify();
          })
          .on_mouse_down("left", (e, cx) => {
            if (!dims) return;
            cx.stop_propagation();
            this.lbDrag = { x: e.position.x - (this.lbX ?? 0), y: e.position.y - (this.lbY ?? 0) };
            cx.notify();
          })
          .on_mouse_up("left", (_e, cx) => {
            this.lbDrag = null;
            cx.notify();
          })
          .on_mouse_move((e, cx) => {
            if (!this.lbDrag) return;
            // Released outside the canvas: its mouse up never came here.
            if (e.pressed_button !== "left") {
              this.lbDrag = null;
              return;
            }
            if (this.lbScale == null) this.lbScale = scale;
            this.lbX = e.position.x - this.lbDrag.x;
            this.lbY = e.position.y - this.lbDrag.y;
            cx.notify();
          })
          .on_scroll_wheel((e, cx) => {
            if (!dims) return;
            if (e.modifiers.platform || e.modifiers.control) {
              zoomBy(Math.exp(e.delta.y / 300), e.local_position, cx); // wheel up zooms in
              return;
            }
            if (this.lbScale == null) this.lbScale = scale;
            this.lbX = (this.lbX ?? 0) + e.delta.x;
            this.lbY = (this.lbY ?? 0) + e.delta.y;
            cx.notify();
          })
          .on_pinch((e, cx) => zoomBy(1 + e.delta, e.local_position, cx))
          .child(
            !src
              ? div().size_full().flex().items_center().justify_center().text_size(TYPE.sm).text_color(t.muted).child("Image unavailable.")
              : dims && size
                ? image(src)
                    .absolute()
                    .left(this.lbX ?? 0)
                    .top(this.lbY ?? 0)
                    .w(dims.w * scale)
                    .h(dims.h * scale)
                : div().size_full().p(16).flex().items_center().justify_center().child(image(src).size_full())
          )
      )
      .when(isGallery, (el) =>
        el.child(
          div()
            .h(96)
            .flex_none()
            .px(12)
            .py(10)
            .bg(t.chrome)
            .border_t_1()
            .border_color(t.border)
            .flex()
            .flex_row()
            .items_center()
            .gap(8)
            .child(
              div()
                .id("lb-prev")
                .w(28)
                .h(28)
                .flex_none()
                .rounded(RADIUS.sm)
                .bg(t.raised)
                .border_1()
                .border_color(t.border)
                .flex()
                .items_center()
                .justify_center()
                .text_size(TYPE.md)
                .text_color(t.foreground)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => selectIdx(activeIdx - 1, cx))
                .child("‹")
            )
            .child(
              div()
                .id("lb-thumbs")
                .flex_1()
                .min_w(0)
                .h_full()
                .overflow_x_scroll()
                .flex()
                .flex_row()
                .items_center()
                .gap(8)
                .children(
                  galleryItems.map((item, idx) => {
                    const isActive = idx === activeIdx;
                    return div()
                      .id(`lb-thumb-${idx}`)
                      .w(104)
                      .h(72)
                      .flex_none()
                      .rounded(RADIUS.sm)
                      .overflow_hidden()
                      .bg(t.canvas || t.background)
                      [isActive ? "border_2" : "border_1"]()
                      .border_color(isActive ? t.accent : t.border)
                      .opacity(isActive ? 1 : 0.65)
                      .hover((s) => s.opacity(1))
                      .cursor_pointer()
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => selectIdx(idx, cx))
                      .child(item?.src ? image(item.src).size_full() : div().size_full());
                  })
                )
            )
            .child(
              div()
                .id("lb-next")
                .w(28)
                .h(28)
                .flex_none()
                .rounded(RADIUS.sm)
                .bg(t.raised)
                .border_1()
                .border_color(t.border)
                .flex()
                .items_center()
                .justify_center()
                .text_size(TYPE.md)
                .text_color(t.foreground)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => selectIdx(activeIdx + 1, cx))
                .child("›")
            )
        )
      );
    return this.frame ? windowFrame(view, this, this.frameMin) : view;
  }

  renderContextMenu(pageId, overlayId) {
    const t = theme();
    const page = pageId ? coordinator.pages.get(pageId) : null;
    const close = () => {
      if (overlayId) closeOverlay(overlayId);
    };

    const menuItem = (id, iconName, label, onRun, opts = {}) =>
      div()
        .id(id)
        .h(28)
        .px(10)
        .gap(8)
        .rounded(RADIUS.sm)
        .flex()
        .flex_row()
        .items_center()
        .text_size(TYPE.sm)
        .text_color(opts.danger ? t.blocked : t.foreground)
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          close();
          onRun(cx);
        })
        .child(modIcon(iconName, 14, opts.danger ? t.blocked : t.muted))
        .child(label);

    const menu = div()
      .flex()
      .flex_col()
      .size_full()
      .p(4)
      .gap(2)
      .rounded(RADIUS.lg)
      .bg(t.popover ?? t.surface)
      .border_1()
      .border_color(t.border);

    if (!page) {
      return menu.child(
        div().px(10).py(6).text_size(TYPE.sm).text_color(t.muted).child("Page unavailable")
      );
    }

    if (!page.ended && page.ownPane) {
      menu.child(
        menuItem("ctx-split", "split", "Open beside agent", (cx) => {
          coordinator.splitBesideAgent(page.pageId, cx);
        })
      );
    }
    menu.child(
      menuItem("ctx-tab", "tab", "Open in new tab", () => {
        coordinator.openPageTab(page.pageId);
      })
    );
    menu.child(
      menuItem("ctx-popout", "popout", "Pop out window", () => {
        coordinator.popOutPage(page.pageId, false);
      })
    );
    if (!page.ended && page.isLiveAgent) {
      menu.child(
        menuItem("ctx-agent", "agent", "Go to agent", () => {
          coordinator.focusAgent(page.pageId);
        })
      );
    }
    menu.child(div().h(1).my(2).bg(t.border));
    menu.child(
      menuItem(
        "ctx-dismiss",
        "dismiss",
        "Dismiss page",
        (cx) => {
          cx.spawn(async () => {
            await coordinator.dismissPage(page.pageId);
          });
        },
        { danger: true }
      )
    );

    return menu;
  }

  renderSidebar() {
    const t = theme();
    const groups = coordinator.getGroupedPages(null);
    const totalWaiting = groups.reduce(
      (sum, g) => sum + g.active.filter((p) => p.waitingCount > 0).length,
      0
    );

    const body = div()
      .id("dashboards-sidebar-scroll")
      .flex()
      .flex_col()
      .flex_1()
      .overflow_y_scroll()
      .px(8)
      .pb(8)
      .gap(10);

    if (groups.length === 0) {
      body.child(
        div()
          .px(4)
          .py(6)
          .text_size(TYPE.xs)
          .text_color(t.muted)
          .child("Agent pages appear here as agents write them.")
      );
    } else {
      for (const g of groups) {
        body.child(this.renderSpaceGroup(g, { inWindow: false }));
      }
    }

    const totalPages = groups.reduce((sum, g) => sum + g.active.length, 0);
    const layoutBlock = findLayoutNode(layout(), "dashboards");
    const canCollapse = Boolean(layoutBlock);
    const isCollapsed = layoutBlock?.size?.px === SIDEBAR_HEADER_PX;

    const header = div()
      .id("dashboards-sidebar-header")
      .h(SIDEBAR_HEADER_PX)
      .w_full()
      .flex_none()
      .flex()
      .flex_row()
      .items_center()
      .px(8)
      .gap(4)
      .text_size(12)
      .bg(t.chrome)
      .text_color(t.foreground)
      .when(canCollapse, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click(() => toggleSidebarCollapse())
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .flex()
          .flex_row()
          .items_center()
          .gap(6)
          .child(div().font_medium().text_color(t.foreground).child("Dashboards"))
          .when(totalPages > 0, (el) =>
            el.child(div().text_color(t.dim).child(String(totalPages)))
          )
      )
      .when(totalWaiting > 0, (el) =>
        el.child(
          div()
            .h(18)
            .px(6)
            .flex_none()
            .flex()
            .items_center()
            .rounded(RADIUS.sm)
            .bg(t.accent + "26")
            .text_size(TYPE.xs)
            .font_semibold()
            .text_color(t.accent)
            .child(`${totalWaiting} waiting`)
        )
      )
      .child(
        div()
          .id("dashboards-sidebar-popout")
          .size(26)
          .flex_none()
          .rounded(6)
          .flex()
          .items_center()
          .justify_center()
          .cursor_pointer()
          .tooltip("Open floating dashboard window")
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openOverlay({
              mod: "openui-dashboard",
              kind: "window",
              key: "openui-dashboard",
              keep: true,
              props: { mode: "window" },
            });
          })
          .child(modIcon("popout", 15))
      )
      .when(canCollapse, (el) =>
        el.child(
          div()
            .size(26)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .text_color(t.muted)
            .child(modIcon(isCollapsed ? "chevron-right" : "chevron-down", 15))
        )
      );

    return div()
      .flex()
      .flex_col()
      .size_full()
      .bg(t.chrome)
      .text_color(t.foreground)
      .child(header)
      .when(!isCollapsed, (el) => el.child(body));
  }

  renderSpaceGroup(group, { inWindow }) {
    const t = theme();
    const sec = div().flex().flex_col().gap(6);

    sec.child(
      div()
        .px(4)
        .text_size(TYPE.xs)
        .font_semibold()
        .text_color(t.dim)
        .child(group.spaceName)
    );

    for (const page of group.active) {
      sec.child(this.renderDashboardCard(page, { inWindow }));
    }

    if (group.ended.length > 0) {
      const key = group.spaceId || "_unassigned";
      const open = this.expandedEarlier.has(key);
      sec.child(
        div()
          .id(`earlier-${key}`)
          .px(4)
          .py(3)
          .rounded(RADIUS.sm)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .text_size(TYPE.xs)
          .text_color(t.muted)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            if (open) this.expandedEarlier.delete(key);
            else this.expandedEarlier.add(key);
            cx.notify();
          })
          .flex()
          .flex_row()
          .items_center()
          .gap(4)
          .child(modIcon(open ? "chevron-down" : "chevron-right", 12, t.muted))
          .child(`Earlier (${group.ended.length})`)
      );
      if (open) {
        for (const page of group.ended) {
          sec.child(this.renderDashboardCard(page, { inWindow }));
        }
      }
    }

    return sec;
  }

  renderDashboardCard(page, { inWindow }) {
    const t = theme();
    const isSelected = inWindow && this.selectedPageId === page.pageId;
    const iconEl = appIcon(page.program, 14, t);
    const touchedAge = shortAge(page.updated_at || page.ended_at);
    const primaryLabel = page.space_name && page.space_name !== "Unassigned"
      ? page.space_name
      : page.agent;
    const secondaryLabel = page.detail || (primaryLabel !== page.agent ? page.agent : null);

    const header = div()
      .flex()
      .flex_row()
      .items_center()
      .justify_between()
      .gap(8)
      .child(
        div()
          .flex()
          .flex_row()
          .items_center()
          .gap(6)
          .flex_1()
          .min_w(0)
          .overflow_hidden()
          .child(
            iconEl ??
              div()
                .w(7)
                .h(7)
                .flex_none()
                .rounded(RADIUS.full)
                .bg(page.ended ? t.dim : statusColor(page.status, t))
          )
          .child(
            div()
              .min_w(0)
              .when(!secondaryLabel, (el) => el.flex_1())
              .truncate()
              .text_size(TYPE.sm)
              .font_medium()
              .text_color(page.ended ? t.muted : t.foreground)
              .child(primaryLabel)
          )
          .when(Boolean(secondaryLabel), (el) =>
            el.child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(TYPE.sm)
                .text_color(t.muted)
                .child(`· ${secondaryLabel}`)
            )
          )
      )
      .child(
        div()
          .flex()
          .flex_row()
          .items_center()
          .gap(5)
          .flex_none()
          .when(Boolean(touchedAge), (el) =>
            el.child(div().text_size(TYPE.xs).text_color(t.dim).child(touchedAge))
          )
          .when(page.waitingCount > 0, (el) =>
            el.child(
              div()
                .h(16)
                .px(5)
                .flex()
                .items_center()
                .rounded(RADIUS.sm)
                .bg(t.accent + "26")
                .text_size(TYPE.xs)
                .font_semibold()
                .text_color(t.accent)
                .child(String(page.waitingCount))
            )
          )
          .when(!page.ended && page.isLiveAgent, (el) =>
            el.child(
              iconBtn(
                `dashboards-jump-${page.pageId}`,
                "agent",
                "Go to agent",
                () => coordinator.focusAgent(page.pageId),
                t,
                { iconSize: 13, hoverBg: t.raised }
              )
            )
          )
          .child(statusMark(page.status, page.ended, t))
      );

    const card = div()
      .id(`dashboards-card-${page.pageId}`)
      .flex()
      .flex_col()
      .gap(3)
      .px(8)
      .py(6)
      .rounded(RADIUS.md)
      .bg(isSelected ? t.selected : t.surface + "80")
      .hover((s) => s.bg(t.hover))
      .cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        if (inWindow) return;
        const menuHeight =
          (!page.ended && page.ownPane ? 30 : 0) +
          60 +
          (!page.ended && page.isLiveAgent ? 30 : 0) +
          36 +
          10;
        openOverlay({
          mod: "openui-dashboard",
          kind: "popup",
          width: 184,
          height: menuHeight,
          props: { mode: "menu", page: page.pageId },
        });
      })
      .on_click((_e, cx) => {
        if (inWindow) {
          if (this.selectedPageId !== page.pageId) {
            this.selectedPageId = page.pageId;
            this.copiedAnswers = false;
            this.copiedAnswersSeq += 1;
          }
          cx.notify();
        } else {
          coordinator.openPageDefault(page.pageId, cx);
        }
      })
      .child(header);

    // Compact 1–2 line clipped preview aligned under the title
    if (!page.ended && page.parsed?.root) {
      card.child(
        div()
          .pl(21)
          .max_h(36)
          .overflow_hidden()
          .opacity(0.85)
          .child(
            renderOpenUI(page, {
              interactive: false,
              compact: true,
              idPrefix: `preview-${page.pageId}`,
              resolveImageSrc: (src) => coordinator.resolveImageSrc(page, src, this.renderCx),
              resolveMermaid: (code) => coordinator.resolveMermaid(code, this.renderCx),
            })
          )
      );
    }

    return card;
  }

  renderPageView(pageId, viewOpts = {}) {
    this.shownPage = pageId ?? null;
    const t = theme();
    const page = pageId ? coordinator.pages.get(pageId) : null;
    const isSplit = Boolean(viewOpts.split);
    const inWindow = Boolean(viewOpts.inWindow);

    if (!page) {
      const promptPath = `${appHome()}/mods/openui-dashboard/openui/PROMPT.md`;
      const promptText =
        "Use the /live-dashboard skill (if not installed, read https://raw.githubusercontent.com/haowjy/openui-dashboard/main/skills/live-dashboard/SKILL.md and https://raw.githubusercontent.com/haowjy/openui-dashboard/main/mods/openui-dashboard/openui/PROMPT.md) to create or update a live OpenUI dashboard with your current state, pending decisions, and recommendations.";
      return div()
        .flex()
        .flex_col()
        .size_full()
        .p(20)
        .gap(10)
        .bg(t.background)
        .text_color(t.foreground)
        .child(
          div()
            .text_size(TYPE.md)
            .font_medium()
            .text_color(t.foreground)
            .child(pageId ? `No page for ${pageId} yet` : "No page selected")
        )
        .child(
          div()
            .text_size(TYPE.sm)
            .text_color(t.muted)
            .child(TextView.markdown(`empty-path-${pageId || "none"}`, `OpenUI prompt: \`${promptPath}\``).selectable(true))
        )
        .child(
          div()
            .flex()
            .flex_row()
            .child(
              div()
                .id(`copy-prompt-${pageId || "none"}`)
                .px(10)
                .py(5)
                .rounded(RADIUS.md)
                .bg(t.raised)
                .border_1()
                .border_color(t.border)
                .text_size(TYPE.sm)
                .text_color(t.foreground)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => {
                  cx.write_to_clipboard(promptText);
                  this.copied = true;
                  const seq = ++this.copiedSeq;
                  cx.notify();
                  cx.timer.after(1800, () => {
                    if (this.alive && this.copiedSeq === seq) {
                      this.copied = false;
                      this.cx?.notify();
                    }
                  });
                })
                .child(this.copied ? "Copied prompt" : "Copy prompt for agent")
            )
        );
    }

    const idleMs = coordinator.getIdleMs(page);
    const longIdle = coordinator.isLongIdle(page);
    const stagedCount = page.staged?.size ?? 0;

    // Slim native-style header bar (~28px, matching herdr's pane header)
    const parentId = parentPageId(page.pageId);
    const hasParent = Boolean(parentId && coordinator.pages.has(parentId));
    const hdrIcon = appIcon(page.program, 14, t);
    const hdrPrimary =
      page.space_name && page.space_name !== "Unassigned" ? page.space_name : page.agent;
    const hdrSecondary = page.detail || (hdrPrimary !== page.agent ? page.agent : null);

    const header = div()
      .flex()
      .flex_row()
      .items_center()
      .justify_between()
      .gap(8)
      .h(28)
      .px(hasParent ? 8 : 12)
      .bg(t.background)
      .border_b_1()
      .border_color(t.border)
      .child(
        div()
          .flex()
          .flex_row()
          .items_center()
          .gap(7)
          .flex_1()
          .min_w(0)
          .overflow_hidden()
          .when(hasParent, (el) =>
            el.child(
              iconBtn(
                `page-back-${page.pageId}`,
                "chevron-left",
                "Back to parent dashboard",
                (_e, cx) => {
                  if (inWindow) {
                    this.selectInWindow(parentId);
                    cx?.notify();
                  } else {
                    coordinator.openPageDefault(parentId, cx);
                  }
                },
                t,
                { iconSize: 15 }
              )
            )
          )
          .child(
            hdrIcon ??
              div()
                .w(7)
                .h(7)
                .flex_none()
                .rounded(RADIUS.full)
                .bg(page.ended ? t.dim : statusColor(page.status, t))
          )
          .child(
            div()
              .min_w(0)
              .truncate()
              .text_size(TYPE.sm)
              .font_medium()
              .text_color(t.foreground)
              .child(hdrPrimary)
          )
          .when(Boolean(hdrSecondary), (el) =>
            el.child(
              div()
                .min_w(0)
                .truncate()
                .text_size(TYPE.sm)
                .text_color(t.muted)
                .child(`· ${hdrSecondary}`)
            )
          )
          .child(
            div()
              .flex_none()
              .text_size(TYPE.xs)
              .text_color(t.dim)
              .child(page.pageId)
          )
      )
      .child(
        div()
          .flex()
          .flex_row()
          .items_center()
          .gap(8)
          .flex_none()
          // Commands defined by this page's current Query statements: named here
          // so nothing runs unseen (hover lists each command and its schedule);
          // clicking pauses or resumes page polling when any query repeats.
          .when(
            !page.ended && (coordinator.runtimes.get(page.pageId)?.liveCommands?.commands?.length ?? 0) > 0,
            (el) => {
              const info = coordinator.runtimes.get(page.pageId).liveCommands;
              const cmds = info.commands;
              const hasPolling = Boolean(info.hasPolling);
              const paused = hasPolling && coordinator.isQueryPaused(page.pageId);
              const color = !hasPolling || paused ? t.muted : t.working;
              const detail = cmds
                .map((c) =>
                  c.mode === "repeat"
                    ? `${c.label} (every ${c.refreshSec}s)`
                    : c.mode === "reactive"
                    ? `${c.label} (when inputs change)`
                    : `${c.label} (once)`
                )
                .join(" · ");
              const tip = hasPolling
                ? `${paused ? "Paused; click to resume" : "Click to pause"}. Runs: ${detail}`
                : `Runs: ${detail}`;
              let pill = div()
                .id(`live-cmds-${page.pageId}`)
                .px(6)
                .h(18)
                .flex()
                .items_center()
                .gap(4)
                .rounded(RADIUS.sm)
                .bg(!hasPolling || paused ? t.hover : t.working + "1f")
                .text_size(TYPE.xs)
                .text_color(color)
                .tooltip(tip)
                .max_w(240);
              if (hasPolling) {
                pill = pill
                  .cursor_pointer()
                  .hover((s) => s.opacity(0.8))
                  .on_click(() => coordinator.setQueryPaused(page.pageId, !paused))
                  .child(modIcon(paused ? "play" : "pause", 10, color));
              }
              return el.child(
                pill.child(div().min_w(0).truncate().child(cmds.length === 1 ? cmds[0].label : `${cmds.length} commands`))
              );
            }
          )
          .child(
            div()
              .text_size(TYPE.xs)
              .text_color(t.muted)
              .child(
                page.updated_at
                  ? `updated ${shortAge(page.updated_at)} · ${statusLabel(page)}`
                  : statusLabel(page)
              )
          )
          .when(!inWindow && !isSplit && !page.ended && Boolean(page.ownPane), (el) =>
            el.child(
              iconBtn(
                `attach-agent-${page.pageId}`,
                "split",
                "Attach beside agent",
                (_e, cx) => coordinator.attachBesideAgent(page.pageId, cx, this.ownPaneId),
                t
              )
            )
          )
          .when(!inWindow && isSplit, (el) =>
            el.child(
              iconBtn(
                `move-tab-${page.pageId}`,
                "tab",
                "Move to tab",
                () => coordinator.moveToTab(page.pageId, this.ownPaneId),
                t
              )
            )
          )
          .when(!inWindow, (el) =>
            el.child(
              iconBtn(
                `popout-page-${page.pageId}`,
                "popout",
                "Pop out into floating window",
                () => coordinator.popOutPage(page.pageId, true, this.ownPaneId),
                t
              )
            )
          )
          .when(!page.ended && page.isLiveAgent, (el) =>
            el.child(
              iconBtn(
                `jump-agent-${page.pageId}`,
                "agent",
                "Go to agent",
                () => coordinator.focusAgent(page.pageId),
                t,
                { color: t.accent }
              )
            )
          )
          .when(Boolean(page.errorText), (el) =>
            el.child(
              div()
                .px(5)
                .py(1)
                .rounded(RADIUS.sm)
                .bg(t.blocked)
                .text_size(TYPE.xs)
                .font_semibold()
                .text_color(t.background)
                .child("Patch error")
            )
          )
          .when(page.ended, (el) =>
            el.child(
              div()
                .id(`dismiss-${page.pageId}`)
                .px(6)
                .py(2)
                .rounded(RADIUS.sm)
                .text_size(TYPE.xs)
                .text_color(t.muted)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => {
                  cx.spawn(async () => {
                    await coordinator.dismissPage(page.pageId);
                  });
                })
                .child("Dismiss")
            )
          )
      );

    const content = div()
      .id(`page-scroll-${page.pageId}`)
      .flex()
      .flex_col()
      .flex_1()
      .min_w(0)
      .overflow_y_scroll()
      .p(16)
      .gap(12);

    // Status notices
    if (page.ended) {
      content.child(
        noticeBanner(
          "This agent has ended. Send is off — you can still pick answers and copy them.",
          { bg: t.raised, border: t.border, color: t.muted }
        )
      );
    } else if (page.status === "blocked") {
      content.child(
        noticeBanner(
          "The agent is on a dialog. Send is paused — you can stage or copy answers.",
          { bg: t.raised, border: t.blocked, color: t.blocked }
        )
      );
    }

    if (page.lastSendError) {
      content.child(
        noticeBanner(`Send failed: ${page.lastSendError}`, {
          bg: t.raised,
          border: t.blocked,
          color: t.blocked,
        })
      );
    }

    // Rendered OpenUI page via decoupled openui-herdr-js
    const seenFocusIds = new Set();
    const pageOverlays = [];
    this.seenFocusIds = seenFocusIds;
    let renderedPage;
    try {
      renderedPage = renderOpenUI(page, {
        interactive: true,
        compact: false,
        idPrefix: `full-${page.pageId}`,
        resolveImageSrc: (src) => coordinator.resolveImageSrc(page, src, this.renderCx),
        resolveMermaid: (code) => coordinator.resolveMermaid(code, this.renderCx),
        onImageClick: openImageLightbox,
        onOpenUrl: (url, cx) => {
          const dashTarget = parseDashboardLink(url);
          if (dashTarget) {
            const sameMachine = page.machine ? `${page.machine}/${dashTarget}` : null;
            const targetId =
              sameMachine && coordinator.pages.has(sameMachine) ? sameMachine : dashTarget;
            if (!coordinator.pages.has(targetId)) return;
            if (inWindow) {
              this.selectInWindow(targetId);
              cx?.notify();
            } else {
              const src = parsePageId(page.pageId);
              const dst = parsePageId(targetId);
              if (dst.subName && dst.terminalAddr === src.terminalAddr) {
                coordinator.popOutPage(targetId, false);
              } else {
                coordinator.openPageDefault(targetId, cx);
              }
            }
            return;
          }
          coordinator.openUrl(page, url);
        },
        getTextState: (formKey, fieldName, spec) =>
          this.getViewFieldState(page.pageId, formKey, fieldName, spec),
        isTextFocused: (formKey, fieldName) =>
          this.focusedTextKeys.has(`field::${page.pageId}::${formKey}::${fieldName}`),
        getFocusHandle: (id) => this.getViewFocusHandle(id),
        pushOverlay: (el, focusId) => pageOverlays.push({ el, focusId }),
        callbacks: {
          getUiState: (key, fallback) => coordinator.getUiState(page, key, fallback),
          setUiState: (key, value) => coordinator.setUiState(page.pageId, key, value),
          getFormField: (formKey, fieldName, fallback) =>
            coordinator.getFormField(page, formKey, fieldName, fallback),
          setFormField: (formKey, fieldName, value) => {
            this.setViewFormField(page.pageId, formKey, fieldName, value);
          },
          onFormSubmit: (formKey, label, message) => {
            coordinator.stageForm(page.pageId, formKey, label, message);
            this.targetComposer(page.pageId, formKey);
          },
          onAction: (ctrlKey, label, message) => {
            coordinator.handleControlAnswer(page.pageId, ctrlKey, label, message);
            if (coordinator.pages.get(page.pageId)?.staged.has(ctrlKey)) {
              this.targetComposer(page.pageId, ctrlKey);
            }
          },
        },
      });
    } finally {
      this.seenFocusIds = null;
      this.pruneFocusHandles(seenFocusIds);
      this.prunePageTextStates(page);
    }
    content.child(renderedPage);

    const root = div()
      .relative()
      .flex()
      .flex_col()
      .size_full()
      .bg(t.background)
      .text_color(t.foreground)
      .child(header)
      .child(content);

    // Floating bottom composer (meridian-flow inspired): floats with margin +
    // shadow, the answers dock tucked on top, an auto-growing Textarea (Enter
    // inserts a newline, never sends), and Clear / Copy / Send.
    const noteText = String(page.composerNote ?? "").trim();
    const hasContent = stagedCount > 0 || noteText.length > 0;
    const canSend = !page.ended && page.isLiveAgent && page.status !== "blocked";
    const totalQuestions = page.liveControls?.length ?? 0;

    const composerDock = div()
      .flex()
      .flex_col()
      .px(14)
      .pt(4)
      .pb(12)
      .bg(t.background);

    // The composer writes to one thing at a time: the selected answer's
    // details, or the general note. The answers dock picks which; the page itself stays
    // what the agent wrote.
    const stagedEntries = stagedCount > 0 ? coordinator.stagedInPageOrder(page) : [];
    let target = this.composerTarget.get(page.pageId) ?? null;
    if (target && !page.staged.has(target)) {
      this.composerTarget.delete(page.pageId);
      target = null;
    }

    // Answers dock: a strip tucked on top of the composer (after meridian-flow's
    // DraftDock) naming what the box writes to; it opens into one row per
    // answer plus the note, and picking a row points the box at it.
    const dockOpen = this.dockOpen.get(page.pageId) ?? false;
    const targetEntry = target ? stagedEntries.find(([k]) => k === target) : null;
    const targetName = targetEntry ? String(targetEntry[1].label || "").split("\n")[0] : "Note";
    const dockRow = (id, title, value, active, hasText, onSelect, onRemove) =>
      div()
        .id(id)
        .h(28)
        .flex_none()
        .px(10)
        .flex()
        .flex_row()
        .items_center()
        .gap(8)
        .rounded(RADIUS.md)
        .bg(active ? t.accent + "1f" : "#00000000")
        .cursor_pointer()
        .hover((st) => (active ? st : st.bg(t.hover)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(onSelect)
        .child(div().flex_1().min_w(0).truncate().text_size(TYPE.xs).text_color(active ? t.foreground : t.muted).child(title))
        .child(div().flex_1().min_w(0).truncate().text_size(TYPE.xs).text_color(t.dim).child(value))
        .when(hasText, (el) => el.child(div().size(5).flex_none().rounded_full().bg(t.accent)))
        .when(Boolean(onRemove), (el) =>
          el.child(
            div().id(`${id}-x`).size(18).flex_none().flex().items_center().justify_center().rounded_full()
              .text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.foreground)).tooltip("Remove answer")
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => { cx.stop_propagation(); onRemove(); })
              .child(modIcon("x", 10))
          )
        );
    const draftDock =
      stagedCount > 0
        ? div()
            .mb(-12)
            .pb(12)
            .rounded_t(12)
            .bg(t.raised)
            .border_1()
            .border_color(t.border)
            .flex()
            .flex_col()
            .child(
              div()
                .id(`dock-head-${page.pageId}`)
                .h(30)
                .px(10)
                .flex()
                .flex_row()
                .items_center()
                .gap(8)
                .cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => {
                  this.dockOpen.set(page.pageId, !dockOpen);
                  this.revealDockRow(page.pageId);
                  this.cx?.notify();
                })
                .child(modIcon(dockOpen ? "chevron-down" : "chevron-right", 12, t.muted))
                .child(div().size(6).flex_none().rounded_full().bg(t.accent))
                .child(div().text_size(TYPE.xs).text_color(t.foreground).child(totalQuestions > 0 ? `${stagedCount} of ${totalQuestions} answered` : `${stagedCount} answered`))
                .child(div().ml_auto().min_w(0).truncate().text_size(TYPE.xs).text_color(t.dim).child(target ? `Details for ${targetName}` : "Writing a note"))
            )
            .when(dockOpen, (el) =>
              el.child(
                div().id(`dock-list-${page.pageId}`).track_scroll(this.dockScroll).px(4).h(Math.min(stagedEntries.length + 1, DOCK_ROWS) * DOCK_ROW_H).overflow_y_scrollbar().flex().flex_col().gap(1)
                  .children(stagedEntries.map(([ctrlKey, item], idx) => {
                    return dockRow(`dock-row-${page.pageId}-${idx}`, String(item.label || "").split("\n")[0], item.pick ?? "", target === ctrlKey,
                      Boolean(String(page.details.get(ctrlKey) ?? "").trim()),
                      () => this.targetComposer(page.pageId, ctrlKey),
                      () => { if (target === ctrlKey) this.composerTarget.delete(page.pageId); coordinator.unstage(page.pageId, ctrlKey); });
                  }))
                  .child(dockRow(`dock-note-${page.pageId}`, "Note", "General context or follow-up questions", target == null, noteText.length > 0, () => this.targetComposer(page.pageId, null), null))
              )
            )
        : null;
    if (draftDock) composerDock.child(draftDock);
    if (longIdle && !page.ended && page.status !== "blocked") {
      composerDock.child(
        noticeBanner(
          `Idle for ${formatDuration(idleMs)} — prompt cache may have expired; check context size and consider clearing before sending.`,
          { bg: t.working + "14", border: t.working + "66", color: t.working }
        )
      );
    }

    // Floating composer card
    const composerCard = div()
      .flex()
      .flex_col()
      .gap(6)
      .p(10)
      .rounded(12)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .shadow_md();

    const composerState = target
      ? this.getViewDetailsState(page.pageId, target)
      : this.getViewComposerState(page.pageId);
    if (composerState) {
      composerCard.child(
        div()
          .w_full()
          .min_w(0)
          .text_size(TYPE.sm)
          .text_color(t.foreground)
          .child(
            Textarea.new(composerState)
              .text_size(TYPE.sm)
              .text_color(t.foreground)
          )
      );
    }

    // Bottom toolbar row inside composer card
    const hintText = !canSend
      ? page.ended
        ? "Agent ended — Copy to reuse"
        : "Agent on dialog — Copy or wait"
      : hasContent
      ? "Send pastes to terminal (no Enter) & jumps to agent"
      : "Enter adds a new line";

    const sendLabel =
      stagedCount > 0 && noteText
        ? `Send ${stagedCount} + note`
        : stagedCount > 0
        ? `Send ${stagedCount} ${stagedCount === 1 ? "answer" : "answers"}`
        : "Send";

    composerCard.child(
      div()
        .flex()
        .flex_row()
        .items_center()
        .justify_between()
        .gap(8)
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(TYPE.xs)
            .text_color(t.dim)
            .child(hintText)
        )
        .child(
          div()
            .flex()
            .flex_row()
            .items_center()
            .gap(6)
            .flex_none()
            .when(hasContent, (el) =>
              el.child(
                div()
                  .id(`clear-all-${page.pageId}`)
                  .h(26)
                  .px(8)
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(RADIUS.md)
                  .text_size(TYPE.sm)
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .cursor_pointer()
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click(() => {
                    this.copiedAnswers = false;
                    this.copiedAnswersSeq += 1;
                    coordinator.clearComposerAndStaged(page.pageId);
                  })
                  .child("Clear")
              )
            )
            .when(!canSend, (el) =>
              el.child(
                div()
                  .id(`copy-staged-${page.pageId}`)
                  .h(26)
                  .px(10)
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(RADIUS.md)
                  .bg(t.raised)
                  .border_1()
                  .border_color(t.border)
                  .text_size(TYPE.sm)
                  .text_color(hasContent ? t.foreground : t.dim)
                  .opacity(hasContent ? 1 : 0.5)
                  .when(hasContent, (btn) =>
                    btn
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => {
                        const txt = coordinator.formatStagedAnswers(page.pageId);
                        if (txt) {
                          cx.write_to_clipboard(txt);
                          this.copiedAnswers = true;
                          const seq = ++this.copiedAnswersSeq;
                          cx.notify();
                          cx.timer.after(1800, () => {
                            if (this.alive && this.copiedAnswersSeq === seq) {
                              this.copiedAnswers = false;
                              this.cx?.notify();
                            }
                          });
                        }
                      })
                  )
                  .child(this.copiedAnswers ? "Copied!" : "Copy")
              )
            )
            .when(canSend, (el) =>
              el.child(
                div()
                  .id(`send-staged-${page.pageId}`)
                  .h(26)
                  .px(12)
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(RADIUS.md)
                  .bg(hasContent ? t.accent : t.raised)
                  .border_1()
                  .border_color(hasContent ? t.accent : t.border)
                  .text_size(TYPE.sm)
                  .font_semibold()
                  .text_color(hasContent ? t.accent_foreground : t.dim)
                  .opacity(hasContent ? 1 : 0.55)
                  .tooltip("Paste into agent terminal (no Enter) and jump to agent")
                  .when(hasContent, (btn) =>
                    btn
                      .cursor_pointer()
                      .hover((s) => s.opacity(0.9))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => {
                        this.copiedAnswers = false;
                        this.copiedAnswersSeq += 1;
                        coordinator.sendStagedAnswers(page.pageId, cx);
                      })
                  )
                  .child(sendLabel)
              )
            )
        )
    );

    composerDock.child(composerCard);
    root.child(composerDock);

    if (pageOverlays.length > 0) {
      for (const ov of pageOverlays) {
        root.child(ov.el);
      }
      const topFocusId = pageOverlays[pageOverlays.length - 1].focusId;
      if (topFocusId && this.focusedModalId !== topFocusId && this.cx && !checking()) {
        this.focusedModalId = topFocusId;
        this.cx.spawn(async (taskCx) => {
          await taskCx.sleep(20);
          if (!this.alive || this.focusedModalId !== topFocusId) return;
          this.focusHandles.get(topFocusId)?.focus();
          taskCx.notify();
        });
      }
    } else if (this.focusedModalId) {
      this.focusedModalId = null;
    }

    return root;
  }

  renderWindow() {
    const t = theme();
    const p = props() ?? {};
    const activeSpace = focused()?.space ?? (spaces() ?? []).find((s) => s.active)?.id ?? null;
    const propPage = coordinator.resolvePageId(p.page, { popout: true });
    if (propPage && propPage !== this.lastPropPage) {
      this.lastPropPage = propPage;
      this.selectInWindow(propPage);
    }
    const filterSpace = this.scope === "this" ? activeSpace : null;
    const groups = coordinator.getGroupedPages(filterSpace);

    // Auto-select first page if none selected or selected is outside current view
    const allPages = groups.flatMap((g) => [...g.active, ...g.ended]);
    if (!this.selectedPageId || !allPages.some((x) => x.pageId === this.selectedPageId)) {
      this.selectedPageId = allPages[0]?.pageId ?? null;
    }

    const leftPane = div()
      .id("win-list-scroll")
      .w(260)
      .h_full()
      .flex()
      .flex_col()
      .overflow_y_scroll()
      .p(10)
      .gap(10)
      .bg(t.chrome)
      .border_r_1()
      .border_color(t.border);

    if (groups.length === 0) {
      leftPane.child(
        div()
          .p(8)
          .text_size(TYPE.xs)
          .text_color(t.muted)
          .child("No agent pages in this view yet.")
      );
    } else {
      for (const g of groups) {
        leftPane.child(this.renderSpaceGroup(g, { inWindow: true }));
      }
    }

    const view = div()
      .relative()
      .flex()
      .flex_col()
      .size_full()
      .bg(t.background)
      .text_color(t.foreground)
      .child(
        // Draggable window titlebar
        div()
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .px(14)
          .py(8)
          .bg(t.chrome)
          .border_b_1()
          .border_color(t.border)
          .child(div().text_size(TYPE.lg).font_semibold().child("OpenUI Dashboard"))
          .child(
            div()
              .flex()
              .flex_row()
              .items_center()
              .gap(6)
              .child(
                div()
                  .id("scope-this")
                  .px(8)
                  .py(3)
                  .rounded(RADIUS.md)
                  .bg(this.scope === "this" ? t.selected : t.raised)
                  .hover((s) => s.bg(t.hover))
                  .text_size(TYPE.xs)
                  .text_color(t.foreground)
                  .cursor_pointer()
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => {
                    this.scope = "this";
                    cx.notify();
                  })
                  .child("This space")
              )
              .child(
                div()
                  .id("scope-all")
                  .px(8)
                  .py(3)
                  .rounded(RADIUS.md)
                  .bg(this.scope === "all" ? t.selected : t.raised)
                  .hover((s) => s.bg(t.hover))
                  .text_size(TYPE.xs)
                  .text_color(t.foreground)
                  .cursor_pointer()
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => {
                    this.scope = "all";
                    cx.notify();
                  })
                  .child("All spaces")
              )
              .when(Boolean(p.overlay), (el) =>
                el.child(
                  div()
                    .id("win-close")
                    .px(8)
                    .py(3)
                    .rounded(RADIUS.md)
                    .text_size(TYPE.sm)
                    .text_color(t.muted)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .cursor_pointer()
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click(() => closeOverlay(p.overlay))
                    .child("✕")
                )
              )
          )
      )
      .child(
        div()
          .flex()
          .flex_row()
          .flex_1()
          .overflow_hidden()
          .child(leftPane)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .h_full()
              .overflow_hidden()
              .child(this.renderPageView(this.selectedPageId, { inWindow: true, overlay: p.overlay ?? null }))
          )
      );
    return this.frame ? windowFrame(view, this, this.frameMin) : view;
  }
}
